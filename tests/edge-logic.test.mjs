// Unit tests for the pure / injectable Edge Function logic, run under Node (type stripping):
//   node --experimental-strip-types tests/edge-logic.test.mjs
// These test the TypeScript orchestration against an in-memory FAKE of the database RPCs. They do NOT prove the SQL
// behaves like the fake: that is what sql/8_tests_phase4.sql is for (needs a real Postgres/staging project).
import assert from "node:assert/strict";
import { outcomeOf, runDispatch } from "../supabase/functions/_shared/dispatch.ts";
import { safeEqual } from "../supabase/functions/_shared/auth.ts";
import { isAllowedEndpoint } from "../supabase/functions/_shared/endpoint.ts";

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log("PASS  " + name); } catch (e) { fail++; console.log("FAIL  " + name + "\n      " + e.message); } };

// ---- safeEqual -------------------------------------------------------------------------------------------------
await t("safeEqual: equal / different / length mismatch / null", () => {
  assert.equal(safeEqual("abc", "abc"), true); assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "abcd"), false); assert.equal(safeEqual(null, "x"), false); assert.equal(safeEqual("x", null), false);
  assert.equal(safeEqual("", ""), true);
});

// ---- endpoint allow-list ---------------------------------------------------------------------------------------
await t("isAllowedEndpoint: accepts real push services", () => {
  for (const u of ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-par02p.notify.windows.com/?token=x"])
    assert.equal(isAllowedEndpoint(u), true, u);
});
await t("isAllowedEndpoint: rejects SSRF-style and malformed endpoints", () => {
  for (const u of ["http://fcm.googleapis.com/x", "https://evil.example/fcm.googleapis.com", "https://fcm.googleapis.com.evil.example/x", "https://user:pw@fcm.googleapis.com/x",
    "https://169.254.169.254/latest", "https://localhost/x", "javascript:alert(1)", "", "not a url", "https://fcm.googleapis.com/" + "a".repeat(1100), "https://evilnotify.windows.com.attacker.io/x"])
    assert.equal(isAllowedEndpoint(u), false, u);
});

// ---- outcome mapping -------------------------------------------------------------------------------------------
await t("outcomeOf: mapping table", () => {
  const r = (o) => ({ sent: 0, removed: 0, failed: 0, skipped: "", ...o });
  assert.equal(outcomeOf(r({ sent: 1, failed: 2 })).outcome, "sent");
  assert.equal(outcomeOf(r({ skipped: "not-configured" })).outcome, "defer");
  assert.equal(outcomeOf(r({ skipped: "db-error" })).outcome, "retry");
  assert.equal(outcomeOf(r({ skipped: "no-subscriptions" })).outcome, "skipped");
  assert.equal(outcomeOf(r({ skipped: "disabled-by-user" })).outcome, "skipped");
  assert.equal(outcomeOf(r({ failed: 1 })).outcome, "retry");
  assert.equal(outcomeOf(r({ removed: 2 })).outcome, "skipped");
});

// ---- in-memory fake of the DB RPC semantics (mirrors sql/8) -----------------------------------------------------
function fakeDb(rows, { now = () => Date.now() } = {}) {
  const lock = { owner: null, until: 0 }; const calls = [];
  const rpc = async (fn, a = {}) => {
    calls.push([fn, a]); const T = now();
    switch (fn) {
      case "acquire_job_lock": if (lock.until <= T || lock.owner === a.p_owner) { lock.owner = a.p_owner; lock.until = T + a.p_ttl_seconds * 1000; return { data: true }; } return { data: false };
      case "renew_job_lock": if (lock.owner === a.p_owner && lock.until > T) { lock.until = T + a.p_ttl_seconds * 1000; return { data: true }; } return { data: false };
      case "release_job_lock": if (lock.owner === a.p_owner) { lock.until = T; return { data: true }; } return { data: false };
      case "qualify_all_pending_referrals": return { data: 0 };
      case "claim_notifications_for_push": {
        const out = rows.filter((r) => !r.pushed_at && !r.failed && (!r.claimed_until || r.claimed_until <= T) && (!r.next || r.next <= T)).slice(0, a.p_limit);
        out.forEach((r) => { r.claimed_by = a.p_owner; r.claimed_until = T + a.p_lease_seconds * 1000; }); return { data: out.map((r) => ({ ...r })) };
      }
      case "complete_notification_push": {
        const r = rows.find((x) => x.id === a.p_id); if (!r || r.claimed_by !== a.p_owner || r.pushed_at || r.failed) return { data: false };
        if (a.p_outcome === "sent" || a.p_outcome === "skipped") r.pushed_at = T;
        else if (a.p_outcome === "defer") r.next = T + 60000;
        else { r.push_attempts++; if (r.push_attempts >= 5) r.failed = true; else r.next = T + Math.min(2 ** r.push_attempts, 60) * 60000; }
        r.claimed_by = null; r.claimed_until = null; return { data: true };
      }
      default: return { data: null };
    }
  };
  return { rpc, lock, calls };
}
const mkRows = (n) => Array.from({ length: n }, (_, i) => ({ id: "n" + i, user_id: "u" + i, kind: "badge", title: "t", body: "b", url: "/dashboard.html", push_attempts: 0, pushed_at: null, failed: false }));
const OPTS = (owner, extra = {}) => ({ lock: "push-dispatch", ttl: 120, batch: 20, budgetMs: 90000, maxBatches: 5, owner, ...extra });
const ok = async () => ({ sent: 1, removed: 0, failed: 0, skipped: "" });
const quiet = () => {};

await t("dispatch: delivers all rows, releases the lock", async () => {
  const rows = mkRows(45), db = fakeDb(rows); const r = await runDispatch(db.rpc, ok, OPTS("owner-aaaaaaaa"), quiet);
  assert.equal(r.status, 200); assert.equal(r.body.pushed, 45); assert.ok(rows.every((x) => x.pushed_at)); assert.ok(db.lock.until <= Date.now());
});
await t("dispatch: overlapping run exits with skipped=locked and sends nothing", async () => {
  const rows = mkRows(5), db = fakeDb(rows); let sends = 0;
  const slow = async () => { sends++; await new Promise((r) => setTimeout(r, 20)); return { sent: 1, removed: 0, failed: 0, skipped: "" }; };
  const [a, b] = await Promise.all([runDispatch(db.rpc, slow, OPTS("owner-aaaaaaaa"), quiet), runDispatch(db.rpc, slow, OPTS("owner-bbbbbbbb"), quiet)]);
  const locked = [a, b].filter((x) => x.body.skipped === "locked"); assert.equal(locked.length, 1); assert.equal(sends, 5, "each row sent exactly once");
});
await t("dispatch: failure is retried (not marked pushed) and goes terminal after 5 attempts", async () => {
  const rows = mkRows(1), db = fakeDb(rows); const fail = async () => ({ sent: 0, removed: 0, failed: 1, skipped: "" });
  let clock = 1_000_000; const now = () => clock; const fdb = fakeDb(rows, { now });
  for (let i = 0; i < 6; i++) { await runDispatch(fdb.rpc, fail, OPTS("owner-" + i + "aaaaaaa", { now }), quiet); clock += 3 * 3600_000; }
  assert.equal(rows[0].pushed_at, null, "failed push must never be marked pushed"); assert.equal(rows[0].failed, true); assert.equal(rows[0].push_attempts, 5);
});
await t("dispatch: one retry succeeds on a later run", async () => {
  const rows = mkRows(1); let clock = 5_000_000; const now = () => clock; const db = fakeDb(rows, { now }); let n = 0;
  const flaky = async () => (++n === 1 ? { sent: 0, removed: 0, failed: 1, skipped: "" } : { sent: 1, removed: 0, failed: 0, skipped: "" });
  const r1 = await runDispatch(db.rpc, flaky, OPTS("owner-1aaaaaaa", { now }), quiet); assert.equal(r1.body.retried, 1); assert.equal(rows[0].pushed_at, null);
  const r2 = await runDispatch(db.rpc, flaky, OPTS("owner-2aaaaaaa", { now }), quiet); assert.equal(r2.body.pushed, 0, "backoff not elapsed");
  clock += 3 * 60_000; const r3 = await runDispatch(db.rpc, flaky, OPTS("owner-3aaaaaaa", { now }), quiet); assert.equal(r3.body.pushed, 1); assert.ok(rows[0].pushed_at);
});
await t("dispatch: push not configured defers everything, counts no attempt, stops early", async () => {
  const rows = mkRows(10), db = fakeDb(rows); const nc = async () => ({ sent: 0, removed: 0, failed: 0, skipped: "not-configured" });
  const r = await runDispatch(db.rpc, nc, OPTS("owner-aaaaaaaa"), quiet);
  assert.equal(r.body.deferred, 1); assert.ok(rows.every((x) => x.push_attempts === 0 && !x.pushed_at && !x.claimed_by));
});
await t("dispatch: lock lost mid-run aborts without sending further batches", async () => {
  const rows = mkRows(60), db = fakeDb(rows); let sends = 0;
  const steal = async () => { sends++; if (sends === 20) { db.lock.owner = "someone-else"; db.lock.until = Date.now() + 60000; } return { sent: 1, removed: 0, failed: 0, skipped: "" }; };
  const r = await runDispatch(db.rpc, steal, OPTS("owner-aaaaaaaa"), quiet);
  assert.equal(r.body.lostLock, true); assert.ok(sends <= 20, "no batch started after losing the lock: " + sends);
});
await t("dispatch: time budget exhausted releases unprocessed rows without an attempt", async () => {
  const rows = mkRows(10); let clock = 0; const now = () => clock; const db = fakeDb(rows, { now });
  const slow = async () => { clock += 40_000; return { sent: 1, removed: 0, failed: 0, skipped: "" }; };
  const r = await runDispatch(db.rpc, slow, OPTS("owner-aaaaaaaa", { now }), quiet);
  const left = rows.filter((x) => !x.pushed_at); assert.ok(left.length > 0 && r.body.pushed === 3); assert.ok(left.every((x) => !x.claimed_by && x.push_attempts === 0));
});
await t("dispatch: lock is released even when delivery throws", async () => {
  const rows = mkRows(3), db = fakeDb(rows); const boom = async () => { throw new Error("boom"); };
  await assert.rejects(() => runDispatch(db.rpc, boom, OPTS("owner-aaaaaaaa"), quiet)); assert.ok(db.lock.until <= Date.now());
});
await t("dispatch: a stranger cannot complete another worker's claim", async () => {
  const rows = mkRows(1), db = fakeDb(rows); await db.rpc("claim_notifications_for_push", { p_owner: "owner-aaaaaaaa", p_limit: 5, p_lease_seconds: 60 });
  const bad = await db.rpc("complete_notification_push", { p_id: "n0", p_owner: "owner-bbbbbbbb", p_outcome: "sent" }); assert.equal(bad.data, false); assert.equal(rows[0].pushed_at, null);
});

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
