# Changelog

## 3.3.0: Stage 3 (audit, cleanup, release preparation), prepared, NOT deployed
No deployment, no database, no Supabase setting and no GitHub push was involved. See `docs/FINAL-AUDIT-REPORT.md` and `docs/FINAL-TESTING-REPORT.md`.
### Fixed
- `supabase/functions/_shared/image.ts`: a JPEG with extra bytes after the end-of-image marker was stored unchanged (confirmed by test against the Stage 2 code); the sanitiser now cuts the file at the first EOI. WebP parsing now honours the RIFF length. Progressive JPEGs verified unaffected.
- `assets/js/config.js` now ships with `YOUR_SUPABASE_URL` / `YOUR_SUPABASE_ANON_KEY` placeholders (it contained a real project URL and key, and `configure.sh` could not replace them). `configure.sh` replaces every occurrence and refuses to finish if a placeholder remains.
### Added
- `sql/9_audit_hardening.sql` (+ `9_down.sql`): optional, small, **not executed anywhere**: limits `reports.body_copy` to 500 characters.
- Tests: `image-sanitiser.test.mjs` (20), `csp-test.py` (36, real `_headers`), `ts-syntax-check.cjs` (12 files), release-hygiene checks in `static-check.mjs`.
- `README.md` rewritten; `CONTRIBUTING.md`, `SECURITY.md`, `.gitignore`, `.env.example`; `docs/` with architecture, deployment, migrations, GitHub, release checklist, audit and testing reports.
### Changed / removed
- Removed `backups/original-ui-integrated-v3.0.1/` (superseded duplicate of the UI; the original Stage 2 ZIP still contains it) and stale `tests/last-*-run.txt`.
- Stage 1/2 reports moved to `docs/history/`; owner's personal email removed from scripts and docs (it remains in `privacy.html` / `terms.html` as the published contact: owner to confirm).
- Frontend logic, `sw.js`, SQL 1-8 and all other Edge Functions: unchanged. All `CONFIG.BACKEND.*.enabled` remain `false`.

## 3.2.0: Stage 2 (Phases 4 and 5), prepared, NOT deployed
Migration 8 (`sql/8_push_security_hardening.sql`, rollback `sql/8_down.sql`, tests `sql/8_tests_phase4.sql`): atomic push registration with ownership check and device cap, atomic test-notification rate limit, dispatch lock (acquire/renew/release), claim leases + retry with backoff for notification delivery, dead-subscription cleanup, extra constraints/indexes, UTC-explicit and serialised referral qualification, avatar bucket listing policy removed. Edge Functions: `push-subscription` and `push-dispatch` rewritten around the new RPCs; shared `cors.ts`, `auth.ts` (constant-time secret compare), `endpoint.ts`, `dispatch.ts`; `supabase-js` pinned to 2.45.4 everywhere; push delivery timeout. Frontend: unchanged. All feature switches remain OFF. See STAGE-2-COMPLETION-REPORT.md.

## 3.1.1: Stage 1 integration
Professional UI (3.1.0) integrated into the existing project; inline styles replaced by CSP-safe classes; `UI.el` applies styles via CSSOM; cache `me2u-v3.1.1`. See STAGE-1-INTEGRATION-REPORT.md.

## 3.1.0: Professional UI integration
New glass chrome, bottom nav with quick actions, desktop sidebar, rebuilt Home, Profile and Account views, install / offline / update UI, restyled pages. No backend changes. See PROFESSIONAL-UI-INTEGRATION-REPORT.md.

## 3.0.0 (V2 integration), 2026-11-28
### Redesigned
- V2 look applied to the real app: subtle glass on bars/hero/sheets only, Home dashboard, 5-tab bottom nav, notification bell, message detail view, calmer empty/error/loading states, wider layout on tablets, light/dark/auto themes, safe-area handling kept.
- Landing copy refreshed; referral banner for `/join/CODE`.
### Added
- **Profile cards** (`profilecard.js`): 12 designs, 4 sizes, real scannable QR, PNG/JPEG download, system share sheet with download fallback.
- **Web Push**: migration tables, `push-subscription` and `push-dispatch` functions, shared sender with dead-subscription cleanup, service-worker `push`/`notificationclick`, preferences, test button, notification history. `send-message` now triggers a push (never containing message text).
- **Referral programme**: unique codes/links, server-side attribution and qualification, history, leaderboard (month / all time, opt-out), badges 3/10/25/50, unlockable theme/border/decoration/effect/card designs, monthly competition with server-configured prize text. No points or credits.
- WhatsApp Business button (Android intent) next to WhatsApp; `Share.file()` helper.
- Public page shows badge and unlocked look (validated server-side on every read).
- `sw.js` v3: versioned cache, network-first code files, push handlers.
- Test tooling and `scripts/` (VAPID generator, feature switch).
### Changed
- `handle_new_user` and `get_public_profile` replaced by supersets (see migration 6 header). `send-message` gained a notify step only.
- Privacy Policy and Terms: new sections 3A-3C and 6A-6B plus two sentences; original text otherwise preserved; contact email unchanged.
- Old reports moved to `docs/previous/`.
### Fixed
- Profile card layout overflow on square/portrait found during testing.
### Preserved unchanged
Auth flow, inbox operations, anonymous send, attachments (limits, signed URLs, 30-day cleanup), avatar upload/crop/remove, Card Studio, QR encoder, theme preference, install prompt, RLS and storage policies.
