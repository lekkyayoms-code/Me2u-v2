# ME2U V2 — Stage 2 Testing Report

Environment: sandbox with Node 22 and headless Chromium (Playwright). **No PostgreSQL, no Deno, no Supabase project, no network.** Consequently **none of the SQL in migration 8 has ever been executed**, and no Edge Function has run on Deno. Everything marked PASS below was actually executed; everything else is listed in section 3 as NOT performed.

## 1. Tests actually performed

| # | Test | How | Result |
|---|---|---|---|
| 1 | Stage 1 static checks (`node tests/static-check.mjs`): JS syntax (19 files), HTML references, duplicate ids, JS→HTML ids, CSP inline-style guard, manifest/SW precache, SW safety rules, secret scan, migration-6 RLS structure, badge tiers, no points/credits | executed | **All pass** |
| 2 | Stage 1 browser regression (`python3 tests/browser-test.py`, headless Chromium, **mocked** Supabase client) — navigation, views, responsive 360 px overflow, offline page, etc. | executed after all Stage 2 changes | **92/92 pass** |
| 3 | SQL/contract static checks (`node tests/sql-contract-check.mjs`) — text analysis only: balanced `$$`/parentheses in all 10 SQL files; migration 8 in one transaction with a self-check; every migration-8 function is SECURITY DEFINER + fixed search_path + revoked from public/anon/authenticated + granted to service_role; no duplicate tables/indexes across migrations; policies in 5–8 created idempotently; every table/RPC/parameter used by the Edge Functions exists in SQL; every frontend RPC exists, is granted to a client role, and none is service-only; no secrets in source; all `CONFIG.BACKEND` switches still `false`; `supabase-js` pinned and shared CORS used in all six functions; constant-time secret compare on both cron endpoints | executed (a first run reported a false positive caused by my own check also scanning `8_down.sql` and unnamed indexes; the check was corrected and re-run) | **All pass** |
| 4 | Edge-function logic unit tests (`node --experimental-strip-types tests/edge-logic.test.mjs`) — **13/13 pass**: constant-time compare; push-endpoint allow-list accepts real services and rejects `http`, lookalike hosts, credentials in URL, link-local/localhost, oversized, malformed; outcome mapping; dispatch run: delivers all rows and releases lock; overlapping runs (one exits `locked`, every row sent exactly once); failures retried and never marked pushed, terminal after 5 attempts; backoff respected then succeeds; "push not configured" defers without counting an attempt; lost lock aborts further batches; time-budget exhaustion releases rows without an attempt; lock released when delivery throws; a stranger cannot complete another worker's claim | executed | **All pass** |
| 5 | Diff of the project against the Stage 1 ZIP | executed | Frontend, `sql/1–7`, `_headers`, `_redirects`, `config.js` identical; only the files listed in the completion report differ |

**Limit of test 4:** it exercises the TypeScript orchestration against an *in-memory fake* that I wrote to mirror the intended SQL semantics. It proves the Edge Function logic is consistent with that design, **not** that the SQL implements it.

## 2. Failures / issues found
- No test failed in the final run.
- During development, test 3's first run flagged a "duplicate index" that was a defect in the check itself (see above), not in the migrations.
- Review findings that remain open are in `STAGE-3-HANDOVER.md` section 4.

## 3. Tests NOT performed (could not be, in this environment)
Do not treat any of these as passed.

- **Execution of `sql/8_push_security_hardening.sql`** (syntax, semantics, the self-check, idempotent re-run), `sql/8_down.sql`, and whether the NOT VALID/VALIDATE constraint blocks behave on legacy rows.
- **`sql/8_tests_phase4.sql`** — written to cover: registration, idempotency, device cap, cross-user takeover refusal, legitimate re-assignment, constraints, test rate limit, lock acquire/renew/release/expiry, claim/duplicate-claim/complete/retry/terminal failure, cleanup keeping healthy devices, URL constraint, plus role-level permission-denied checks. **Never run.**
- True concurrency tests (parallel registrations hitting the cap, two simultaneous dispatch workers, concurrent claims) against a real database.
- RLS and column-grant behaviour at runtime for anon / authenticated / service_role; `has_function_privilege` self-check behaviour.
- Supabase Auth (sign-up, confirmation, JWT verification via `auth.getUser`), authorization of every Edge Function, CORS with a real `ALLOWED_ORIGIN`.
- Storage: attachment upload/signed URL, profile-picture upload/replace/remove, deletion queue processing, **avatar URLs still loading after the listing policy was dropped**, bucket limits and MIME enforcement.
- Real Web Push: VAPID, subscription on a real browser, delivery, 404/410 handling, notification click, iOS Home-Screen requirement.
- Referral flow end to end (code capture, sign-up trigger, 24 h age and email-confirmation rules, daily cap, badges, leaderboard, monthly competition, appearance unlocks) with real accounts.
- Notification preferences against a real RLS table.
- Deno type-check/compile of the Edge Functions and the `npm:web-push` import.
- CSP behaviour in a real browser against the real `_headers`; Android/iOS install; screen-reader and contrast audit.
- Load/performance of the claim query and indexes on realistic data.

## 4. How to close the gap
On a **staging** Supabase project: apply sql 1–3, 5, 6, 8 in order; run `sql/4_tests.sql`, `sql/7_tests_push_referrals.sql`, `sql/8_tests_phase4.sql`; deploy the six functions; set secrets; run the live checklist in `STAGE-3-HANDOVER.md` section 3; record real results here.
