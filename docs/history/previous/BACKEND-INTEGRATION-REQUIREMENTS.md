> **Current package status (2026-11-27):** The backend implementation files are included in this project. They are a staging candidate, not production-certified. Read `docs/BACKEND-AUDIT-AND-FIXES.md` for fixes made during the code audit and remaining staging tests. Do not deploy against the live ME2U Supabase project before creating/choosing a separate staging project and backing it up.

# ME2U: Backend integration requirements

Audience: the backend developer. The frontend is finished and waits on these items. **Nothing here has been built or deployed by the frontend work, and no table, column, bucket or endpoint name below is an existing fact.** Names marked *(proposed)* are suggestions; if you choose different ones, change them in one place: `assets/js/config.js` (`CONFIG.BACKEND`).

## 0. How the frontend switches features on
`assets/js/config.js` → `CONFIG.BACKEND`:

| Switch | Default | Effect when `false` |
|---|---|---|
| `messageAttachments.enabled` | false | Senders can preview pictures but sending with pictures is blocked with a clear message. Text messages work as before. |
| `profilePictures.enabled` + `uploadUrl` | false | Owners can choose/crop/preview a picture but **Save is refused** with a clear message. Default initial-avatars are shown. |
| `notifications.enabled` | false | Settings shows "Not available yet". No push is requested or promised. |

The frontend never shows "sent/saved" unless the server returned 2xx (and, for profile pictures, a `{ "url": "..." }` body).

`CONFIG.LIMITS` mirrors the rules below (2 pictures, 1,048,576 bytes combined, JPEG/PNG/WEBP, 30-day retention, 2 MB profile picture). **The server must enforce every limit itself.**

## 1. Message attachments (anonymous senders)

### 1.1 Request the frontend sends (when enabled)
`POST CONFIG.BACKEND.messageAttachments.sendUrl` (default: `<SUPABASE_URL>/functions/v1/send-message`)
`Content-Type: multipart/form-data` (set by the browser)

| Field | Notes |
|---|---|
| `slug` | recipient slug, as today |
| `body` | text, 1–500 chars, as today |
| `attachments[]` | 0–2 files; field name repeated. Filenames are user-controlled: never trust them |

Headers: `apikey: <anon key>` (+ `Authorization: Bearer <anon key>` only for legacy JWT keys). No auth session, no Turnstile token.
Text-only messages keep the existing JSON contract `{slug, body}` (no `token` field).

### 1.2 Server validation (must all be enforced server-side)
- ≤ 2 files; **combined size ≤ 1,048,576 bytes** (check total after reading the body, reject streaming overruns).
- Allowed types by **magic bytes** (JPEG `FF D8 FF`, PNG `89 50 4E 47`, WEBP `RIFF....WEBP`), not by `Content-Type` or extension. Reject everything else (including video, SVG, GIF, HEIC).
- Reject decompression bombs: cap pixel dimensions (e.g. 8000×8000) before decoding.
- **Strip EXIF/GPS/metadata** (re-encode or strip) because senders are meant to be anonymous. The browser strips metadata only when the user taps "Shrink to fit".
- Generate server-side random object names; never use the client filename in the path.
- Atomicity: message row + attachment rows + storage objects succeed together or not at all; clean up orphans on failure.
- Text-only abuse rules (blocked words, duplicate check) should also consider messages with attachments.

### 1.3 Responses the frontend understands
`2xx` = success. Errors: JSON `{ "error": "human readable" }` shown to the sender as-is. Status fallbacks: 400 invalid, 403 blocked, 404 no such profile, 409 duplicate, 413 too large, 415 unsupported type, 429 rate-limited.

### 1.4 Storage (proposed, not existing)
- A **private** Supabase Storage bucket for message attachments *(name: your choice)*. No public listing, no anon write. Only the service role (your Edge Function) writes.
- Reads: the recipient only. Recommended: store the object path in the DB and return **short-lived signed URLs** when the dashboard loads messages, or expose a policy "recipient may `select` objects whose path belongs to their message". Public URLs would let anyone with a link see a private message's picture.
- Object path should include the recipient id or message id so a Storage RLS policy can match it to `messages.recipient_id = auth.uid()`.

### 1.5 Database reference *(proposed shape)*
The dashboard reads `CONFIG.BACKEND.fields.messageAttachments` (default key `attachments`) on each `messages` row: an array of at most 2 objects `{ "url": "<https url the browser can load>", "name"?: string, "type"?: string, "size"?: number }`.
Options: a `message_attachments` table joined into the `select("*")` result through a view/RPC, or a `jsonb` column. Existing RLS rules (recipient-only select/delete) must apply. Because the dashboard currently runs `from("messages").select("*")`, if you use a separate table, expose it through a view or change that single query in `dashboard.js` (`fetchPage`).
Deleting a message must delete its attachment objects (DB trigger / function, or the cleanup job below).

### 1.6 Rate limiting
Existing IP-hash limits (5 / 10 min, 30 / hour per recipient) are text-count based. Add a **byte budget** per IP hash and per recipient (e.g. 5 MB / 10 min) so pictures can't be used to burn storage. Consider a lower limit for first-time IPs. Keep returning 429 with an `error` string.

## 2. 30-day automatic deletion (message pictures only)
- Scheduled job (pg_cron, Supabase scheduled Edge Function, or similar), at least daily: delete **storage objects and attachment records** for messages older than 30 days. Decide explicitly whether the *text* of the message stays (the frontend assumes yes: it shows "Picture deleted after 30 days").
- Use `messages.created_at` (or an `attachments.created_at`) as the clock. Make the job idempotent and log failures.
- Must **not** touch the profile-picture bucket/prefix. Keep profile pictures in a separate bucket (recommended) so a mistaken prefix or policy cannot delete them.
- Frontend behaviour: a missing/403/404 picture shows a placeholder: "Picture deleted after 30 days" if the message is older than 30 days, otherwise "Picture unavailable". No errors are raised.

## 3. Profile pictures

### 3.1 Frontend contract (when enabled)
- Upload: `POST CONFIG.BACKEND.profilePictures.uploadUrl`, `multipart/form-data`, one field `file` (a 512×512 JPEG, normally under 2 MB, already cropped in the browser). Headers: `apikey: <anon key>`, `Authorization: Bearer <user access token>`.
  Success: 2xx with JSON `{ "url": "https://…" }` (a URL the browser can load, ideally publicly cacheable so the **anonymous public page** can show it). Anything else = failure (the frontend will not show a success).
- Remove: `POST CONFIG.BACKEND.profilePictures.removeUrl`, empty body, same auth. 2xx = removed.
- Display: the frontend reads `profiles.<fields.profileAvatarUrl>` (default `avatar_url`, *proposed*) on the owner's row, and the same key from the **`get_public_profile` RPC** result. **You must add the field to that RPC's `returns table(...)`** or the public page will keep showing the default avatar. The frontend tolerates it being absent or `null`.

### 3.2 Server rules
- Authenticated owner only; users can only change their own picture (derive user id from the JWT, never from the request).
- Validate magic bytes (JPEG/PNG/WEBP), size cap (2 MB), dimensions; re-encode and strip metadata.
- Overwrite-in-place or versioned path; delete the previous object when replaced or removed.
- Rate limit uploads per user (e.g. 10/hour).
- Grant: only the profile-picture column(s) updatable by the server function; keep `revoke update` on other profile columns as in `2_rls.sql`.
- Profile pictures are **public by design** (they appear on the public ME2U page). Put them in their own bucket with public read, authenticated owner write via your function.
- **Retention: kept until the owner changes or removes them. Excluded from the 30-day job.** Delete them only on account deletion.

## 4. Message links ("copy message link")
The requirements mention copying a message link. **No per-message public page exists** and none was invented. The studio therefore offers: copy message text, and downloading/sharing the generated image. If you want message links, a route + RLS-safe lookup must be designed first (privacy risk: recipients would be publishing anonymous messages).

## 5. Send function & Turnstile
The frontend no longer loads Turnstile or sends a `token`. The ME2U V2 package now includes a Turnstile-free `send-message` implementation in `supabase/functions/send-message/index.ts`. It accepts the existing JSON text-only contract and multipart picture attachments. This implementation has not been deployed or verified against a live Supabase project. Keep Turnstile disabled to match the current production frontend unless a deliberate future bot-protection redesign is completed.

## 6. Content-Security-Policy / hosting
`_headers` already allows images from `'self' data: blob: https://*.supabase.co` and requests to `https://*.supabase.co`. If pictures are served from another host (CDN, custom domain), add it to `img-src`. Serve `sw.js` and `manifest.webmanifest` from the site root.

## 7. Notifications (future)
Not implemented and not claimed. The Settings row is a placeholder. Real push needs: Web Push (VAPID) subscription storage per user, a server-side sender triggered by new messages, an opt-in UI wired to `Notification.requestPermission()`, and a service-worker `push` handler. Update `CONFIG.BACKEND.notifications.enabled` and `dashboard.js` (`#rowNotif`) when ready.

## 8. Security checklist for the backend developer
- [ ] Server-side count/size/type/magic-byte/dimension checks (§1.2)
- [ ] EXIF stripping
- [ ] Private bucket + recipient-only access for message pictures; signed URLs
- [ ] Orphan cleanup on failed sends
- [ ] Byte-based rate limit
- [ ] 30-day purge job, excluding profile pictures
- [ ] Profile picture endpoints authenticated, own-user only, rate-limited
- [ ] `avatar_url` added to `get_public_profile`
- [ ] Message delete (single and bulk `delete().in("id", [...])`) removes attachments
- [ ] RLS tests in `sql/4_tests.sql` extended for the new tables/buckets

---

# Implementation package added for the upgrade review

The following backend implementation files are now included in this ZIP (they are **not deployed**):

- `sql/5_upgrade_backend.sql` — idempotent migration adding `profiles.avatar_url`, `messages.attachments`, private/public Storage buckets, restricted rate-limit tables, and a Storage deletion queue. It replaces `get_public_profile(text)` to include `avatar_url`.
- `supabase/functions/send-message/index.ts` — updated Turnstile-free text + picture sender. Text-only JSON requests remain supported. Picture requests accept multipart `attachments[]`, enforce 2 files / 1 MB combined / JPG-PNG-WEBP magic bytes / pixel limits, strip common metadata chunks, store objects privately, and compensate/clean up if the message write fails.
- `supabase/functions/upload-profile-picture/index.ts` and `remove-profile-picture/index.ts` — JWT-authenticated owner-only profile picture endpoints. Profile images are stored in a separate public bucket and are not part of the 30-day message-picture cleanup.
- `supabase/functions/cleanup-attachments/index.ts` — protected scheduled worker. It expires message-picture objects after 30 days, keeps message text, and processes queued object deletions (including avatars when the account/profile is deleted).
- `supabase/functions/_shared/image.ts` — image signature/dimension checks and common metadata stripping.
- `supabase/config.toml` — disables platform JWT verification at the gateway; each protected profile endpoint verifies the user JWT itself, while the public send endpoint remains anonymous. The cleanup endpoint requires `x-cron-secret`.

## Deployment order (do not skip)
1. Back up the target Supabase database and confirm the project ref is the intended ME2U project.
2. Run `sql/5_upgrade_backend.sql` in the Supabase SQL Editor.
3. Deploy `send-message`, `upload-profile-picture`, `remove-profile-picture`, and `cleanup-attachments` as separate functions. Do not overwrite `clever-action`.
4. Set Edge Function secret `ALLOWED_ORIGIN` to the exact production origin (for example `https://me2u.pages.dev`), and set `IP_SALT` to a long random value. Set `CRON_SECRET` to a separate long random value for the cleanup worker. Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`; never paste or commit the service-role key.
5. Schedule `cleanup-attachments` daily using Supabase Scheduled Edge Functions / Cron, sending `x-cron-secret: <CRON_SECRET>`. Keep the secret in the scheduler's protected configuration, not in frontend files.
6. Only after the functions and migration are confirmed deployed, fill `assets/js/config.js` with the project's URL and anon/publishable key, then set `messageAttachments.enabled = true`, `profilePictures.enabled = true`, `profilePictures.uploadUrl = <SUPABASE_URL>/functions/v1/upload-profile-picture`, and `profilePictures.removeUrl = <SUPABASE_URL>/functions/v1/remove-profile-picture`.
7. Test in a staging copy first. Do not push this package to Cloudflare Pages until the staging checklist passes.

## Implementation boundaries / review notes
- The message-attachment bucket is private. The dashboard now requests one-hour signed URLs for attachment paths after it fetches messages as the authenticated recipient.
- Message text is retained when the 30-day worker clears only the `attachments` JSON array.
- Profile avatars use their own public bucket and separate paths; the 30-day worker never queries that bucket for retention.
- The SQL migration does not enable notifications or invent push-notification behaviour.
- The cleanup worker must be scheduled; merely deploying it does not make deletion automatic.
- Common EXIF/XMP/IPTC/text metadata segments are stripped. Image format parsers and browser/device variants still need real-image tests before production use; this package should be treated as a review/staging candidate, not production-certified code.
- Byte budgets are applied to message picture uploads per hashed IP and recipient (5 MB / 10 minutes each), in addition to existing 5 messages / 10 minutes per IP and 30 / hour per recipient limits.
