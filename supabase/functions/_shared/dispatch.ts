// Orchestration of one push-dispatch run, with every dependency injected so it can be unit-tested without Deno or Supabase.
// Database-side guarantees (lock, claim lease, retry/backoff) live in sql/8_push_security_hardening.sql.
export type PushResult = { sent: number; removed: number; failed: number; skipped: string };
export type Outcome = "sent" | "skipped" | "retry" | "defer";
type Row = { id: string; user_id: string; kind: string; title: string; body: string; url: string; push_attempts: number };
// deno-lint-ignore no-explicit-any
type Rpc = (fn: string, args?: Record<string, unknown>) => Promise<{ data: any; error: any }>;

// One delivered device is a success even if another device failed.
export function outcomeOf(r: PushResult): { outcome: Outcome; error?: string } {
  if (r.sent > 0) return { outcome: "sent" };
  if (r.skipped === "not-configured") return { outcome: "defer" };
  if (r.skipped === "db-error") return { outcome: "retry", error: "database error while loading subscriptions" };
  if (r.skipped === "no-subscriptions" || r.skipped === "disabled-by-user") return { outcome: "skipped" };
  if (r.failed > 0) return { outcome: "retry", error: "push service delivery failed" };
  return { outcome: "skipped" };   // every device was expired and removed
}

export type RunOpts = { lock: string; ttl: number; batch: number; budgetMs: number; maxBatches: number; owner: string; now?: () => number };

export async function runDispatch(rpc: Rpc, push: (r: Row) => Promise<PushResult>, o: RunOpts, log: (...a: unknown[]) => void = console.error) {
  const now = o.now ?? Date.now;
  const got = await rpc("acquire_job_lock", { p_name: o.lock, p_owner: o.owner, p_ttl_seconds: o.ttl });
  if (got.error) { log("acquire_job_lock", got.error); return { status: 500, body: { error: "Could not take the dispatch lock." } }; }
  if (got.data !== true) return { status: 200, body: { ok: true, skipped: "locked" } };

  const started = now();
  let sent = 0, skipped = 0, retried = 0, deferred = 0, lostLock = false, qualified = 0;
  try {
    const q = await rpc("qualify_all_pending_referrals");
    if (q.error) log("qualify_all_pending_referrals", q.error); else qualified = q.data ?? 0;

    outer: for (let b = 0; b < o.maxBatches && now() - started < o.budgetMs; b++) {
      const renewed = await rpc("renew_job_lock", { p_name: o.lock, p_owner: o.owner, p_ttl_seconds: o.ttl });
      if (renewed.error || renewed.data !== true) { lostLock = true; log("push-dispatch lost its lock"); break; }
      const claim = await rpc("claim_notifications_for_push", { p_owner: o.owner, p_limit: o.batch, p_lease_seconds: o.ttl });
      if (claim.error) { log("claim_notifications_for_push", claim.error); return { status: 500, body: { error: "Could not load notifications." } }; }
      const rows = (claim.data || []) as Row[];
      if (!rows.length) break;
      for (let i = 0; i < rows.length; i++) {
        const n = rows[i];
        if (now() - started >= o.budgetMs) {   // out of time: release the unprocessed rows without counting an attempt
          for (const rest of rows.slice(i)) await rpc("complete_notification_push", { p_id: rest.id, p_owner: o.owner, p_outcome: "defer" });
          break outer;
        }
        const { outcome, error } = outcomeOf(await push(n));
        const done = await rpc("complete_notification_push", { p_id: n.id, p_owner: o.owner, p_outcome: outcome, p_error: error ?? null });
        if (done.error) { log("complete_notification_push", done.error); continue; }
        if (outcome === "sent") sent++;
        else if (outcome === "skipped") skipped++;
        else if (outcome === "retry") retried++;
        else { deferred++; for (const rest of rows.slice(i + 1)) await rpc("complete_notification_push", { p_id: rest.id, p_owner: o.owner, p_outcome: "defer" }); break outer; }   // push not configured: stop
      }
    }
    const c = await rpc("cleanup_push_infrastructure");
    if (c.error) log("cleanup_push_infrastructure", c.error);
    const p = await rpc("prune_notifications");
    if (p.error) log("prune_notifications", p.error);
    return { status: 200, body: { ok: !lostLock, qualified, pushed: sent, skipped, retried, deferred, lostLock, cleanup: c.data ?? null } };
  } finally {
    const rel = await rpc("release_job_lock", { p_name: o.lock, p_owner: o.owner });
    if (rel.error) log("release_job_lock", rel.error);
  }
}
