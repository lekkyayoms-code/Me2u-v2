# ME2U V2 — Final audit report (Stage 3, Phase 6 and 7)

**Scope:** the supplied `ME2U-V2-STAGE2-COMPLETED.zip` (113 files), `STAGE-2-COMPLETION-REPORT.md`, `STAGE-2-TESTING-REPORT.md`, `STAGE-3-HANDOVER.md`.
**Method:** every SQL file, Edge Function, shared module, service worker, config, header file and the security-relevant frontend JavaScript was **read**; every automated suite was **re-run**; new tests were written and run; defects were fixed only where they could be verified.
**Environment limits (decisive):** sandbox with Node 22, Python, headless Chromium. **No PostgreSQL, no Deno, no Supabase project, no network.** Therefore no SQL, RLS, trigger, storage policy, Edge Function runtime, Auth flow or push delivery was executed. Conclusions about those areas come from **code reading only** and are labelled as such.
**Production safety:** nothing was deployed, no database or Supabase setting was touched, nothing was pushed to GitHub, the original Stage 2 ZIP is untouched.

## 1. Summary

| | |
|---|---|
| Overall | A well-structured, defensively written codebase. **Not proven**: the whole backend remains unexecuted. Safe to take to **staging**, not to production. |
| Issues found | 19 findings (S3-01 … S3-19): 3 fixed and tested, 1 fixed-in-source for tooling/docs, 1 fix prepared but unexecuted, 14 open or owner decisions |
| Highest risks | S3-05 backend never executed (blocker); S3-06 no SRI on the CDN script; S3-07 global lock in referral qualification; S3-03 images are sanitised, not re-encoded |
| Stage 2 claims checked | Test results reproduced exactly (static, contract, 13 edge-logic, 92 browser). One claim was **inaccurate** (S3-03). One claim (frontend byte-identical to Stage 1) **could not be verified**: the Stage 1 ZIP was not supplied |

## 2. Frontend audit

Inspected: `index.html`, `dashboard.html`, `u.html`, `privacy/terms/offline/404.html`, `assets/js/*` (19 files), `sw.js`, `manifest.webmanifest`, `_headers`, `_redirects`, `robots.txt`, `config.js`, `configure.sh`, `scripts/*`.

| Area | Result | Evidence |
|---|---|---|
| Local references / assets | OK | static check: all `src/href` targets, manifest icons and SW precache files exist; no duplicate ids; every `$("#id")` exists |
| JavaScript errors | none found in mocked runs | `browser-test.py` (92) and `csp-test.py` (36 incl. error capture on 10 pages) |
| XSS | no sinks found | only `innerHTML` use is a constant icon string in `ui.js`; user text goes through DOM nodes/`textContent`; `highlight()` builds nodes; `href/src` assignments use own links, `blob:` or signed/public Supabase URLs; CSP `img-src` limits image origins |
| CSP in a real browser | OK (mocked backend) | real `_headers` served; 10 pages, zero `securitypolicyviolation`; no inline script/style |
| Auth pages | OK in mocks | sign-up (13+ checkbox, ≥ 8 chars), login, forgot, reset, referral code capture and validation (`/join/CODE`, `?ref=`; malformed rejected) |
| Dashboard / inbox / profile / settings / rewards / notifications | OK in mocks | all 8 routes reachable; search, filters, bulk actions, detail, report, delete, profile save |
| Attachments, avatars, push, referrals | **UI correct, features OFF** | `config.js` switches all `false`; UI states honestly that features are off; live behaviour untested |
| Responsive | OK | no horizontal overflow at 360 px on 12 views/pages |
| PWA / offline | OK in Chromium | SW registers, cache versioned, offline navigation shows `/offline.html`, no HTML/authorised/cross-origin caching. Install on real devices: **not tested** |
| Broken user journeys | none found by tests | but journeys that depend on a real backend are untested |
| Config consistency | **defect fixed** (S3-02) | `config.js` carried a real project URL/key; `configure.sh` could not replace them |
| Stale material | fixed (S3-19) | duplicate UI backup folder, stale test logs, reports in the project root |

## 3. Backend audit (code reading; nothing executed)

| Area | Finding |
|---|---|
| Schema | 19 tables, 26 functions, 21 policies. Constraints sensible (length checks, status enums, no self-referral, one referrer per user). |
| RLS | Enabled on every table. Clients: own-row `select`; narrow `update` column grants; no client `insert` for messages, referrals, badges, notifications, subscriptions. Reading of `1_tables/2_rls/5/6/8` found **no policy that exposes another user's rows**. |
| Functions | All privileged functions: `SECURITY DEFINER`, fixed `search_path`, `revoke … from public, anon, authenticated`, `grant … to service_role`. Client RPCs (`get_public_profile`, `get_my_referral_summary`, `get_my_referrals`, `get_leaderboard`, `set_my_appearance`) derive the user from `auth.uid()`, never from a parameter. Migration 8's self-check asserts this (never run). |
| Triggers | `handle_new_user` swallows referral errors so sign-up cannot be blocked; deletion-queue triggers are `BEFORE DELETE` and idempotent. |
| Storage | Bucket limits/MIME in SQL; message path begins with the recipient id, matching the select policy; no client write policies. |
| Edge Functions | JWT verified with `auth.getUser`; user id never taken from the request; cron endpoints compare `x-cron-secret` in constant time and refuse when unset; push endpoints limited to real push services (SSRF); payloads never contain message text; rollback on failed upload. |
| Rate limiting | Atomic via advisory locks (messages, avatar changes, push tests); dispatch lock with expiry; claim lease with `SKIP LOCKED`; retry backoff; terminal failure. Logic of the Edge side is unit-tested against a fake; the SQL side is untested. |
| Frontend ↔ backend contract | verified statically: every frontend RPC exists and is client-granted; every table/RPC/parameter used by the functions exists; request shapes match. |
| Not verified | anything that depends on Postgres/Deno/Supabase behaviour (syntax and semantics of SQL, `NOT VALID`/`VALIDATE` blocks, `has_function_privilege('public', …)` self-check, `#variable_conflict`, jsonb filters such as `.neq("attachments","[]")` in `cleanup-attachments`, `esm.sh`/`npm:` imports on Deno, real CORS). |

## 4. Security audit

| Check | Result |
|---|---|
| Unauthorized DB access / cross-user exposure | none found in code; **not tested at runtime** |
| Broken RLS / privilege escalation | none found in code; users cannot update `slug`, `referral_code`, `avatar_*`, `id`; cannot read `endpoint/p256dh/auth` |
| Insecure functions / SQL injection | none: functions use bound variables; no dynamic SQL from user input (the only `format()` is in migration 8's constraint loop with constant values) |
| Insecure uploads | **S3-01 fixed**, **S3-03 open** (see below) |
| Unauthorized attachment access | policy + path design correct on paper; untested |
| Exposed secrets | none (scan of all text files: no service-role/`sb_secret_`/VAPID private/JWT/`sb_publishable_`). A **real project URL and publishable key** were present in `config.js` (public by design) — removed (S3-02). The owner's personal email appears in scripts/docs (removed) and in `privacy.html`/`terms.html` (S3-09) |
| Auth bypass | Edge user endpoints verify the JWT server-side; `verify_jwt=false` is deliberate and documented |
| Notification abuse | test notifications 3/min, 10/h; device cap 5; payload without message text; same-site URL check in DB and SW |
| Referral manipulation | self-referral and duplicate attribution blocked by constraints; email confirmation, 24 h age, 20/day cap enforced in SQL; farming with many real inboxes is **not** detected (S3-12) |
| Insecure configuration | CORS `*` if `ALLOWED_ORIGIN` unset (S3-18); no SRI (S3-06); repo directories would be published if the root is deployed (S3-08, mitigated by `build-web.sh`) |

## 5. Findings

Severity is my judgment. "Status" is the state in the delivered package.

| ID | Sev | Finding | Status |
|---|---|---|---|
| S3-01 | Medium | `image.ts` kept everything after a JPEG's end-of-image marker, so a polyglot/payload-carrying JPEG was stored (reproduced with a test against the Stage 2 code). WebP parsing ignored the RIFF length | **Fixed and tested** (20 tests; the new test fails on the old code). The WebP change is defensive: no WebP failure was reproduced |
| S3-02 | Low | `config.js` contained a real Supabase URL and publishable key (five occurrences); `configure.sh` looked for placeholders that did not exist and replaced only the first match per line | **Fixed**: placeholders, global replace, fail-if-placeholder-remains; static test prevents regression; `configure.sh` and `build-web.sh` exercised on scratch copies |
| S3-03 | Medium | `image.ts` validates type, size and pixel count and strips metadata, but does **not** re-encode, although the Stage 2 report says "re-encoded server-side". Image bytes that decode oddly are stored as sent; safe serving relies on fixed `Content-Type` and Supabase's headers | **Open.** Claim corrected here. Decide whether to re-encode (needs an image library on Deno) |
| S3-04 | Low | `reports.body_copy` has no length limit and any user may insert reports (unbounded storage via the API) | **Fix prepared** (`sql/9_audit_hardening.sql`, 500 chars), **never executed** |
| S3-05 | **Blocker** | No SQL, RLS, trigger, storage policy, function or push path has ever run on Postgres/Deno/Supabase (Stage 1 backend included) | **Open.** Staging run required |
| S3-06 | Medium | supabase-js loaded from jsDelivr without Subresource Integrity (`script-src` allows the CDN) | **Open.** Hash cannot be computed offline; procedure in `DEPLOYMENT-GUIDE.md` §3 |
| S3-07 | Medium (perf) | `qualify_referrals_for` takes one **global** advisory lock for every call, and it runs on each Rewards load and appearance change; concurrent users serialise | **Open, not changed** (cannot test). Proposed fix: shared global lock + per-referrer exclusive lock for single-user calls, exclusive global lock for the worker |
| S3-08 | Low | Deploying the repository root would publish `sql/`, `supabase/`, `tests/`, `docs/` | **Mitigated**: `scripts/build-web.sh` → `dist/` with web files only; documented |
| S3-09 | Low | Owner's personal Gmail address is in `privacy.html`/`terms.html` (published contact) and was in scripts/docs | Scripts/docs fixed; **owner to confirm** the public pages |
| S3-10 | Low | `send-message` trusts `cf-connecting-ip` then `x-forwarded-for`; if both are absent all callers share the `"unknown"` bucket (5 messages/10 min for everyone) | **Open.** Acceptable behind Cloudflare/Supabase; consider failing closed |
| S3-11 | Low | Duplicate-message check is not atomic with the insert; `cleanup-attachments` is sequential and capped at 500 rows/run | **Open** |
| S3-12 | Medium (product) | Referral abuse relies on confirmed email + 24 h + daily cap; disposable emails and multi-account farming undetected | **Open / owner decision** |
| S3-13 | Medium (privacy) | `get_my_referrals` shows invitees' display names to the referrer | **Owner decision** |
| S3-14 | Low | Month boundaries use `date_trunc('month', now())` in the session time zone (UTC on Supabase by default) | **Open** |
| S3-15 | Info | Message blocklist is substring-based (`"kys"` can match inside words) and trivially bypassed | **Open** |
| S3-16 | Medium (product/legal) | Not built: privacy visibility toggles, change email, change password with current password, username change, "with images" filter, **in-app account deletion** (privacy page says to email the owner) | **Open / owner decision** |
| S3-17 | Info | No CI | Sketch in `GITHUB-SETUP-GUIDE.md` §5 (untested) |
| S3-18 | Low | CORS falls back to `*` when `ALLOWED_ORIGIN` is unset; notifications older than 24 h are never pushed; `remove-profile-picture` has no rate limit | **Open** (set `ALLOWED_ORIGIN`; others by design/low) |
| S3-19 | Info | Obsolete duplicate UI backup (244 KB), stale test logs, reports cluttering the root, a stale config reference | **Fixed** (cleanup; see §6) |

## 6. Cleanup performed (Phase 7)
Removed `backups/original-ui-integrated-v3.0.1/` and `tests/last-*-run.txt` (still present in the untouched original ZIP). Moved all Stage 1/2 reports to `docs/history/`. Added README, CONTRIBUTING, SECURITY, `.gitignore`, `.env.example`, architecture/deployment/migration/GitHub/release docs, `scripts/build-web.sh`, `sql/9_*`. Checked: no missing referenced files (static check), no duplicate tables/indexes across migrations (contract check), no real secrets, markdown links resolve. **Not removed:** unused-code removal was not attempted (no safe automated way without a live backend); `STAGE-3-HANDOVER.md`'s item "Frontend `supabase-js` has no SRI" remains open.

## 7. Stage 1 / Stage 2 functionality intact?
* **Stage 2 changes** (migration 8, six functions, shared modules): present and unmodified except `image.ts`; automated suites that cover them pass.
* **Frontend**: only `assets/js/config.js` content changed (placeholders). The 92-test browser suite, run after all changes, passes.
* **Stage 1 byte-identity** claimed by Stage 2: not verifiable here.
* **Live behaviour of anything**: unknown.

## 8. Remaining risks (ordered)
1. Entire backend unexecuted (S3-05) — the single largest risk; a migration error would surface on staging, 8/9 are transactional so they apply nothing on failure.
2. Avatar bucket: migration 8 drops the listing policy on the assumption that public URLs still work — must be confirmed.
3. No SRI (S3-06). 4. Referral abuse and privacy decisions (S3-12/13). 5. Image handling is strip-only (S3-03). 6. Contention in referral qualification (S3-07). 7. Missing account features, esp. in-app deletion (S3-16). 8. Real-device PWA/push behaviour (especially iOS) unseen. 9. Legal review of Privacy/Terms outstanding.
