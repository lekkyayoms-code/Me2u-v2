# ME2U V2 Backend Audit Notes

## Corrected in this revision

- Fixed the Bearer-token parsing expression in `upload-profile-picture` and `remove-profile-picture`.
- The previous archive used a double-escaped whitespace expression, so the `Authorization: Bearer <token>` header was not stripped correctly before calling `auth.getUser`. This could cause valid profile-picture requests to fail authentication.

## Reviewed design points

- Message attachments are stored in the private `message-attachments` bucket under `<recipient-user-id>/<message-id>/<random-file-name>`.
- The recipient-read Storage policy checks the first path segment against `auth.uid()`, matching that upload path structure.
- Profile avatars are stored in the public `profile-avatars` bucket, matching the product requirement that profile pictures are publicly visible.
- Message attachment metadata is stored in `messages.attachments`; the image bytes are not stored in Postgres.
- The 30-day cleanup function clears only message attachment objects/metadata and does not delete message text or profile avatars.

## Still required before production

- Apply the base SQL files in order (`sql/1_tables.sql`, `sql/2_rls.sql`, `sql/3_trigger_rpc.sql`) to a separate staging Supabase project, then apply `sql/5_upgrade_backend.sql`.
- Test the migration against a real Supabase Postgres/Storage environment. Static inspection is not a substitute for applying it.
- Deploy Edge Functions to staging and test valid/invalid JWTs, message text-only sends, 1–2 image sends, combined-size rejection, recipient signed URLs, avatar upload/replacement/removal, deletion queue processing, and 30-day cleanup.
- Configure `IP_SALT`, `CRON_SECRET`, and `ALLOWED_ORIGIN` as Supabase Edge Function secrets. Never put the service-role key in frontend files or GitHub.
- Schedule `cleanup-attachments` with a trusted server-side scheduler that sends `x-cron-secret`. Do not expose the cron secret in browser code.
- Configure `assets/js/config.js` only with the project URL and public anon/publishable key, plus the intended Edge Function URLs and feature switches.

## Deployment status

This package is not yet production-ready. No database migration or Edge Function has been deployed by this audit. Keep the existing ME2U production project unchanged until staging tests pass.
