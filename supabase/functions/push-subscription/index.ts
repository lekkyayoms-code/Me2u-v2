// Register / remove a Web Push subscription for the signed-in user, or send a test notification.
// POST JSON: { action: "subscribe", subscription: { endpoint, keys: { p256dh, auth } } }
//            { action: "unsubscribe", endpoint }
//            { action: "test" }
// Auth: Authorization: Bearer <user access token>. The user id always comes from the verified JWT.
// Stage 2: registration, the per-user device cap and the ownership check are ONE atomic database call
// (register_push_subscription, migration 8); the test rate limit is atomic too (consume_push_test_limit).
import { ORIGIN } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { isAllowedEndpoint, pushToUser } from "../_shared/push.ts";

const cors = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (Number(req.headers.get("content-length") || 0) > 8192) return json({ error: "Request too large." }, 413);
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "Please log in again." }, 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  const userClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await userClient.auth.getUser(jwt);
  if (authError || !user) return json({ error: "Your session has expired. Please log in again." }, 401);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400); }
  const action = String(body.action || "");

  if (action === "subscribe") {
    const sub = (body.subscription || {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    const endpoint = typeof sub.endpoint === "string" ? sub.endpoint : "";
    const p256dh = typeof sub.keys?.p256dh === "string" ? sub.keys.p256dh : "";
    const auth = typeof sub.keys?.auth === "string" ? sub.keys.auth : "";
    if (!isAllowedEndpoint(endpoint)) return json({ error: "This browser's push service isn't supported." }, 400);
    if (!B64URL.test(p256dh) || p256dh.length < 80 || p256dh.length > 100 || !B64URL.test(auth) || auth.length < 16 || auth.length > 32) return json({ error: "Invalid subscription keys." }, 400);
    const ua = String(req.headers.get("user-agent") || "").slice(0, 200);
    const { data, error } = await admin.rpc("register_push_subscription", { p_user_id: user.id, p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_user_agent: ua, p_max_devices: null });
    if (error) { console.error("register_push_subscription", error); return json({ error: "Could not save your notification settings." }, 500); }
    if (!data?.ok) {
      if (data?.reason === "ownership") return json({ error: "This device is already registered to another account. Turn notifications off there first." }, 409);
      return json({ error: "Invalid subscription." }, 400);
    }
    return json({ ok: true });
  }

  if (action === "unsubscribe") {
    const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
    if (!endpoint || endpoint.length > 1024) return json({ error: "Missing endpoint." }, 400);
    // Scoped to the caller: a user can never remove somebody else's device.
    const { error } = await admin.from("push_subscriptions").delete().eq("user_id", user.id).eq("endpoint", endpoint);
    if (error) return json({ error: "Could not turn notifications off." }, 500);
    return json({ ok: true });
  }

  if (action === "test") {
    const { data: allowed, error: limitError } = await admin.rpc("consume_push_test_limit", { p_user_id: user.id });
    if (limitError) { console.error("consume_push_test_limit", limitError); return json({ error: "Test notifications are temporarily unavailable." }, 503); }
    if (allowed !== true) return json({ error: "Please wait a minute before sending another test." }, 429);
    const payload = { kind: "system", title: "ME2U notifications are on", body: "This is a test notification.", url: "/dashboard.html#notifications", tag: "system-test" };
    await admin.from("notifications").insert({ user_id: user.id, kind: "system", title: payload.title, body: payload.body, url: payload.url, pushed_at: new Date().toISOString() });
    const r = await pushToUser(admin, user.id, payload, { force: true });
    if (r.skipped === "not-configured") return json({ error: "Push isn't configured on the server yet." }, 503);
    if (r.skipped === "no-subscriptions") return json({ error: "No device is registered for push yet." }, 409);
    if (!r.sent) return json({ error: "The notification could not be delivered." }, 502);
    return json({ ok: true, sent: r.sent });
  }
  return json({ error: "Unknown action." }, 400);
});
