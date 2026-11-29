# ME2U V2 — Deployment guide

**This document describes a future production deployment. Nothing in it has been done.** No part of the backend (SQL, Edge Functions,
storage rules, push delivery, schedulers) has ever been executed against a real Supabase project, so every step below is
"written but unproven". Do **staging first**, record real results, and only then repeat on production.

Commands marked *(untested)* have not been run by the authors of this guide.

---

## 0. Before you start

| Item | Notes |
|---|---|
| Two Supabase projects | **staging** (disposable) and **production**. Never experiment on production. |
| Backup of production | Dashboard > Database > Backups, plus a `pg_dump` you have proven you can restore. |
| Tools | Supabase CLI, Node >= 22.6, Git, a Cloudflare account (or Netlify). |
| Domain | Your own domain over **HTTPS** (see section 7). |
| Existing function `clever-action` | Exists on the current production project and is unrelated to this code. **Never overwrite or delete it.** |
| Approvals | `docs/FINAL-RELEASE-CHECKLIST.md` completed and signed off by the owner. |

## 1. Environment variables and secrets

Full list with placeholders: [`.env.example`](../.env.example).

| Name | Where | Required | Description |
|---|---|---|---|
| `SUPABASE_URL` | `configure.sh` argument | yes | `https://<project-ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | `configure.sh` argument | yes | anon JWT **or** `sb_publishable_...` key. Public by design. Never a service-role / `sb_secret_` key |
| `CONTACT_EMAIL` | `configure.sh` argument | yes | replaces the `CONTACT_EMAIL` placeholder in `privacy.html` / `terms.html` if present (currently they already contain an address — see audit finding S3-09) |
| `VAPID_PUBLIC_KEY` | `enable-features.sh push <key>` **and** Edge secret | for push | public half; may appear in the front end |
| `VAPID_PRIVATE_KEY` | Edge secret **only** | for push | secret. Never in git, config.js, logs or chat |
| `VAPID_SUBJECT` | Edge secret | for push | `mailto:` address or https URL of the operator |
| `ALLOWED_ORIGIN` | Edge secret | strongly recommended | exact origin, e.g. `https://me2u.example`, no trailing slash. Unset = CORS `*` with a logged warning |
| `IP_SALT` | Edge secret | **yes** | >= 32 random characters. `send-message` returns 503 without it |
| `CRON_SECRET` | Edge secret + scheduler | **yes** | long random string; `push-dispatch` and `cleanup-attachments` refuse every call without it |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`/`SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | injected into Edge Functions by Supabase | automatic | do not set manually |

Generate random values: `openssl rand -base64 48`. Generate VAPID keys: `node scripts/generate-vapid.mjs`.

```sh
supabase secrets set --project-ref <ref> \
  ALLOWED_ORIGIN=https://your-domain.example \
  IP_SALT="$(openssl rand -base64 48)" \
  CRON_SECRET="$(openssl rand -base64 48)" \
  VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com      # (untested)
```
Keep a copy of `CRON_SECRET` for the scheduler. Do not echo secrets into shell history on shared machines.

## 2. Supabase configuration

### 2.1 Database
Follow [`DATABASE-MIGRATIONS.md`](DATABASE-MIGRATIONS.md): order **1, 2, 3, 5, 6, 8, (9)**. Then run the test scripts on staging.

### 2.2 Authentication (Dashboard > Authentication)
* **Site URL:** your production origin. **Redirect URLs:** `https://your-domain.example/index.html` (password-reset links return there; `auth.js` sets `redirectTo` to `<origin>/index.html`) and the staging origin on the staging project.
* **Email > "Confirm email": ON.** The referral programme only qualifies accounts with `email_confirmed_at` set. With it off, referrals never qualify.
* **SMTP:** configure a custom SMTP provider. The built-in sender is heavily rate limited and unsuitable for production.
* **Password policy:** the app enforces >= 8 characters client-side; set the same minimum (or higher) in Supabase.
* Consider enabling CAPTCHA/bot protection for sign-up if referral farming becomes a problem (not implemented in this code; Turnstile was removed from the front end).
* Email templates: review confirm / reset wording.

### 2.3 Storage
Created by migration 5 (verify, do not create by hand):

| Bucket | Public | Size limit | MIME types | Access |
|---|---|---|---|---|
| `message-attachments` | **no** | 1 MiB | jpeg, png, webp | no client write; recipient may `select` own folder (`<recipient_id>/...`) → signed URLs; service role writes |
| `profile-avatars` | yes | 2 MiB | jpeg, png, webp | no client write; objects served by public URL |

After migration 8 there must be **no** `select` policy named `profile avatar public read`. Confirm on staging that an avatar URL still loads
and that listing the bucket as anon fails.

### 2.4 Edge Functions
Deploy **only these six** (and their `_shared/` imports) — never touch `clever-action`:

```sh
cd <project root>
for f in send-message upload-profile-picture remove-profile-picture cleanup-attachments push-subscription push-dispatch; do
  supabase functions deploy "$f" --project-ref <ref>        # (untested)
done
```
`supabase/config.toml` sets `verify_jwt = false` for all six on purpose: `send-message` is anonymous; the user endpoints verify the JWT in code with
`auth.getUser`; the two cron endpoints require `x-cron-secret`. The gateway JWT check cannot be used with `sb_publishable_` keys. If the CLI ignores
`config.toml`, pass `--no-verify-jwt`. **Test every function with your real key type** (section 8).

Runtime notes: functions import `https://esm.sh/@supabase/supabase-js@2.45.4` and `npm:web-push@3.6.7`. Neither has been compiled on Deno by the authors.

### 2.5 Schedulers (nothing schedules these yet)
| Function | Frequency | Purpose |
|---|---|---|
| `push-dispatch` | every 1–5 minutes | qualifies pending referrals, delivers referral/badge/system pushes, retries, cleans dead subscriptions |
| `cleanup-attachments` | daily | deletes message pictures older than 30 days, processes the storage-deletion queue, prunes rate-limit rows |

Both are `POST` with header `x-cron-secret: <CRON_SECRET>` and an empty JSON body. Options:

**A. External scheduler (simplest, no secret inside the database)** — e.g. GitHub Actions, cron-job.org, a VPS cron:
```sh
curl -fsS -X POST "https://<ref>.supabase.co/functions/v1/push-dispatch" \
  -H "x-cron-secret: $CRON_SECRET" -H "Content-Type: application/json" -d '{}'      # (untested)
```
**B. Supabase `pg_cron` + `pg_net`** *(untested)* — keep the secret in Vault, not in the job text:
```sql
-- select vault.create_secret('<CRON_SECRET>', 'me2u_cron_secret');   -- once
select cron.schedule('me2u-push-dispatch', '*/2 * * * *', $$
  select net.http_post(
    url := 'https://<ref>.supabase.co/functions/v1/push-dispatch',
    headers := jsonb_build_object('Content-Type','application/json',
               'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'me2u_cron_secret')),
    body := '{}'::jsonb) $$);
```
Verify: a call without the header returns 401; a second simultaneous call returns `{"skipped":"locked"}`.

### 2.6 Optional competition row
```sql
insert into public.competitions(title, description, prize_description, starts_at, ends_at)
values ('Monthly sprint', 'Most qualified referrals this month', '<your prize text>',
        date_trunc('month', now()), date_trunc('month', now()) + interval '1 month');
```
Prize text is data; nothing is hard-coded. Month boundaries follow the database time zone (UTC on Supabase by default).

## 3. Front end

1. `sh configure.sh https://<ref>.supabase.co <anon-key> you@example.com` — replaces **every** placeholder in `assets/js/config.js` and fails if one remains.
2. Enable features **one at a time**, after the matching backend part is live and tested:
   `sh scripts/enable-features.sh attachments` · `avatars` · `referrals` · `push <PUBLIC_VAPID_KEY>`.
3. Bump `VERSION` in `sw.js` for every release that changes cached files (`me2u-v3.1.1` today).
4. **SRI (recommended):** the supabase-js `<script>` tags in `index.html`, `dashboard.html`, `u.html` have no `integrity` attribute. With network access:
   `curl -s https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js | openssl dgst -sha384 -binary | openssl base64 -A`
   then add `integrity="sha384-<hash>" crossorigin="anonymous"` to the three tags, or vendor the file under `/assets/js/` and remove `https://cdn.jsdelivr.net` from `script-src` in `_headers`. Re-run `tests/`.

## 4. Hosting (Cloudflare Pages, intended)

* Git-connect the repository. Set these **environment variables** in the Pages project (they are not secrets, but keeping them out of git keeps `config.js` generic): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `CONTACT_EMAIL`.
* **Build command:** `sh configure.sh "$SUPABASE_URL" "$SUPABASE_ANON_KEY" "$CONTACT_EMAIL" && sh scripts/build-web.sh` — fills the placeholders, then copies **only the web files** into `dist/` (so `sql/`, `supabase/`, `tests/`, `scripts/`, `docs/` and `*.md` are never published; audit finding S3-08). **Output directory:** `dist`. *(`build-web.sh` was run locally and checks that every referenced file exists; the Pages build itself has not been run.)*
* Direct upload instead: run the same two commands locally, then upload the contents of `dist/`.
* `_redirects` provides `/u/* → /u.html (200)` and `/join/* → /index.html (200)`. `_headers` provides the CSP and security headers. Both are copied into `dist/`. Confirm they are applied (section 8).
* `robots.txt` disallows `/dashboard.html`; public profile pages carry `noindex`.

## 5. Domain and HTTPS

* HTTPS is **mandatory**: service workers, installation, Web Push and the Share API do not work (or are refused) on plain HTTP except `localhost`.
* `_headers` sets HSTS (`max-age=31536000`, no `includeSubDomains`/`preload`). Decide deliberately before adding those.
* Set the same origin in Supabase Auth URLs and in the `ALLOWED_ORIGIN` secret. Changing the domain later changes the PWA identity (`id: "/"`, `scope: "/"`) and invalidates existing push subscriptions' origin.

## 6. PWA configuration

* `manifest.webmanifest`: `start_url /dashboard.html?source=pwa`, `scope /`, standalone, 192/512 and maskable-512 icons, three shortcuts. Served `no-cache` via `_headers`.
* `sw.js`: versioned cache; precaches only static public files; never caches HTML pages, Supabase calls, non-GET requests or requests with `Authorization`; offline navigations show `/offline.html`; handles `push` and `notificationclick`.
* Push needs: HTTPS, permission granted by the user, a registered subscription (`push-subscription`), VAPID secrets, the public key in `config.js`, and a scheduler for referral/badge notifications. **iPhone/iPad:** only works after "Add to Home Screen" (iOS 16.4+).
* Android Chrome install prompt requires the manifest, a registered service worker and HTTPS.

## 7. Recommended rollout order

1. Staging: migrations + tests → functions + secrets → section 8 checks → one feature at a time (attachments → avatars → referrals → push), each with the live checks in `FINAL-RELEASE-CHECKLIST.md`.
2. Production: backup → migrations (missing files only) → functions (six only) → secrets → schedulers → front-end deploy with all features **off** → verify → enable features one by one, watching logs.
3. Keep the previous front-end deployment available for instant rollback.

## 8. Post-deployment verification

Gateway / function behaviour (replace `<ref>`, `<ANON>`):
```sh
# push-dispatch / cleanup-attachments must reject missing or wrong secrets
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://<ref>.supabase.co/functions/v1/push-dispatch            # expect 401
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://<ref>.supabase.co/functions/v1/push-dispatch \
     -H "x-cron-secret: wrong"                                                                                   # expect 401
# user endpoints must reject anon key as a user token
curl -s -X POST https://<ref>.supabase.co/functions/v1/push-subscription -H "Authorization: Bearer <ANON>" \
     -H "apikey: <ANON>" -H "Content-Type: application/json" -d '{"action":"test"}'                              # expect 401
# CORS: only your origin
curl -si -X OPTIONS https://<ref>.supabase.co/functions/v1/send-message -H "Origin: https://evil.example" | grep -i access-control-allow-origin   # expect your origin, never *
```
Browser: `curl -I https://your-domain.example/` shows the CSP, `X-Frame-Options`, `nosniff`, HSTS; DevTools console has no CSP violations on `/`, `/dashboard.html`, `/u/<slug>`; `/u/<slug>` and `/join/<CODE>` resolve (not 404).
Then run every live test in `docs/FINAL-RELEASE-CHECKLIST.md` section C and record the outcome in `docs/FINAL-TESTING-REPORT.md`.

## 9. Rotating secrets
* `CRON_SECRET`: set a new value, update the scheduler, redeploy not needed (read at request time).
* `IP_SALT`: rotating resets rate-limit history (hashes change) — acceptable.
* VAPID keys: rotating invalidates **all** push subscriptions; users must re-subscribe (the app re-registers when it next opens). Update the public key in `config.js` and bump `sw.js` `VERSION`.
* Service-role key leak: rotate in Dashboard > Project Settings > API, then redeploy/restart functions; treat as an incident.

## 10. Rollback
* Front end: redeploy the previous build.
* Feature: set `enabled: false` in `config.js`, redeploy.
* Database: `sql/8_down.sql`, `sql/9_down.sql` (staging/emergency; read their headers first — they drop job locks, retry state and counters). Restoring a backup is the real rollback for anything else.
* Functions: redeploy the previous source; unschedule cron jobs to stop background work.
