// Shared Web Push helper. Private VAPID key is read ONLY from Edge Function secrets, never from the client.
import webpush from "npm:web-push@3.6.7";

// deno-lint-ignore no-explicit-any
type Admin = any;
export type PushPayload = { title: string; body: string; url: string; tag?: string; kind: string };

let configured: boolean | null = null;
function configure(): boolean {
  if (configured !== null) return configured;
  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY"), subject = Deno.env.get("VAPID_SUBJECT");
  if (!pub || !priv || !subject) { console.error("push: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT are not set"); return (configured = false); }
  try { webpush.setVapidDetails(subject, pub, priv); configured = true; }
  catch (e) { console.error("push: invalid VAPID configuration", e); configured = false; }
  return configured;
}

import { isAllowedEndpoint } from "./endpoint.ts";
export { isAllowedEndpoint };

const PREF_COLUMN: Record<string, string | undefined> = { message: "push_new_message", referral: "push_referral", badge: "push_badge" };

/** Sends a push to every device of a user. Returns counts; never throws. Removes dead subscriptions. */
export async function pushToUser(admin: Admin, userId: string, payload: PushPayload, opts: { force?: boolean } = {}) {
  const result = { sent: 0, removed: 0, failed: 0, skipped: "" };
  try {
    if (!configure()) { result.skipped = "not-configured"; return result; }
    const col = PREF_COLUMN[payload.kind];
    if (col && !opts.force) {
      const { data: prefs } = await admin.from("notification_preferences").select(col).eq("user_id", userId).maybeSingle();
      if (prefs && prefs[col] === false) { result.skipped = "disabled-by-user"; return result; }
    }
    const { data: subs, error } = await admin.from("push_subscriptions").select("id,endpoint,p256dh,auth,failure_count").eq("user_id", userId).limit(10);
    if (error) { console.error("push: load subscriptions", error); result.skipped = "db-error"; return result; }
    if (!subs?.length) { result.skipped = "no-subscriptions"; return result; }
    const body = JSON.stringify({ title: payload.title, body: payload.body, url: payload.url, tag: payload.tag || payload.kind, kind: payload.kind });
    await Promise.all(subs.map(async (s: { id: number; endpoint: string; p256dh: string; auth: string; failure_count: number }) => {
      if (!isAllowedEndpoint(s.endpoint)) { await admin.from("push_subscriptions").delete().eq("id", s.id); result.removed++; return; }
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 86400, urgency: "normal", timeout: 10_000 });
        result.sent++;
        await admin.from("push_subscriptions").update({ last_success_at: new Date().toISOString(), failure_count: 0 }).eq("id", s.id);
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) { await admin.from("push_subscriptions").delete().eq("id", s.id); result.removed++; }   // expired / unsubscribed
        else {
          result.failed++;
          const n = (s.failure_count || 0) + 1;
          if (n >= 5) { await admin.from("push_subscriptions").delete().eq("id", s.id); result.removed++; }
          else await admin.from("push_subscriptions").update({ failure_count: n }).eq("id", s.id);
          console.error("push: delivery failed", status);
        }
      }
    }));
  } catch (e) { console.error("push: unexpected", e); }
  return result;
}
