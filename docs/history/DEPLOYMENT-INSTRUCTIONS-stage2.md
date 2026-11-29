# Backend deployment instructions (staging first)

0. **Back up** and use a **separate staging Supabase project**. Do not run this on production first.
1. SQL Editor, in order: `sql/1_tables.sql`, `2_rls.sql`, `3_trigger_rpc.sql`, `5_upgrade_backend.sql`, `6_push_referrals.sql` (on an already-running project, skip 1-3 and 5 if already applied). Then run `sql/4_tests.sql`, `sql/7_tests_push_referrals.sql` (one statement at a time) and `sql/8_tests_phase4.sql` (rolls itself back) and compare with the comments.
2. Authentication: Site URL and redirect URLs = your Pages URL; custom SMTP for reset emails; **enable "Confirm email"** before any referral competition.
3. Generate VAPID keys: `node scripts/generate-vapid.mjs`.
4. Deploy functions (separate functions; never overwrite `clever-action`): `send-message`, `upload-profile-picture`, `remove-profile-picture`, `cleanup-attachments`, `push-subscription`, `push-dispatch`. `supabase/config.toml` already sets `verify_jwt=false` (each function verifies itself).
5. Secrets (see `EXTERNAL-CONFIGURATION.md`): `ALLOWED_ORIGIN`, `IP_SALT`, `CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
6. Schedule with header `x-cron-secret: <CRON_SECRET>`: `cleanup-attachments` daily, `push-dispatch` every 1-5 minutes.
7. Optional competition: `insert into competitions(title, description, prize_description, starts_at, ends_at) values ('...','...','<your prize text>', date_trunc('month', now()), date_trunc('month', now()) + interval '1 month');`
8. Enable ONE feature at a time and test it live before the next (order and checks: STAGE-3-HANDOVER.md section 3). Frontend: edit `assets/js/config.js` (URL, anon key only), then `sh scripts/enable-features.sh all` and `sh scripts/enable-features.sh push <PUBLIC_VAPID_KEY>`.
9. Cloudflare Pages: no build command, output `/`. Confirm `_redirects` (`/u/*`, `/join/*`) and `_headers` deployed.
10. Run `TESTING-CHECKLIST.md` section 4 on real phones.
