# ME2U redesign: implementation report

## 1. Summary
The existing ME2U project was kept as the foundation and redesigned in place to match the Hush prototype (same colour tokens, Bricolage Grotesque type, paper-slip cards, pill tabs, bottom nav, bottom-sheet modals, image-card generator, dark mode). The backend (SQL, RLS, RPC, Edge Function) is **unchanged**. Social sharing, QR codes and several dashboard improvements were added, and the public-profile 404 bug was fixed at the code level.

## 2. The public profile bug
**What the old code did** (`send.js`): `var r = await sb.rpc(...); var p = r.data && r.data[0]; if (!p) location.replace("/404.html")`. It never read `r.error` and had no `try/catch`, so *any* failure (network error, HTTP 401/403 from a bad key or token, RPC error, odd response shape) looked identical to "profile does not exist". I reproduced this against the original code with a mock backend: with a healthy backend it rendered, and with HTTP 500, a dropped connection, HTTP 401, or a malformed body it always redirected to `/404.html`.

**What I could not determine:** which specific failure happens on *your* live deployment. I have no access to your site or Supabase project, and your SQL and REST calls succeeding does not rule out a browser-only failure (for example a stale session token sent as `Authorization`, a non-JWT `sb_publishable_` key sent as a Bearer token, or a CSP block). The fix therefore removes the whole class of problem and makes the real cause visible:

- Only a **successful** RPC returning **zero rows** goes to `/404.html`.
- Failures are classified (network / config or auth / RPC error / unexpected format) and show a clear message with **Try again**; one automatic retry for transient network errors. Details are logged to the browser console as `[ME2U] profile lookup failed: <kind> <detail>`.
- The public page now uses a **session-less Supabase client** (`persistSession:false`), so a stale or invalid stored login can't break it.
- Slug parsing is stricter (case-insensitive, trailing slash, malformed slugs).
- The Edge Function call only sends `Authorization: Bearer` when the key is a JWT (`eyJ...`).

**If it still fails after deploying:** open the profile, open the browser console, and look for the `[ME2U] profile lookup failed` line. It will say which case it is. If it says `config HTTP 401`, check that `config.js` uses the **anon (legacy JWT) key** or that your Edge Function allows publishable keys.

## 3. Files
**Modified/rewritten:** `index.html`, `dashboard.html`, `u.html`, `404.html`, `privacy.html`, `terms.html`, `favicon.svg`, `_headers`, `assets/css/style.css`, `assets/js/ui.js`, `auth.js`, `dashboard.js`, `send.js`.
**New:** `assets/js/qr.js`, `share.js`, `imagecard.js`, `README.md`, this report.
**Unchanged:** `sql/*`, `supabase/functions/send-message/index.ts`, `_redirects`, `robots.txt`, `configure.sh`, `config.js`, `supabaseClient.js`, `LAUNCH_INSTRUCTIONS.txt`.

`_headers` change (needed for the new font and QR/image downloads): `style-src` + `https://fonts.googleapis.com`, new `font-src https://fonts.gstatic.com`, `img-src` + `blob:`. Everything else in the CSP is as before. No inline styles or scripts are used.

## 4. Features preserved
Registration (13+ checkbox, display name), login, logout, session persistence, password reset (and new-password form), profile editing (name, prompt, accepting), public link `/u/<slug>`, anonymous sending through the Edge Function with Turnstile, mark read, delete, report (same `reports` insert), paused-profile notice, privacy/terms with `configure.sh` placeholders, `_redirects`, `_headers`, Cloudflare Pages deployment (no build).

## 5. New features
- **Sharing** (dashboard Share tab, inbox Share button, and a Share button on every public profile): WhatsApp (`wa.me`), Facebook sharer, X (`x.com/intent/post`), copy link with toast and fallback, Android/native Web Share API where supported (fallback to Copy), **QR code** generated on-device (own encoder, no dependency) with branded PNG download.
- Unread/total/7-day stats, unread badge and tab-title count, All/Unread/Read filters, newest/oldest sort, Mark all read, Load more, refresh (plus auto-refresh on return to the tab).
- Custom confirm dialog for delete; report dialog with reasons; "Save as image" (Story/Square, 3 colours) from the prototype.
- Settings: live character counters, prompt ideas, availability status pill, dirty-state Save, account info.
- Skeleton loaders, empty states per filter, error/retry states, toasts, inline validation, show-password, focus-trapped dialogs with Esc/backdrop close, `aria-live` errors, reduced-motion support, dark mode.

## 6. Testing performed (174 automated checks, all passing)
Playwright/Chromium against a local server that applies the real `_redirects` and `_headers` (so CSP violations would be caught), with a **mock backend and stand-ins for supabase-js and Turnstile** (the sandbox cannot reach jsdelivr, Supabase or Cloudflare).
- Public profile (20): renders, no delayed redirect, nonexistent and malformed slugs -> 404, HTTP 500 / dropped connection / 401 / RPC error / bad format -> error state (not 404), retry recovers, paused state, junk stored session.
- Sending & sharing (34): empty/whitespace validation, 500-char cap, blocked without Turnstile token, token sent, server errors, network failure, success, send another, exact URLs in WhatsApp/Facebook/X links, clipboard contents, native share data, cancel handling, desktop fallback, QR **decoded with OpenCV back to the exact URL**, QR PNG download.
- Auth & dashboard (60): validation, bad credentials, tabs, forgot-password request, login redirect, session persistence, guard, logout, stats, filters, sort, mark read/all, delete confirm/cancel, report, image sheet formats and download, settings save and effect on the public page, deep links, XSS (message HTML shown as text).
- Responsive (60): no horizontal overflow and touch targets >= 34px on every page at 320x568, 360x740, 412x915, 768x1024, 1280x800; screenshots reviewed in light and dark.
- Zero console errors or CSP violations in all runs. No secrets in frontend code (grep). QR encoder verified for versions 1-10.

## 7. Limitations (not tested)
- **Not tested against your real Supabase, Cloudflare Turnstile, or a real Android phone/WhatsApp/Facebook/X.** The mock backend does not enforce RLS; RLS/grants are unchanged and `sql/4_tests.sql` still applies. Share links follow each platform's documented URL format; please tap each once on your phone.
- The Bricolage Grotesque font loads from Google Fonts (not reachable in my sandbox); a system font is used if blocked. Privacy page now discloses this.
- Messages can't be sent/viewed in real time; list updates on refresh/return to tab.
- Account deletion remains "email us" (needs a backend function; not added).
- Profile "customisation" is limited to name, prompt and availability: more (themes, avatars) would need new database columns.
- The Edge Function's blocklist uses substring matching (e.g. "kys"), unchanged; consider tightening.

## 8. Manual steps
1. Deploy the folder as before (`sh configure.sh URL ANONKEY SITEKEY EMAIL`, push, Cloudflare Pages). **No SQL migration or Supabase change is required.**
2. Make sure the deployed `_headers` is the new one (the font and downloads need it).
3. Open a public profile on your phone with DevTools/remote debugging or just retest; if an error screen appears, note the `[ME2U] profile lookup failed` console line (see section 2).
