# ME2U V2 — Final release checklist

Nothing below is ticked. Every box must be ticked **by a person who actually did it**, with the result recorded in `FINAL-TESTING-REPORT.md` ("Staging results").
A box that cannot be ticked is a release blocker unless the owner explicitly accepts the risk in writing.

## A. Owner decisions (before anything is deployed)
- [ ] Owner has read `FINAL-AUDIT-REPORT.md` (especially "Remaining risks") and `FINAL-TESTING-REPORT.md`.
- [ ] Referral privacy: is it acceptable that a referrer sees the display names of people they invited (`get_my_referrals`)? (S3-13)
- [ ] Referral abuse: is "confirmed email + 24 h + 20/day" enough for the competition prize you plan to offer? (S3-12)
- [ ] Contact email in `privacy.html` / `terms.html` is the one you want public. (S3-09)
- [ ] Missing account features (change email, change password with current password, username change, in-app account deletion) are acceptable for launch, or built first. (S3-16)
- [ ] Legal review of Privacy Policy and Terms completed (not done by the authors).
- [ ] License chosen for the repository (or "all rights reserved" confirmed).

## B. Staging backend (a separate Supabase project)
- [ ] Production backup taken and **restore proven**.
- [ ] Migrations applied in order 1, 2, 3, 5, 6, 8 (and 9 if approved) without error; migration 8 self-check passed.
- [ ] `4_tests.sql`, `7_tests_push_referrals.sql`, `8_tests_phase4.sql` run; every expectation met; results recorded.
- [ ] Concurrency tests: parallel `register_push_subscription` (device cap holds), two simultaneous `push-dispatch` calls (one returns `locked`), concurrent claims.
- [ ] RLS / grants at runtime: as `anon` and `authenticated`, other users' rows, `endpoint/p256dh/auth`, `referrals`, `notifications` of others are unreachable; service-only functions are not callable.
- [ ] Storage: both buckets exist with the right limits; avatar URL still loads **and** bucket listing as anon fails; another user cannot read a message attachment; recipient can via signed URL.
- [ ] Auth: sign-up, confirmation email, login, logout, reset; "Confirm email" is ON; SMTP is the custom provider; Site/redirect URLs correct.
- [ ] Six Edge Functions deployed (`clever-action` untouched); secrets set (`ALLOWED_ORIGIN`, `IP_SALT`, `CRON_SECRET`, VAPID trio); functions compile and start on Deno; `npm:web-push` import works.
- [ ] Function checks from `DEPLOYMENT-GUIDE.md` section 8: `push-dispatch`/`cleanup-attachments` return 401 without/with wrong secret; anon key rejected by user endpoints; CORS returns only your origin.
- [ ] Schedulers created and observed running; `push-dispatch` every 1-5 min, `cleanup-attachments` daily.

## C. Live feature tests (one feature at a time; stop on any failure)
- [ ] **Attachments:** 1 and 2 images accepted, 3rd rejected, > 1 MB rejected, wrong type rejected, JPEG with appended bytes stored without them, recipient sees image, delete message → file queued and removed, 30-day expiry works, rate limits (6th message in 10 min → 429).
- [ ] **Profile picture:** upload, replace (old file removed), remove, 11th change in an hour → 429, avatar visible on public page.
- [ ] **Referrals:** `/join/CODE` sign-up → pending; confirm email; qualification after min-age (lower `referral_min_age_hours` on staging only); self-referral impossible; daily cap; badges at 3/10/25/50; leaderboard month/all-time and opt-out; competition shows; locked reward refused by `set_my_appearance`; public page shows only unlocked looks.
- [ ] **Notification preferences:** each switch saved and honoured.
- [ ] **Web Push:** real Android Chrome and iPhone (Home Screen install); subscribe; test notification (4th in a minute → 429); 6th device evicts oldest; same browser, second account (ownership rule → 409 for foreign keys); preference off → no push; kill push service → retries then terminal; 410 → subscription removed; notification click opens the right view; **payload contains no message text**.
- [ ] **PWA:** installs on Android and iOS, offline page shown offline, update banner after a version bump, private pages not in the cache (DevTools > Application).
- [ ] **Front end on a real domain:** CSP header present, no console violations on `/`, `/dashboard.html`, `/u/<slug>`; `/u/*` and `/join/*` rewrite; HSTS; 404 page.
- [ ] Accessibility/contrast spot-check (keyboard, screen reader) and responsive check on 360 px phones and a tablet.

## D. Hardening items to settle
- [ ] SRI hash added to the supabase-js script tags, or the library vendored and the CDN removed from CSP. (S3-06)
- [ ] `ALLOWED_ORIGIN` set (not `*`).
- [ ] `build-web.sh` used so `sql/`, `supabase/`, `tests/`, `docs/` are not published. (S3-08)
- [ ] Decision on contention in `qualify_referrals_for` (global advisory lock) after measuring on staging. (S3-07)
- [ ] Decision on client-IP trust / `"unknown"` bucket in `send-message` for your hosting path. (S3-10)
- [ ] Decision on image re-encoding (strip-only today). (S3-03)
- [ ] Monitoring: Supabase function logs and DB alerts reviewed after launch; someone owns them.

## E. Repository and release hygiene
- [ ] `node tests/static-check.mjs` passes (no real URL/keys in the tree; placeholders in `config.js`).
- [ ] `sh tests/run-all.sh` passes on the commit being released.
- [ ] Secret scan of the full git history is clean (`GITHUB-SETUP-GUIDE.md` section 4); repository private until then.
- [ ] `SECURITY.md` contact is a monitored address; GitHub secret scanning + push protection enabled.
- [ ] `sw.js` `VERSION` bumped for this release; `CHANGELOG.md` updated; git tag created.

## F. Production rollout
- [ ] Maintenance window agreed; previous front-end build kept for rollback.
- [ ] Production backup immediately before; only the **missing** migrations applied (`DATABASE-MIGRATIONS.md`).
- [ ] Functions deployed (six only), secrets set, schedulers created.
- [ ] Front end deployed with **all features off**; smoke test: landing, sign-up, login, dashboard, public page, text-only message.
- [ ] Enable one feature, test live, watch logs, then the next (attachments → avatars → referrals → push).
- [ ] Rollback plan rehearsed (`DEPLOYMENT-GUIDE.md` section 10).

## G. Confirmations for this Stage 3 package
- [x] No deployment, no production database change, no migration run, no Edge Function published, no Supabase setting changed, no push to GitHub was performed (the authors had no such access in the working environment).
- [x] The original Stage 2 ZIP was not modified.
- [x] No secrets are present in the delivered project (checked by `tests/static-check.mjs` and a manual scan).
