// Scheduled worker (protected by x-cron-secret). Run every 1-5 minutes.
//  0. Takes the "push-dispatch" lock (acquire / renew / release). A second overlapping run exits immediately.
//  1. Qualifies referrals that now meet the server-side rules (confirmed email, minimum age, daily cap).
//  2. Claims referral / badge / system notifications in small batches (FOR UPDATE SKIP LOCKED + lease), delivers them
//     and reports each outcome. Failed deliveries are retried with exponential backoff and become terminal after
//     push_max_attempts. A failed push is NOT marked as pushed any more.
//  3. Removes dead push subscriptions and prunes notification history older than 90 days.
// New-message pushes are NOT sent here: send-message delivers them immediately.
// The run logic is in _shared/dispatch.ts (unit-tested); this file only wires up auth, CORS and the Supabase client.
import { ORIGIN } from "../_shared/cors.ts";
import { safeEqual } from "../_shared/auth.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { pushToUser } from "../_shared/push.ts";
import { runDispatch } from "../_shared/dispatch.ts";

const cors = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || !safeEqual(req.headers.get("x-cron-secret"), secret)) return json({ error: "Unauthorized." }, 401);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const r = await runDispatch(
    (fn, args) => db.rpc(fn, args),
    (n) => pushToUser(db, n.user_id, { kind: n.kind, title: n.title, body: n.body, url: n.url, tag: n.kind }),
    { lock: "push-dispatch", ttl: 120, batch: 20, budgetMs: 90_000, maxBatches: 5, owner: crypto.randomUUID() },
  );
  return json(r.body, r.status);
});
