# ME2U V2 backend audit and corrections

Audit date: 2026-11-27

## Scope
Reviewed the database schema and policies, upgrade migration, anonymous message Edge Function, profile picture Edge Functions, image validation helper, cleanup worker, and frontend Storage/API calls. No Supabase credentials were added and no remote project was changed.

## Confirmed integration defects and corrections

### 1. Recipient access to private message pictures
**Finding:** The dashboard uses `storage.from("message-attachments").createSignedUrl(...)` under the recipient's authenticated Supabase session. The migration previously created no `SELECT` policy for the private bucket, so signed URL creation would fail for recipients.

**Correction:** `sql/5_upgrade_backend.sql` now creates `message attachment recipient read`, restricted to authenticated users whose `auth.uid()` matches the first folder in the object path. The sender stores objects under `<recipient_uuid>/<message_uuid>/<random_filename>`. There are still no client-side write/delete policies.

### 2. Message and upload rate limits were race-prone
**Finding:** The original Edge Function separately counted existing limits and inserted counters after sending. Concurrent requests could all pass the count before any inserted a counter.

**Correction:** The migration now adds `consume_message_limits(...)`, a `SECURITY DEFINER` RPC restricted to `service_role`. It uses transaction-scoped advisory locks, checks the existing limits (5 messages / 10 minutes per IP hash, 30 / hour per recipient, and 5 MB / 10 minutes per IP hash and recipient), then records usage atomically. `send-message` calls this RPC before inserting the message.

**Trade-off:** A request that consumes a limit and then fails during database/storage work still consumes quota. This is conservative and prevents attackers from using failures to evade limits. The endpoint rolls back the message and uploaded objects if an attachment write fails.

### 3. Profile picture replacement could leave old objects behind
**Finding:** The first implementation used fixed extension-specific paths and did not remove an old JPG when replacing it with PNG/WEBP. It also could delete the just-uploaded object if a database update failed while reusing a path.

**Correction:** `profiles.avatar_path` is now tracked. Uploads use unique object paths, update the profile only after the new object is stored, and remove the previous object only after the database update succeeds. Failed old-object deletion is queued. Removal clears the profile reference first, then deletes or queues the old object. Account deletion queues the tracked avatar path, with legacy-path fallback.

### 4. Profile picture rate limits were race-prone
**Finding:** The old endpoint counted then inserted a profile upload counter in separate requests.

**Correction:** Added `consume_profile_picture_limit(uuid)`, also serialized with an advisory transaction lock and executable only by `service_role`. It enforces 10 changes per user per hour.

### 5. Cleanup bookkeeping
**Correction:** The scheduled cleanup worker now also prunes old rate-limit bookkeeping (older than 48 hours). This does not delete messages or profile pictures. Its 30-day retention operation still clears only message `attachments` and removes objects from `message-attachments`; message text and profile pictures are retained.

## Checks performed in this workspace

- All 14 frontend JavaScript files passed `node --check`.
- Backend TypeScript files passed a TypeScript syntax/type pass using a minimal local Deno/Supabase declaration shim. This is **not** a Deno runtime compile and does not validate the remote Supabase SDK import at runtime.
- Source-level inspection confirms the dashboard's signed-URL call matches the new recipient Storage policy and the sender's object path layout.
- No database migration was executed. No Edge Function was deployed. No credentials were inserted. No GitHub or Cloudflare deployment was made.

## Remaining staging requirements

1. Use a separate Supabase staging project. Do not use the production project for initial migrations or test messages.
2. Apply base migrations in order (`sql/1_tables.sql` through `sql/3_trigger_rpc.sql`), then `sql/5_upgrade_backend.sql` if the staging project is new. If staging already has the base schema, apply only migration 5.
3. Deploy the four functions separately: `send-message`, `upload-profile-picture`, `remove-profile-picture`, and `cleanup-attachments`. Do not overwrite `clever-action`.
4. Set staging secrets: `ALLOWED_ORIGIN=http://127.0.0.1:8000` for local browser testing, a strong random `IP_SALT`, and a separate strong random `CRON_SECRET`. Supabase supplies the service-role secret; never copy it into frontend files or the ZIP. If staging is later tested from a hosted preview, change the allowed origin to that exact origin.
5. Configure only the staging URL and public anon/publishable key in `assets/js/config.js`; enable the two feature switches only after functions and migration are deployed.
6. Test anonymous text and picture sends, recipient-only signed URL access, cross-account denial, profile upload/replace/remove, failed upload rollback, message deletion queue, 30-day cleanup, and cleanup-secret rejection.
7. Confirm a scheduled daily invocation of `cleanup-attachments`; deploying the function alone does not schedule it.
8. Only after staging passes should production migration/deployment and the new GitHub repository be prepared.

## Known limitations / decisions

- The cleanup worker processes at most 500 expired messages and 500 queued objects per invocation. Run it daily; if a large backlog exists, invoke it repeatedly until drained.
- The 30-day clock uses `messages.created_at`, so message pictures expire 30 days after the message was created.
- Profile avatars are intentionally public because they appear on public profiles. Message attachments remain private.
- Common metadata chunks are stripped, but image parsing must still be tested with real JPG/PNG/WEBP files from Android devices. The helper does not fully decode and re-encode every image.
- The anonymous send endpoint is intentionally unauthenticated; CORS is not an authentication mechanism. Abuse controls are rate limits and validation. Consider additional bot protection only as a separately designed feature.
