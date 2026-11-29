# Stage 2 Handover

## State
Project: `ME2U-V2-STAGE1` (frontend = professional UI v3.1.0 + Stage 1 CSP fixes = cache `me2u-v3.1.1`). Backend untouched.

## Files modified / added
See Integration Report §4. Originals: `backups/original-ui-integrated-v3.0.1/`.

## Backend components preserved (unchanged, byte-identical to the input)
`sql/1..7`, all six Edge Functions + `_shared/{image,push}.ts`, `supabase/config.toml`, `_headers`, `_redirects`, storage buckets/policies (defined in `5_upgrade_backend.sql`), RLS and grants.

## Existing feature switches (`assets/js/config.js`, all `enabled:false`)
`BACKEND.messageAttachments`, `profilePictures`, `notifications` (also needs `vapidPublicKey`; currently ""), `referrals`. `scripts/enable-features.sh attachments|avatars|push|referrals|all [VAPID_PUBLIC_KEY]` flips them. Not run in Stage 1. Enable only after the matching SQL/functions/secrets are deployed and tested.

## Push implementation status
Present and unchanged: `push-subscription`, `push-dispatch`, `_shared/push.ts`, SW `push`/`notificationclick`, `notify.js`, `notification_preferences`, `notifications`, `push_subscriptions`. Frontend/function request shapes match (static). Nothing deployed or tested live. No alternative push implementation was introduced.

## Known backend issues observed (not fixed, by design)
- `push-subscription`: per-user device cap is read-then-delete-then-upsert, not atomic (race).
- `push-dispatch`: no run lock or lock renewal; two overlapping runs can double-send; `pushed_at` is set even when delivery failed ("never retried").
- All functions have `verify_jwt=false` in `config.toml` (auth done in code; `push-dispatch` via `x-cron-secret`); `send-message`/`cleanup-attachments` should be re-reviewed for this.
- `ALLOWED_ORIGIN` defaults to `*` in every function's CORS.
- `send-message` rate limiting trusts `cf-connecting-ip`, then falls back to `x-forwarded-for`; fine only behind Cloudflare. Requires `IP_SALT` >= 32 chars or returns 503.
- Functions import `supabase-js@2` unpinned from esm.sh; frontend loads `supabase-js@2.45.4` from jsDelivr **without SRI**.
- CSP has no `unsafe-inline`; keep it that way (Stage 1 made the UI compliant).

## Missing / not available
- **Migration 8 is not in this package** (`sql/` ends at 7). Stage 2 must supply it.
- No live test of any SQL, RLS, function, storage or push behaviour has ever been run in this project's Stage 1.
- Backend support absent for: privacy visibility toggles, change email, change password with current password, username change, "with images" inbox filter, in-app account deletion.

## Stage 2 must
1. Review/apply Migration 8 (in a staging project first), atomic push registration, dispatch locking + renewal, retry/backoff.
2. Resolve the issues above; decide on `verify_jwt`, CORS origin, SRI/pinned imports.
3. Configure secrets (`IP_SALT`, VAPID, `CRON_SECRET`, `ALLOWED_ORIGIN`), then enable switches one at a time and test live.
4. Re-run `node tests/static-check.mjs` and `python3 tests/browser-test.py` (note: browser test uses a mocked Supabase client; add live tests).
