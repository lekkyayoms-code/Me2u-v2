# ME2U V2 — Stage 2 Completion Report (Phases 4 and 5)

**Status: code and SQL prepared, statically checked and unit-tested. Nothing was deployed, no database (production or staging) was touched, no Edge Function was deployed, no live Supabase setting was changed. No feature switch was turned on.** The author had no Postgres, Deno or Supabase access, so the SQL has never been executed. Read `STAGE-2-TESTING-REPORT.md` before relying on any of this.

Owner approval: the Stage 2 brief required explicit approval before modification. After I asked, the owner replied "Do what you can do", which I treated as approval to proceed within the brief's constraints.

## 1. What was done

### Phase 4 — database and security
New file `sql/8_push_security_hardening.sql` (single transaction, idempotent, ends with a self-check that aborts the whole migration if RLS or grants are wrong). Migrations 1–7 are unmodified.

| Requirement | Implementation |
|---|---|
| 1–2 Atomic subscription registration | `register_push_subscription()`: advisory locks (endpoint, then user — fixed order) + row lock + upsert in one call |
| 3 Per-user device limit | Same function; cap from `app_settings.push_max_devices` (default 5, hard max 20); evicts oldest. Replaces the old read→delete→upsert race |
| 4 Ownership verification | An endpoint already owned by another account is re-assigned only if the caller presents the **same p256dh and auth** (proof of holding the real subscription). Otherwise the function returns `ownership` and the Edge Function answers HTTP 409. Unsubscribe is scoped to `user_id = caller` |
| 5 Test-notification rate limit | `push_test_rate_limits` + `consume_push_test_limit()`: 3/min and 10/hour per user, atomic (advisory lock). Replaces the count-then-insert check |
| 6–7 Dispatch locking, renewal, release | `job_locks` + `acquire_job_lock` / `renew_job_lock` / `release_job_lock`. Expiry makes a crashed run recoverable; a run that cannot renew stops; release is in `finally` |
| 8 Reliable retries | `notifications` gained `push_attempts`, `next_push_at`, `push_claimed_*`, `push_last_error`, `push_failed_at`. A failed push is **no longer marked pushed**. Exponential backoff 2, 4, 8… min capped at 1 h; terminal after `push_max_attempts` (default 5) |
| 9 No duplicate processing | `claim_notifications_for_push()` (`FOR UPDATE SKIP LOCKED` + lease) and `complete_notification_push()` which only the claim owner can call |
| 10 Expired subscription cleanup | `cleanup_push_infrastructure()` (called each dispatch run): removes `failure_count >= 5`, or failing and stale 30 days. Healthy quiet devices are never removed. 404/410 removal on send is unchanged |
| 11 Constraints / indexes | https-only and length checks on `push_subscriptions` (NOT VALID then validated; legacy violations only produce a NOTICE); same-site check on `notifications.url` (`//host` and `/\host` rejected); `(user_id, created_at, id)` and failing-subscription indexes; queue index for retries. Two superseded indexes replaced, not duplicated |
| 12 RLS | No policy weakened. New tables have RLS on and no client policy/grant. Self-check asserts clients cannot write `push_subscriptions` or read `endpoint`, `p256dh`, `auth` |
| 13 Function permissions | All 9 new functions: `SECURITY DEFINER`, fixed `search_path`, revoked from `public/anon/authenticated`, granted to `service_role` only. Self-check verifies with `has_function_privilege` |

Other database changes: `qualify_referrals_for()` now takes an advisory lock (the daily cap can no longer be exceeded by two concurrent runs) and uses an explicit UTC day (it followed the session time zone before); logic otherwise identical. The `profile avatar public read` storage policy was dropped: it let anyone **list** every avatar file (folder names are user ids). Public avatar URLs do not depend on it (public bucket) — **this must be confirmed on staging** (rollback in `8_down.sql`).

### Edge Functions (source only)
- `push-subscription`: uses the two RPCs above; 409 on ownership conflict; 8 KB body cap.
- `push-dispatch`: lock → qualify referrals → claim batches of 20 (max 5 batches / 90 s) → deliver → report outcome → cleanup → prune → release. Logic is in `_shared/dispatch.ts` so it is unit-testable.
- New shared modules: `cors.ts` (single configured origin; `*` only with a logged warning if `ALLOWED_ORIGIN` is unset), `auth.ts` (constant-time secret compare, used by `push-dispatch` and `cleanup-attachments`), `endpoint.ts` (SSRF allow-list moved out of `push.ts` unchanged), `dispatch.ts`.
- `supabase-js` pinned to `2.45.4` (matches the frontend) in all six functions; `web-push` was already pinned. Push delivery gets a 10 s timeout.
- `verify_jwt = false` kept for all six, now documented in `config.toml` with the reason (anonymous endpoint; user tokens verified with `auth.getUser`; cron endpoints secret-protected; publishable-key projects cannot use the gateway check).
- `send-message`, `upload-profile-picture`, `remove-profile-picture`: only the import/CORS lines changed; behaviour untouched.

### Phase 5 — features
**None activated.** Activation means flipping `CONFIG.BACKEND.*.enabled`; doing that without the SQL, functions and secrets deployed would make the UI call things that do not exist, which the brief forbids. I reviewed each feature by reading frontend, Edge Function and SQL together and by automated contract checks (every frontend RPC exists, is granted to the right role, and no service-only function is reachable from the browser; every table/RPC/parameter used by the Edge Functions exists).

| Feature | Review result | Activated? |
|---|---|---|
| Message attachments | Contract consistent: multipart `attachments[]`, 1 MB / 2 files enforced client and server, re-encoded server-side, private bucket, recipient-only signed URLs, rollback on failure | **No** — needs SQL 5 applied, `send-message` deployed, `IP_SALT`, live upload/signed-URL test |
| Profile pictures (upload, replace, remove) | Consistent: JWT verified, per-user rate limit, new file committed before the old is removed, failed removal queued for cleanup | **No** — same prerequisites, plus confirm avatar URLs still load after the policy removal |
| Referral tracking / rewards / leaderboard / monthly competition / profile customization | Consistent with the approved model: badges, cosmetics and a competition only; no points, credits or money anywhere in the schema (checked). Eligibility, caps and unlock rules are enforced in SQL | **No** — SQL 6 + 8 never run; Auth "Confirm email" must be ON; competition row must be created |
| Notification preferences | Own-row RLS, column-limited grants, UI reads/writes only those columns | **No** — needs SQL 6 applied |
| Web Push | Implementation complete and now hardened; frontend/function request shapes match | **No** — needs SQL 6 + 8, both functions deployed, VAPID + `CRON_SECRET` secrets, a scheduler, and a real device test |

## 2. Files modified / added
**Added:** `sql/8_push_security_hardening.sql`, `sql/8_down.sql`, `sql/8_tests_phase4.sql`, `supabase/functions/_shared/{auth,cors,dispatch,endpoint}.ts`, `tests/{edge-logic.test.mjs,sql-contract-check.mjs,run-all.sh,last-stage2-static-run.txt}`, the three Stage 2 reports.
**Modified:** `supabase/config.toml` (comments only; values unchanged), `supabase/functions/{push-subscription,push-dispatch}/index.ts` (rewritten), `{send-message,upload-profile-picture,remove-profile-picture,cleanup-attachments}/index.ts` (import/CORS/secret-compare lines only), `_shared/push.ts` (endpoint list moved, timeout added), `CHANGELOG.md`, `DEPLOYMENT-INSTRUCTIONS.md`, `tests/last-browser-run.txt`.
**Unchanged (byte-identical to Stage 1):** every frontend file (HTML, CSS, JS, service worker, manifest), `_headers`, `_redirects`, `sql/1–7`, `config.js`, scripts, backups. The original Stage 1 ZIP was not touched.

## 3. Security improvements, summarised
Race-free device cap and registration; cross-account subscription takeover blocked; atomic test rate limit; no overlapping dispatch runs; no duplicate delivery; failed pushes retried instead of silently dropped; constant-time cron secret check; open-redirect defence for notification URLs in the database; avatar bucket no longer listable; pinned server dependencies; single-origin CORS available.

## 4. Behaviour changes to be aware of
- A failed push is retried (up to 5 times) instead of being marked pushed immediately.
- Registering an endpoint that belongs to another account with different keys now returns 409 (before: silently re-assigned).
- With `ALLOWED_ORIGIN` unset CORS stays `*` (compatible), but it should be set.
