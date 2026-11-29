# ME2U V2 — Final testing report (Stage 3)

Classification used: **PASSED** (executed, met expectation) · **FAILED** · **BLOCKED** (could not be run in this environment) · **NOT TESTED** (no test exists/was run) · **REQUIRES MANUAL VERIFICATION** (needs a person, device or live service).
Nothing is reported as passed unless it was executed in this session. Output of the final run: 187 `PASS`, 0 `FAIL`, exit code 0.

**Environment:** Linux sandbox, Node 22.23, Python 3 + Playwright + headless Chromium, TypeScript compiler (syntax only). **No PostgreSQL, no Deno, no Supabase project, no network, no real browser on a phone.** Every browser test uses a **mocked** supabase-js (`tests/mock-supabase.js`) — it proves the UI and request shapes, not the backend.

## 1. Automated suites (all executed on the final tree)

| Suite | Command | Result | What it does and does not prove |
|---|---|---|---|
| Static checks | `node tests/static-check.mjs` | **PASSED** 11/11 | JS syntax (19 files + sw.js), HTML references/ids, CSP inline-style guard, manifest/SW precache, SW safety rules, secret scan, migration-6 RLS text, badge tiers, **new:** config placeholders, no real URL/key/JWT anywhere, no `.env` |
| SQL/contract (text analysis) | `node tests/sql-contract-check.mjs` | **PASSED** 14/14 | Balanced SQL, migration 8 shape and grants **as text**, table/RPC/parameter contract between SQL, functions and frontend. **Does not execute SQL** |
| Edge logic | `node --experimental-strip-types tests/edge-logic.test.mjs` | **PASSED** 13/13 | Dispatch orchestration against an in-memory fake, endpoint allow-list, constant-time compare. Proves the TypeScript is consistent with the intended SQL semantics, **not** that the SQL implements them |
| Image sanitiser (new) | `node --experimental-strip-types tests/image-sanitiser.test.mjs` | **PASSED** 20/20 | Real JPEG/PNG/WebP fixtures: metadata removed, trailing payloads removed, progressive JPEG intact, non-images/SVG/oversize/pixel-bomb rejected |
| Edge Function syntax (new) | `node tests/ts-syntax-check.cjs` | **PASSED** 12/12 files | Syntax only (no types, no Deno, no imports resolved) |
| CSP / headers (new) | `python3 tests/csp-test.py` | **PASSED** 36/36 | Real `_headers` parsed and served; 10 pages; zero CSP violations, zero JS errors; header values asserted |
| Browser UI (mocked backend) | `python3 tests/browser-test.py` | **PASSED** 92/92 | Landing/auth, dashboard views, inbox, report/delete, profile edit, notifications, rewards, leaderboard, share, 20 profile-card QR decodes, SW push handling, offline page, 12 views at 360 px |

Negative controls (executed): the hygiene check **fails** (2 failures) when the original Stage 2 `config.js` is put back; the image test **fails** (1 failure: JPEG trailing data) against the original Stage 2 `image.ts`. This shows the new tests detect what they claim to.
Scripts exercised by hand on scratch copies: `configure.sh` (replaces all 5 occurrences; rejects a wrong argument count), `build-web.sh` (14 top-level entries, no `sql/ supabase/ tests/ docs/ *.md`, referenced files all present), configure-then-build flow. Markdown relative links checked (22 links).

## 2. Required user journeys

"Mocked UI" = executed in Chromium with mocked supabase-js. "Live" = against a real Supabase project (**BLOCKED** for every row: none available).

| # | Journey | Mocked UI | Live |
|---|---|---|---|
| 1 | User registration | **PASSED** (form, validation, `signUp` payload incl. `referral_code`) | BLOCKED |
| 2 | Login | **PASSED** (login → dashboard) | BLOCKED |
| 2b | Logout | **NOT TESTED** (code reads `signOut` then redirects; no test asserts it) | BLOCKED |
| 2c | Password reset | **PASSED** (request + recovery form) | BLOCKED |
| 3 | Dashboard loading | **PASSED** | BLOCKED |
| 4 | Profile viewing and editing | **PASSED** (save call asserted) | BLOCKED |
| 5 | Profile picture upload | **NOT TESTED** (feature switch OFF; `avatar.js`/`api.js` not exercised) | BLOCKED |
| 6 | Send / receive messages | Receiving/reading/delete/report **PASSED**; public page loads and send button enables **PASSED**; **submitting a message is NOT TESTED** | BLOCKED |
| 7 | Message attachments | **NOT TESTED** in UI (switch OFF); server-side image sanitiser **PASSED** (unit) | BLOCKED |
| 8 | Referral link generation | **PASSED** (code and link shown) | BLOCKED |
| 9 | Referral tracking | **PASSED** (history rendering from mocked RPC); qualification rules are SQL → untestable here | BLOCKED |
| 10 | Referral rewards | **PASSED** (looks saved through RPC; locked look not selectable); server enforcement BLOCKED | BLOCKED |
| 11 | Referral leaderboard | **PASSED** (renders mocked data) | BLOCKED |
| 12 | Monthly referral competition | **PASSED** (prize text from mocked server data) | BLOCKED |
| 13 | Notification preferences | **PASSED** (card and toggles render) | BLOCKED |
| 14 | Web Push subscription | **NOT TESTED** end to end (UI shows honest "off" state **PASSED**) | BLOCKED / REQUIRES MANUAL VERIFICATION (real device) |
| 15 | Notification delivery | SW push handler **PASSED** (title/body/url, invalid payload, external URL ignored); dispatch logic **PASSED** (fake DB); real delivery BLOCKED | REQUIRES MANUAL VERIFICATION |
| 16 | PWA installation | manifest/icons/SW registration **PASSED**; installing on Android/iOS **REQUIRES MANUAL VERIFICATION** | — |
| 17 | Offline behaviour | **PASSED** (offline navigation shows `/offline.html`; HTML never cached) | — |

## 3. Failure scenarios

| Scenario | Result |
|---|---|
| Malformed / invalid referral code | **PASSED** (ignored; `?ref=` malformed rejected) |
| Feature switches OFF (referrals, push, attachments) | **PASSED** ("coming soon"/honest messages, no fake data) |
| Push payload invalid / external URL | **PASSED** (safe notification; external URL replaced) |
| Dispatch: failure retried, terminal after 5, lost lock, time budget, thrown error, overlapping runs, foreign completion | **PASSED** (fake DB) |
| Hostile images: text, HTML, SVG, oversize, 100000×100000 header, trailing payloads | **PASSED** |
| Push endpoint SSRF variants (http, lookalike host, credentials, localhost, link-local, oversize) | **PASSED** |
| Backend outage / network failure / 4xx-5xx handling in UI | **NOT TESTED** |
| Rate limits (message, avatar, push test), cap on devices, ownership 409 | BLOCKED (SQL) |
| Unauthorized access (RLS, storage, function auth, anon key as user token) | BLOCKED; READ in code only |
| SQL injection / privilege escalation attempts at runtime | BLOCKED |
| Concurrency (parallel registration, two dispatch workers, concurrent claims) | BLOCKED |

## 4. Failed tests and defects found by testing
* No test is failing in the delivered state.
* **Defect found by testing:** JPEG trailing data survived the sanitiser (test failed on the Stage 2 code) → fixed → passes. Documented as S3-01.
* **Defect found by static analysis:** real project URL/key in `config.js`, `configure.sh` ineffective → fixed (S3-02).
* During development my first `csp-test.py` run failed 1 of 36 because the harness lacked a mock for `get_public_profile`; this was a harness gap, not an app bug; fixed and re-run.

## 5. Blocked (not runnable here)
Execution of `sql/1…9`; `4_tests.sql`, `7_tests_push_referrals.sql`, `8_tests_phase4.sql`; the self-checks of migrations 8/9; RLS/grants at runtime; Auth (sign-up, confirmation, JWT verification); every Edge Function on Deno (compile, `esm.sh`/`npm:web-push` imports, CORS with a real origin); Storage (uploads, signed URLs, deletion queue, avatar URL after policy drop); real Web Push; schedulers; Cloudflare Pages behaviour of `_headers`/`_redirects` and the real build command.

## 6. Not tested (no test written/run)
Logout assertion; message submit from the public page; attachment and avatar UI with switches on; backend error states in the UI; `cleanup-attachments` logic (no unit test); `send-message` request validation logic (no unit test, requires Deno); performance/load of the claim and referral queries; screen-reader and contrast audit; Safari/Firefox rendering (Chromium only); tablet/desktop breakpoints beyond the 390/360 px checks.

## 7. Requires manual verification (person + real services)
The whole of `FINAL-RELEASE-CHECKLIST.md` sections B and C: staging migrations and tests, function/secret deployment checks, every live feature test, real Android Chrome and iPhone (Home Screen) push and install, WhatsApp/WhatsApp Business share links, email delivery (confirm, reset), legal review of Privacy/Terms.

## 8. Staging results (to be filled in by the person who runs them)

| Check | Date | Environment | Result | Notes |
|---|---|---|---|---|
| Migrations 1,2,3,5,6,8,(9) applied | | | | |
| `4_tests` / `7_tests` / `8_tests_phase4` | | | | |
| Function checks (401, CORS, locked) | | | | |
| Attachments / avatars / referrals / push | | | | |
| Real-device PWA + push | | | | |

## 9. How to reproduce
```sh
npm i -D typescript            # optional (syntax check); otherwise that step prints SKIP
python3 -m pip install playwright opencv-python numpy && python3 -m playwright install chromium
sh tests/run-all.sh            # Node >= 22.6
```
