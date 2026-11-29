# ME2U: testing checklist

`[A]` = already passed in automated headless-Chromium run (stubbed Supabase). `[D]` = needs a real device / real backend.

## Setup
1. `sh configure.sh <url> <anon key> <email>`; deploy over HTTPS (service worker + install need HTTPS or localhost).
2. Test on Android Chrome (primary), desktop Chrome, and one iPhone Safari.

## Auth
- [ ] [A] Sign up validation messages; Log in tab; show/hide password
- [ ] [D] Real sign-up + confirmation email, log in, wrong password message
- [ ] [A] "Forgot password?" opens reset view; [D] email arrives; link opens "Choose a new password"; new password works
- [ ] [D] Logged-in visit to `/` redirects to dashboard; log out returns to `/`

## Inbox
- [ ] [A] Stats, unread badge, NEW tags, relative times
- [ ] [A] Search (match, no match, clear, highlight); [D] search with `%` and `_` characters behaves literally
- [ ] [A] All/Unread/Read filters; sort; mark read; mark all read
- [ ] [A] Select mode, bulk mark read, bulk delete with confirmation; [D] bulk delete of 30+ messages
- [ ] [A] Report sheet; [D] report row appears in `reports`
- [ ] [A] Empty states (all / unread / read / no search results); [D] error state with airplane mode

## Public page (`/u/<slug>`)
- [ ] [A] Loads profile; unknown slug → 404; paused profile shows notice
- [ ] [A] Text send (JSON, no token); success screen; "Send another"
- [ ] [A] Attach: 2 max, combined 1 MB meter, over-limit rejection, shrink-to-fit, remove, fake PNG rejected, video rejected
- [ ] [A] While backend switch is off: pictures blocked with clear message, text still sends
- [ ] [D] With backend on: upload progress, success only after 2xx, failure messages (413/415/429), pictures arrive in the recipient inbox
- [ ] [D] Pick from the real gallery and camera roll (HEIC photos are rejected: confirm message is understandable)

## Profile pictures
- [ ] [A] Picker, crop (drag, zoom, rotate), preview, default avatar initial
- [ ] [A] Save refused honestly while backend off
- [ ] [D] Upload, replace, remove; appears on dashboard, settings, share card and public page; survives the 30-day purge

## Card Studio
- [ ] [A] Opens from a message; all five tabs; live preview updates; last design remembered
- [ ] [A] All style × shape × canvas combinations render
- [ ] [A] PNG and JPEG download directly (no new tab); share fallback message
- [ ] [D] Android: **Share** opens the system sheet with the image (WhatsApp, WhatsApp Business if installed, Telegram, Messenger)
- [ ] [D] Fonts: confirm each font family renders in the exported image (needs internet for Google Fonts)
- [ ] [D] High (1.5×) export on a low-end phone doesn't crash; long (500 char) message stays inside the card

## Sharing
- [ ] [A] Share panel shows Share…/WhatsApp/Telegram/Facebook/X/copy (Messenger on mobile)
- [ ] [D] Each opens the right app/site with the profile link; copy link works; QR PNG downloads and scans

## PWA
- [ ] [A] Manifest valid, 3 icons, service worker registers
- [ ] [D] Android Chrome: install banner/button → installs with ME2U icon, opens standalone without address bar, splash uses brand colours
- [ ] [D] iOS Safari: "Install ME2U" instructions are correct; "Add to Home Screen" works
- [ ] [D] Airplane mode: opening a page shows the offline screen; **no inbox content is visible offline**
- [ ] [D] Log in, install, update a deploy (bump `VERSION` in `sw.js`), confirm the "Update ready" toast and no stale JS
- [ ] [D] Confirm in DevTools → Application → Cache Storage that only static files are cached (no HTML, no Supabase URLs)

## Visual / accessibility
- [ ] [A] No horizontal overflow at 390 px on all dashboard views and landing
- [ ] [D] 320 px, 360 px, tablet 768 px, desktop 1280 px; landscape phone
- [ ] [A] Light, dark and auto themes; [D] auto follows the OS setting
- [ ] [D] TalkBack: nav, sheets (focus trap, Esc/close), buttons have names; focus outlines visible with keyboard
- [ ] [D] Reduced-motion setting disables animations
- [ ] [D] Text zoom 200% still usable

## Regression guards
- [ ] Supabase client still created in `supabaseClient.js`; no secrets in `config.js` besides the public anon key
- [ ] CSP in `_headers` has no violations in the console on every page (no inline styles/scripts)
- [ ] No request leaves the site except Supabase, jsDelivr (supabase-js) and Google Fonts

## Backend integration staging tests (after deploying the included migration/functions to a staging Supabase project)
- [ ] Confirm `get_public_profile` returns `avatar_url` for a known slug and no sensitive fields.
- [ ] Send text-only anonymous message; verify existing text-message flow still works without Turnstile.
- [ ] Send one valid JPG, PNG and WEBP; verify only recipient can read via signed URL.
- [ ] Send two images whose combined size is <= 1 MB; verify both display in inbox.
- [ ] Reject >2 images, >1 MB combined, SVG/GIF/video, spoofed MIME/extensions, corrupt image and excessive pixel dimensions.
- [ ] Verify attachment objects are private and anonymous Storage reads fail.
- [ ] Verify profile picture upload/replace/remove requires the owner's valid JWT; another user cannot change it.
- [ ] Verify profile avatar appears on public profile and dashboard, and survives the 30-day message-picture cleanup.
- [ ] Delete one message and a bulk selection; verify its objects are queued and removed by the cleanup worker.
- [ ] Set up the daily schedule and run the cleanup worker manually with the correct secret; verify only message attachments older than 30 days are removed and message text remains.
- [ ] Verify cleanup worker rejects missing/incorrect `x-cron-secret`.
- [ ] Verify atomic rate limits under concurrent sends (5/IP/10 min, 30/recipient/hour, 5 MB/10 min per IP and recipient).
- [ ] Verify profile picture rate limit (10/user/hour), including concurrent uploads.
- [ ] Verify replacement across image formats removes the old object only after the new avatar is committed.
- [ ] Verify failed avatar DB update removes the new object but preserves the previous avatar.
- [ ] Verify rate-limit cleanup removes only bookkeeping older than 48 hours.
- [ ] Verify rate limits and rollback behaviour when Storage upload or DB update fails.
