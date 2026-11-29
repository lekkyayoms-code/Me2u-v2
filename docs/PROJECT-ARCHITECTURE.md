# ME2U V2 — Project architecture

Derived from reading the actual source (Stage 3 audit). Where behaviour has **not** been observed on a live Supabase project, it says so.

## 1. Overview

```mermaid
flowchart LR
  V[Anonymous visitor] -->|/u/slug| U[u.html + send.js]
  O[Account owner] --> D[dashboard.html + dashboard.js]
  U -->|rpc get_public_profile - anon| DB[(Postgres + RLS)]
  U -->|POST multipart or JSON| SM[Edge: send-message]
  D -->|supabase-js, user JWT| DB
  D -->|signed URL| ST[(Storage)]
  D -->|POST + user JWT| PS[Edge: push-subscription]
  D -->|POST + user JWT| UP[Edge: upload/remove-profile-picture]
  SM -->|service role| DB
  SM --> ST
  SM -->|web-push| PUSH[Browser push services]
  CRON[Scheduler] -->|x-cron-secret| PD[Edge: push-dispatch]
  CRON -->|x-cron-secret| CA[Edge: cleanup-attachments]
  PD --> DB
  PD --> PUSH
  CA --> DB
  CA --> ST
  SW[Service worker] -.push event.-> O
```

* **No application server.** The browser talks to Supabase directly (as `anon` or `authenticated`) and to six Edge Functions.
* **Privilege split.** Browsers can only do what RLS and column grants allow. Anything privileged (inserting messages, subscriptions, referrals, notifications; rate limits; storage writes) is done by Edge Functions with the service-role key, or by `SECURITY DEFINER` functions only the service role may execute.

## 2. Frontend

Static files, no build step (an optional copy step, `scripts/build-web.sh`, assembles `dist/`).

| File | Role |
|---|---|
| `index.html` + `auth.js` | landing, sign-up / login / forgot / reset; captures `/join/<CODE>` (or `?ref=`) into `localStorage` and sends it as `referral_code` in sign-up metadata |
| `dashboard.html` + `dashboard.js`, `notify.js`, `referrals.js` | owner app, hash routes: `#home #inbox #share #rewards #notifications #profile #account #settings` |
| `u.html` + `send.js`, `attach.js`, `qr.js`, `share.js` | public profile and anonymous send form |
| `config.js` | **only** place for the project URL, anon key, Edge Function URLs and feature switches (`BACKEND.*.enabled`, all `false`) |
| `api.js` | the only code that calls Edge Functions; returns success only on a real 2xx; fails fast with `code:"disabled"` while a feature is off |
| `supabaseClient.js`, `app.js`, `ui.js`, `theme.js`, `pwa.js` | client creation, event bus, DOM helpers (`UI.el` — no `innerHTML` with data), theme, install/update UI |
| `avatar.js`, `imagecard.js`, `profilecard.js` | picture crop, message/profile card rendering (canvas) |
| `sw.js` | service worker (see 8) |
| `_headers`, `_redirects` | CSP + security headers; `/u/* → /u.html`, `/join/* → /index.html` |

Security-relevant rules: no inline script/style (CSP), no secrets in the front end, user text only via `textContent`/DOM nodes, `localStorage` holds only UI preferences and the pending referral code.

## 3. Database (19 tables, 26 functions, RLS on all tables)

| Group | Tables | Client access |
|---|---|---|
| Core | `profiles`, `messages`, `reports` | `profiles`: select own row; update only `display_name, prompt, accepting, show_on_leaderboard`. `messages`: select/delete own, update only `is_read`; **no client insert**. `reports`: insert only for own messages |
| Rate limiting / queues | `rate_limits`, `message_upload_limits`, `profile_picture_rate_limits`, `push_test_rate_limits`, `storage_deletion_queue`, `job_locks`, `app_settings` | none (service role only) |
| Referrals | `referrals` (no client access), `referral_tiers` and `reward_catalog` (select; catalogue only active rows), `competitions` (select active rows), `user_badges` (select own), `profile_appearance` (select own; write only via `set_my_appearance`) | plus the RPCs below |
| Push / notifications | `push_subscriptions` (select own `id,user_id,created_at,last_success_at`; delete own; **no access to `endpoint`, `p256dh`, `auth`**), `notification_preferences` (own, limited columns), `notifications` (own select/delete; update only `is_read`) | |

Client-callable RPCs: `get_public_profile` (anon + authenticated), `get_my_referral_summary`, `get_my_referrals`, `get_leaderboard`, `set_my_appearance` (authenticated). Everything else is `service_role` only; trigger functions have no execute grant at all. Migration 8 ends with an in-transaction self-check of these grants (never yet run).

Triggers: `on_auth_user_created → handle_new_user` (profile + 8-hex slug + display name + optional referral row, errors in referral logic swallowed so sign-up never fails); `profiles_set_referral_code`; `messages_queue_attachment_deletion` and `profiles_queue_avatar_deletion` (record storage paths in `storage_deletion_queue` on delete).

## 4. Authentication
Supabase Auth, email + password, **email confirmation required** (must be enabled in the dashboard — it is a dashboard setting, not part of the SQL). Sessions live in supabase-js storage. Edge Functions never trust a user id from the request: they call `auth.getUser(jwt)` and use the returned id. Password reset returns to `<origin>/index.html`.

## 5. Storage
* `message-attachments` (private): path `<recipient_id>/<message_id>/<uuid>.<ext>`; the recipient can read their own folder (policy on `storage.objects`) and the dashboard requests 1-hour signed URLs; only `send-message` writes. 30-day retention via `cleanup-attachments`.
* `profile-avatars` (public bucket): path `<user_id>/<uuid>.<ext>`; only the avatar functions write. Old objects are removed after the new one is committed; failures go to the deletion queue.

## 6. Edge Functions (Deno, `verify_jwt = false` by design)

| Function | Caller | Auth | What it does |
|---|---|---|---|
| `send-message` | anonymous | none (rate limits) | validates slug/body (1–500), up to 2 images (≤1 MB total), blocklist, duplicate check, `consume_message_limits` (5 msgs/10 min per salted-IP hash, 30/h per recipient, 5 MB/10 min), inserts message, uploads sanitised images, rolls back on failure, then inserts a "new message" notification and pushes (no message text) |
| `upload-profile-picture` / `remove-profile-picture` | owner | JWT via `auth.getUser` | image check + metadata strip, 10 changes/hour, swap-then-delete |
| `push-subscription` | owner | JWT | `subscribe` (atomic RPC: ownership check, per-user device cap 5), `unsubscribe`, `test` (3/min, 10/h) |
| `push-dispatch` | scheduler | `x-cron-secret` | lock → qualify referrals → claim batches (`FOR UPDATE SKIP LOCKED` + lease) → deliver → report outcome (retry with backoff, max 5) → cleanup → prune; releases the lock in `finally` |
| `cleanup-attachments` | scheduler | `x-cron-secret` | expire old pictures, process deletion queue, prune rate-limit rows (max 500 rows per run) |

Shared modules: `cors.ts` (single allowed origin), `auth.ts` (constant-time compare), `endpoint.ts` (push-service allow-list; blocks SSRF), `image.ts` (type/size/pixel checks + metadata/trailing-data strip; **not a re-encode**), `push.ts` (web-push + preferences + dead-subscription removal), `dispatch.ts` (unit-tested orchestration).

## 7. Major workflows

**Sign-up and referral attribution.** Browser stores `/join/CODE` → `signUp({ data:{display_name, referral_code} })` → `handle_new_user` creates profile and a `pending` referral (self-referral and duplicate attribution blocked by constraints) → user confirms email.

**Referral qualification.** A referral qualifies when the invited account has a confirmed email, is ≥ 24 h old (`app_settings`), and the referrer has < 20 qualified referrals today (UTC). `qualify_referrals_for` runs when the referrer opens Rewards (`get_my_referral_summary`) or `set_my_appearance`, and for everyone on each `push-dispatch` run. On qualification: a notification is inserted and tier badges (3/10/25/50) awarded. Rewards are cosmetic; `set_my_appearance` and `get_public_profile` re-validate unlocks server-side. There are no points, credits or money.

**Anonymous message.** `u.html` → `get_public_profile(slug)` → form → `send-message` (above). The sender is never stored; only a salted IP hash with a timestamp exists in `rate_limits` (pruned).

**Reading messages.** Dashboard selects own rows (RLS), marks read, signs attachment URLs, reports (copy of body stored in `reports`), deletes (trigger queues file removal).

**Web Push.** Dashboard asks permission, subscribes with the public VAPID key, posts the subscription to `push-subscription`. New-message pushes are sent inline by `send-message`; referral/badge/system pushes are delivered by `push-dispatch`. The service worker shows the notification and opens the right dashboard view; the payload never contains message text.

**Retention and cleanup.** Message pictures 30 days; notification history 90 days; stale rate-limit rows pruned; unreachable push subscriptions removed after repeated failure or 410/404.

## 8. PWA
`manifest.webmanifest` (standalone, icons, shortcuts) + `sw.js` v`me2u-v3.1.1`: precaches static public files, network-first for CSS/JS, cache-first for icons, **never** caches HTML pages, cross-origin or authenticated requests; offline navigations → `/offline.html`; push + notification-click handlers (same-origin targets only).

## 9. Known gaps in this architecture description
Behaviour of RLS, grants, triggers, storage policies, Edge Functions on Deno and real push delivery is **inferred from source and mocked tests**, not observed on Supabase. See `FINAL-TESTING-REPORT.md`.
