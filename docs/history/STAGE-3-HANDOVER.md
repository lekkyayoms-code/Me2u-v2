# ME2U V2 — Stage 3 Handover

Stage 2 stopped as instructed. Stage 3 has **not** been started.

## 1. State
Project `ME2U-V2-STAGE2` = Stage 1 frontend (unchanged, cache `me2u-v3.1.1`) + Migration 8 + hardened push Edge Functions. Everything is prepared locally. **Nothing is deployed, no SQL has run anywhere, all `CONFIG.BACKEND.*.enabled` are `false`.** Read `STAGE-2-COMPLETION-REPORT.md` and `STAGE-2-TESTING-REPORT.md` first.

## 2. Configuration requirements (nothing here has been done)
| Item | Detail |
|---|---|
| Staging Supabase project | Separate from production; back up production before any production step |
| SQL order | 1, 2, 3, 5, 6, **8** (4 and 7 and `8_tests` are test scripts). Production already has 1–3 (and possibly 5/6) — check what is applied before running |
| Edge secrets | `ALLOWED_ORIGIN` (exact origin, no trailing slash), `IP_SALT` (≥ 32 chars), `CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`node scripts/generate-vapid.mjs`) |
| Functions to deploy | `send-message`, `upload-profile-picture`, `remove-profile-picture`, `cleanup-attachments`, `push-subscription`, `push-dispatch` (+ `_shared/*`). Do not overwrite `clever-action` |
| Schedulers | `push-dispatch` every 1–5 min and `cleanup-attachments` daily, header `x-cron-secret`. Nothing schedules them yet |
| Auth | "Confirm email" **ON** (referral qualification requires `email_confirmed_at`); URLs; SMTP |
| Competition | Insert a `competitions` row (prize text is data, see `DEPLOYMENT-INSTRUCTIONS.md` step 7) |
| App settings | Optional tuning in `app_settings`: `referral_min_age_hours`, `referral_daily_cap`, `push_max_devices`, `push_max_attempts` |

## 3. Activation procedure (one feature at a time; stop on any failure)
1. Staging: apply SQL; run `4_tests`, `7_tests`, `8_tests_phase4` and record results. Fix before continuing.
2. Deploy functions + secrets. Check: `push-dispatch` without the header → 401; second concurrent call → `{skipped:"locked"}`; a user JWT is rejected by `push-dispatch`; anon key as Bearer rejected by user endpoints.
3. **Attachments** (`enable-features.sh attachments`): send 1 and 2 images and a 3rd (rejected); >1 MB rejected; recipient sees them via signed URL; another user cannot; delete message → object queued and removed by `cleanup-attachments`.
4. **Profile pictures** (`avatars`): upload, replace (old object removed), remove; confirm the public avatar URL still loads **after** the migration-8 policy removal; 11th change in an hour rejected.
5. **Referrals** (`referrals`): sign up via `/join/CODE`, confirm email, wait or lower `referral_min_age_hours` on staging, run `push-dispatch`; check status, tier badges at 3/10/25/50, leaderboard, monthly competition, appearance unlocks (a locked reward must be refused by `set_my_appearance`), self-referral and daily cap.
6. **Push** (`push <PUBLIC_VAPID_KEY>`): real Android Chrome and iPhone (Home Screen install); subscribe, test notification (4th in a minute → 429), 6th device evicts the oldest, second account on same browser, preferences off → no push, kill the push service → retries, 410 → subscription removed.
7. Only then repeat on production, per feature, after a backup. Frontend: `config.js` change + cache bump (`sw.js` VERSION) per release.

## 3b. Commands
`sh tests/run-all.sh` (static, contract, edge-logic, mocked browser). `node --experimental-strip-types tests/edge-logic.test.mjs` needs Node ≥ 22.6.

## 4. Outstanding issues (not fixed in Stage 2)
1. **SQL never executed.** Highest risk: a syntax/semantic error surfaces only on staging. The migration is transactional, so a failure applies nothing.
2. **Frontend `supabase-js` has no SRI** (jsDelivr, `2.45.4`). Needs a network to compute the hash, or vendor the file under `/assets` and drop the CDN from CSP `script-src`.
3. **Rate limiting trusts `cf-connecting-ip`** then `x-forwarded-for` in `send-message`; acceptable only behind Cloudflare/Supabase gateway. Consider failing closed when the header is missing.
4. **`send-message` duplicate check is not atomic** with the insert (small race); `cleanup-attachments` loops are sequential and capped at 500 rows per run.
5. **Month boundaries** in referral/leaderboard functions use `date_trunc('month', now())` in the session time zone (UTC on Supabase by default). Only the daily cap was made explicit UTC.
6. **Privacy decision:** `get_my_referrals` shows a referrer the display names of the people they invited. Confirm this is wanted.
7. **Referral abuse model** relies on email confirmation + 24 h age + 20/day cap. Disposable-email and multi-account farming are not detected.
8. **Retry window:** notifications older than 24 h are never delivered (stale push is useless); they stay unpushed in the history.
9. `ALLOWED_ORIGIN` unset ⇒ CORS `*` (logged). Make it mandatory once deployed.
10. Prototype-only features with no backend still unbuilt: privacy visibility toggles, change email, change password with current password, username change, "with images" filter, in-app account deletion.
11. Still no live test of Stage 1 backend behaviour (migrations 1–7, functions, storage). Test scripts exist; they have never been run.
12. Migration 8 drops the `profile avatar public read` policy (listing). If a client ever lists the bucket, restore it from `8_down.sql`.

## 5. Not started / out of scope for Stage 2
Stage 3 itself; any deployment; real-device QA; legal review of Privacy/Terms.
