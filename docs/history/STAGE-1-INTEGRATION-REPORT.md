# ME2U V2 — Stage 1 Integration Report

Local work only. Nothing was deployed, pushed, or applied to any database. Supabase project ref (reference only): `<PROJECT-REF>`.

## 1. Audit findings (Phase 1)
- **Backend is byte-identical in both packages**: `sql/` (7 files), `supabase/` (6 Edge Functions, `_shared`, `config.toml`), `assets/js/config.js`, `api.js`, `attach.js`, `avatar.js`, `notify.js`, `referrals.js`, `send.js`, `profilecard.js`, `imagecard.js`, `qr.js`, `theme.js`, `app.js`, `supabaseClient.js`, `manifest.webmanifest`, `_headers`, `_redirects`.
- **Only frontend files differ (19 files)**: `404/index/dashboard/offline/privacy/terms/u.html`, `assets/css/style.css`, `assets/js/{auth,dashboard,pwa,share,ui}.js`, `sw.js`, tests, and docs.
- The "existing" project (v3.0.1) carried a light visual layer (`assets/css/professional-ui.css`) over the old markup. The "professional" package (v3.1.0) is a full component-level rebuild on the same architecture (glass top bar, bottom nav + quick-actions FAB, desktop sidebar, rebuilt Home, Profile, Account and security, Settings hub, QR sheet, install / offline / update sheets, restyled public/legal/offline/404 pages).
- Conclusion: the professional UI can be integrated with **zero backend changes**, because it only touches presentation, view wiring (`dashboard.js`) and two small hooks in `auth.js`.

## 2. Integration (Phase 2)
Method: copy of the existing project, then the 19 differing frontend files taken from the professional package. Backend files were not touched.
- Originals of every replaced file are in `backups/original-ui-integrated-v3.0.1/` (including the superseded `professional-ui.css`).
- `assets/css/professional-ui.css` is no longer referenced (not linked by any page, removed from the SW precache) and was archived to the backup folder rather than deleted outright.
- All pages and components listed in the assignment are present: landing, auth, dashboard, bottom nav, sidebar, quick actions, inbox, message detail, rewards, notifications, profile, account/security, settings, QR, sharing, public profile, privacy, terms, offline, PWA.

## 3. Fixes made on top of the professional package
1. **CSP mismatch (genuine).** `_headers` sets `style-src 'self' https://fonts.googleapis.com` (no `unsafe-inline`). The professional pages used 30 inline `style="..."` attributes and two JS `setAttribute("style", …)` writes (PWA sheets, referral progress bar). In production those would be silently dropped (e.g. progress bars at zero width, layout spacing lost). The mocked browser test cannot see this because it does not enforce CSP.
   - 30 inline styles in 5 HTML files replaced by 18 utility classes (`.u-*`) appended to `style.css`.
   - `UI.el()` now applies `style` through the CSSOM (`e.style.cssText`), which CSP permits.
   - The CSP in `_headers` was **not** loosened.
   - A guard for this was added to `tests/static-check.mjs`.
2. `sw.js` cache version `me2u-v3.1.0` -> `me2u-v3.1.1` (assets changed); test assertion updated accordingly.

## 4. Files
**Modified (vs. existing v3.0.1):** the 19 frontend files above, plus `assets/js/ui.js` and `assets/css/style.css` and `sw.js` again for the Stage 1 fixes, `tests/static-check.mjs`, `tests/browser-test.py`, `tests/last-*-run.txt`.
**Added:** `backups/`, `STAGE-1-INTEGRATION-REPORT.md`, `FRONTEND-BACKEND-COMPATIBILITY-REPORT.md`, `STAGE-2-HANDOVER.md`.
**Removed from live tree:** `assets/css/professional-ui.css` (archived in backups).
**Untouched:** everything under `sql/` and `supabase/`, `config.js`, `_headers`, `_redirects`, `manifest.webmanifest`, `configure.sh`, `scripts/`.

## 5. Tests actually run (static / mocked only)
| Check | Result |
|---|---|
| `node tests/static-check.mjs`: JS syntax (19 files), HTML local refs, duplicate IDs, JS->HTML ID refs, manifest + SW precache, SW safety rules, secret scan, migration-6 RLS structure, badge tiers, new CSP inline-style guard | all pass |
| `node --check` on every JS file and `sw.js` | pass |
| `python3 tests/browser-test.py` (headless Chromium, **mocked** Supabase client) | 92/92 pass |
| Direct SQL/Edge-Function vs. frontend contract comparison (tables, columns, RPC names/params, grants, function request shapes, bucket names) | done by reading code; see compatibility report |

## 6. NOT verified
Any live Supabase behaviour (auth, RLS at runtime, RPC results, Edge Function responses, storage uploads/signing, push delivery); CSP behaviour in a real browser against the real `_headers`; real Android/iOS install and share hand-off; screen-reader and contrast audit; pixel match to the prototype.

## 7. Known limitations
- All `CONFIG.BACKEND` switches are `enabled:false` (attachments, profile pictures, push, referrals). They were deliberately **not** activated (Stage 2). With switches off, the UI shows "not switched on" states instead of faking success.
- Prototype-only items with no backend support were not built: privacy toggles (images/picture/index/leaderboard visibility), change email, change password with current password, username change, "With images" filter, in-app account deletion.
