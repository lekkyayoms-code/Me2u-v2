# ME2U frontend v2: implementation report

Same stack as before (HTML5, CSS3, vanilla JS, existing Supabase client, no build step). Turnstile was **not** restored; it was removed from the frontend.

## Status legend
- **LIVE**: works today with the existing Supabase backend.
- **LIVE (local)**: works entirely in the browser.
- **WAITS FOR BACKEND**: UI is built and tested; it refuses honestly until the server side exists (see `BACKEND-INTEGRATION-REQUIREMENTS.md`).

## Preserved (unchanged behaviour)
Sign up / log in / session redirect, password reset via email link, Supabase `profiles` / `messages` / `reports` queries, RLS-compatible updates, `get_public_profile` RPC with an anonymous session-less client, slug routing (`/u/<slug>`, `_redirects`), inbox filter / sort / paging / mark read / mark all / delete / report, profile settings (name, prompt, accepting), QR code (own encoder), share links, 404 behaviour (only on a *successful* empty lookup).

## What changed

| Area | Result | Status |
|---|---|---|
| Design system | New tokens, light + dark + auto theme (switch in Settings and landing, no flash), app-style bottom nav with icons, cards, sheets, skeleton/empty/error states, safe-area + reduced-motion support | LIVE (local) |
| Landing / auth | Redesigned; separate "Reset password" view; install button; password show/hide kept | LIVE |
| Dashboard | Greeting, stats, avatar, link card, install suggestion (dismissible), better message cards with NEW tag/unread accent | LIVE |
| Search | Debounced server-side search (`ilike`) across all messages with highlight; combines with filters/sort | LIVE |
| Bulk actions | Select mode, select all loaded, mark read, delete with confirmation (`in("id", [...])`) | LIVE |
| Confirmations / toasts | Clearer delete text, counts, partial-failure message | LIVE |
| Public page | Avatar, prompt bubble, picture picker, validation, progress bar, honest errors | LIVE (text) / WAITS FOR BACKEND (pictures) |
| Picture attachments | Max 2, 1 MB combined, JPEG/PNG/WEBP verified by file signature, no video, previews, per-file + combined size meter, remove, blocks over-limit picks, optional "Shrink to fit" (re-encode; strips metadata) | UI LIVE, sending WAITS FOR BACKEND |
| Profile pictures | Gallery pick, drag/zoom/rotate crop in a circle, preview, change, remove, default initial avatars, shown on dashboard, settings, share view and public page | UI LIVE, save/remove/public display WAIT FOR BACKEND |
| Card Studio | Replaces "Save as image" (see below) | LIVE (local) |
| Sharing | Native share sheet first, WhatsApp, Telegram, Messenger (mobile only), Facebook, X, copy link, QR save, share generated image via Web Share Level 2 | LIVE |
| PWA | Manifest, 192/512/maskable icons, apple-touch icon, theme colours, standalone, service worker, install button + manual instructions, offline page, shortcuts, app-icon unread badge where supported | LIVE |
| Notifications | Honest placeholder row; no push claimed | WAITS FOR BACKEND |
| Expired pictures | Calm placeholders ("Picture deleted after 30 days" / "Picture unavailable") | LIVE (verified with simulated failing URLs) |

## Card Studio (`assets/js/imagecard.js`)
Opened from **Card** on any message. Layout: large live preview, five tabs (Templates, Layout, Style, Text, Details), sticky export bar. Everything re-renders instantly; last design is remembered (`localStorage`, key `me2u_card_design_v2`; message text is never stored).
- **Shapes**: rounded (custom radius), square, oval, polaroid, floating (stacked ghost cards). **Proportions**: auto, 1:1, 4:5, 3:4, 4:3, 16:9. **Canvas**: Story 9:16, Portrait 4:5, Square, Landscape 16:9.
- **13 styles**, each with its own background and card painting: Gradient, Glass, Frosted (blur + grain), Neumorphism (dual shadows), Void, Aurora, Neon (grid + glowing outline), Minimal, Metallic (brushed steel), Holographic (conic sheen), Paper (grain + tape), Soft shadow (layered), Glow border.
- **Typography**: 8 font families, size, bold, italic, alignment, colour, letter spacing, line spacing.
- **Details**: border style (solid/dashed/dotted/double) + thickness + colour, shadow, glow intensity, 6 background patterns, 6 decorations, padding, custom colours, optional ME2U branding/link, optional date and time.
- **15 templates** with live thumbnails.
- **Export**: PNG or JPEG, Standard (1×) or High (1.5×); direct download via a blob link (no new tab); native share with the image file when the browser supports file sharing, otherwise a clear message pointing to Download.
- Fonts: Google Fonts (already used by v1) are loaded on the dashboard; export waits for the chosen font. Offline/blocked fonts fall back to system fonts.
- Not included: message pictures are not drawn onto cards.

## Service worker (`sw.js`)
Caches only same-origin static files (CSS, JS, icons, manifest) with stale-while-revalidate. It ignores every non-GET request, every cross-origin request (Supabase, CDN, fonts) and anything with an `Authorization` header, and **never caches HTML**, so inbox content and auth traffic are untouched. Navigations go to the network; offline shows `/offline.html`. Cache name is versioned (`me2u-v2-static`); bump `VERSION` when shipping changes.

## Files
New: `manifest.webmanifest`, `sw.js`, `offline.html`, `assets/icons/*`, `assets/js/{api,attach,avatar,pwa,theme}.js`, three docs. Rewritten: all HTML, `style.css`, `ui.js`, `imagecard.js`, `dashboard.js`, `send.js`; edited: `auth.js`, `share.js`, `config.js`, `_headers`, `configure.sh`, `privacy.html`. Unchanged: `qr.js`. Backend additions are now included under `sql/5_upgrade_backend.sql` and `supabase/functions/`; see `docs/BACKEND-AUDIT-AND-FIXES.md`.

## Known limits / decisions
1. **Message links** are not offered (no message page exists; see backend doc §4). Copy text + image sharing are provided.
2. **Sharing an image to a specific app** (e.g. WhatsApp Business) is only possible through the system share sheet; browsers can't push files into a named app. WhatsApp Business is never assumed.
3. Messenger deep link works only with the app installed; it is shown on mobile only.
4. `ctx.filter` blur (glass/frosted/aurora) needs a modern Chrome (Android Chrome supports it); older Safari falls back to a more opaque tint.
5. Installing: Android Chrome shows the native prompt; iOS/Firefox get step-by-step instructions.
6. Bulk "select all" selects the loaded page(s), not every message on the server.
7. Strict CSP: no inline `style=""` attributes or inline scripts exist; keep it that way.
8. `get_public_profile` and `profiles` need the avatar field added by the backend before pictures appear publicly.

## Testing performed
Headless Chromium (Playwright) with a stubbed Supabase client, 390×844 phone viewport: landing/auth flows, forgot-password view, service-worker registration and manifest, inbox render/search/filter/bulk read/bulk delete/mark read, expired-picture placeholders, Card Studio (all tabs, PNG + JPEG download events, share fallback, no new tab, **all 13 styles × 5 shapes × 4 canvas sizes render without error**), contact sheet of all 15 templates reviewed visually, public page attachment rules (limit, combined size, oversize rejection, shrink-to-fit, spoofed `.png` rejected by signature, video rejected, remove), honest blocked send while backend off, JSON text send with no token, multipart send when enabled, server error not shown as success, unknown slug → 404, cropper UI, honest refusals for avatar save/notifications, theme switch, no horizontal overflow on Inbox/Share/Settings/Landing. Not tested here: real Supabase, real Android device, real push, real WhatsApp/Telegram hand-off. See `TESTING-CHECKLIST.md` for the device pass.
