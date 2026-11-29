# ME2U V2

Anonymous messages. Share your link; friends send you notes without an account; only you can read them.

ME2U is a small, dependency-light web app: a static HTML/CSS/vanilla-JavaScript front end (installable as a PWA) on top of
Supabase (Postgres with Row Level Security, Auth, Storage and Edge Functions). There is no framework and no build step.

> **Release status: prepared for review, not deployed.** Frontend logic is verified in headless Chromium against a *mocked*
> Supabase client. **No SQL migration, Edge Function, storage rule or push delivery has ever been executed against a real
> Supabase project.** Read [`docs/FINAL-AUDIT-REPORT.md`](docs/FINAL-AUDIT-REPORT.md), [`docs/FINAL-TESTING-REPORT.md`](docs/FINAL-TESTING-REPORT.md)
> and [`docs/FINAL-RELEASE-CHECKLIST.md`](docs/FINAL-RELEASE-CHECKLIST.md) before pointing this at production.

## What it does

| Area | Behaviour |
|---|---|
| Public profile (`/u/<slug>`) | Anyone can send an anonymous text message (max 500 characters) and, when enabled, up to 2 pictures (1 MB combined). Rate limited server-side. |
| Inbox / dashboard | The owner reads, searches, filters, marks read, reports and deletes messages. Message text never appears in notifications. |
| Accounts | Email + password sign-up with email confirmation, login, logout, password reset. |
| Profile | Display name, prompt, "accepting messages" switch, optional profile picture, shareable link, QR code and downloadable profile cards. |
| Referrals | Personal referral link (`/join/<CODE>`), server-side qualification rules, badges at 3 / 10 / 25 / 50 qualified referrals, cosmetic rewards, monthly and all-time leaderboard (opt-out), monthly competition. **No points, credits or money.** |
| Notifications | In-app history plus real Web Push (VAPID), per-kind preferences, test notification. |
| PWA | Installable, versioned service worker, offline page. Inbox and other private pages are never cached. |

Every optional backend feature (attachments, profile pictures, referrals, push) is **off by default** in `assets/js/config.js` and
the interface says so honestly until it is switched on.

## Technology stack

* **Front end:** HTML, CSS, vanilla JavaScript (no bundler). `@supabase/supabase-js` 2.45.4 from jsDelivr (pinned).
* **Back end:** Supabase — Postgres 15+ with RLS, Auth, Storage (2 buckets), Edge Functions (Deno, TypeScript, `npm:web-push@3.6.7`).
* **Hosting (intended):** Cloudflare Pages (`_headers` and `_redirects` use its format; Netlify-compatible).
* **Tests:** Node 22+ and Python 3 + Playwright/Chromium (all offline, Supabase mocked).

## Project structure

```
index.html dashboard.html u.html          pages (landing/auth, owner app, public profile)
privacy.html terms.html offline.html 404.html
sw.js manifest.webmanifest assets/icons/ PWA
_headers _redirects                       security headers + CSP, /u/* and /join/* rewrites
assets/css/style.css                      design system (light/dark)
assets/js/                                config, api, auth, dashboard, send, attach, avatar, notify, referrals, share, qr ...
sql/                                      migrations 1-3, 5, 6, 8, 9 (+ test and rollback scripts)
supabase/functions/                       6 Edge Functions + _shared/ helpers; supabase/config.toml
scripts/                                  generate-vapid.mjs, enable-features.sh, build-web.sh (copies only web files to dist/)
configure.sh                              fills in project URL / anon key / contact email
tests/                                    automated checks (see "Testing")
docs/                                     architecture, deployment, GitHub, release checklist, audit and test reports
```

## Quick start (local preview, no backend)

```sh
git clone <your-repo-url> me2u && cd me2u
sh configure.sh https://<project-ref>.supabase.co <anon-or-publishable-key> you@example.com   # fills every placeholder
python3 -m http.server 8080          # any static server works; /u/<slug> needs the rewrite in _redirects (see below)
```

Open `http://localhost:8080`. A plain static server does not apply `_redirects`, so `/u/<slug>` and `/join/<CODE>` return 404 locally;
use `http://localhost:8080/u.html` for layout work, or try `npx wrangler pages dev .` (Cloudflare's local emulator, which is intended to apply `_redirects` and `_headers`; not verified for this project).

> `configure.sh` edits `assets/js/config.js` in place. **Do not commit the result** to a public repository if you consider the project
> URL private; see [`docs/GITHUB-SETUP-GUIDE.md`](docs/GITHUB-SETUP-GUIDE.md) for the recommended workflow.

## Supabase setup and migrations

Short version (full detail in [`docs/DEPLOYMENT-GUIDE.md`](docs/DEPLOYMENT-GUIDE.md) and [`docs/DATABASE-MIGRATIONS.md`](docs/DATABASE-MIGRATIONS.md)):

1. Create a **staging** Supabase project (never test on production first). Back up anything that matters.
2. SQL editor, in order: `sql/1_tables.sql`, `2_rls.sql`, `3_trigger_rpc.sql`, `5_upgrade_backend.sql`, `6_push_referrals.sql`, `8_push_security_hardening.sql`, optionally `9_audit_hardening.sql`.
   (`4_`, `7_`, `8_tests_*` are test scripts, `*_down.sql` are rollbacks. There is no migration 4 or 7 to apply.)
3. Deploy the six Edge Functions, set the secrets from [`.env.example`](.env.example), schedule `push-dispatch` and `cleanup-attachments`.
4. Auth: set Site URL / redirect URLs, custom SMTP, **turn "Confirm email" ON**.
5. Run `sh configure.sh ...`, enable features one at a time with `scripts/enable-features.sh`, test each on real devices.

## Testing

```sh
sh tests/run-all.sh
```

Runs: static checks, SQL/contract text checks, Edge Function logic tests, image-sanitiser tests, TypeScript syntax check, CSP/headers test
and the mocked browser suite. Requires Node >= 22.6, Python 3 with `playwright`, `opencv-python`, `numpy` (and `npm i -D typescript` for the syntax check).
**These do not execute SQL or Edge Functions on Supabase.** The live checks in the release checklist are mandatory.

## Documentation

[Architecture](docs/PROJECT-ARCHITECTURE.md) · [Deployment](docs/DEPLOYMENT-GUIDE.md) · [Database migrations](docs/DATABASE-MIGRATIONS.md) ·
[GitHub setup](docs/GITHUB-SETUP-GUIDE.md) · [Release checklist](docs/FINAL-RELEASE-CHECKLIST.md) · [Audit report](docs/FINAL-AUDIT-REPORT.md) ·
[Testing report](docs/FINAL-TESTING-REPORT.md) · [External configuration](docs/EXTERNAL-CONFIGURATION.md) · [Changelog](CHANGELOG.md) ·
[Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md). Earlier stage reports: [`docs/history/`](docs/history/).

## License

No license file is included yet. Until the owner adds one, all rights are reserved. See the GitHub setup guide for choosing a license.
