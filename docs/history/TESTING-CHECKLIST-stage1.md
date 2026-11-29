# Testing checklist and results (2026-11-28)

Automated: `node tests/static-check.mjs` (8 checks) and `python3 tests/browser-test.py` (86 checks, headless Chromium, **mocked Supabase client**; no live backend was contacted). Logs: `tests/last-*-run.txt`.

## 1. Passed
**Static:** JS syntax (19 files + sw.js); Edge Function TypeScript transpiles (8 files, syntax only); no missing local files in HTML/manifest/SW precache; no duplicate ids; every `$("#id")` used by page scripts exists; no service-role/VAPID-private strings in frontend; migration enables RLS on all 10 new tables, never disables it, has tiers 3/10/25/50 and no points/credits.
**Browser (mocked backend):** landing, `/join/CODE` capture, malformed `?ref` rejected, sign-up sends `referral_code`, reset-password call, login redirect; Home stats/latest messages; all 7 views reachable; inbox list, search, unread filter, sort, bulk mark-read, message detail (marks read), report row insert, delete + return; profile edit save; notification history list/mark-read/navigate and bell badge; Rewards overview, progress, competition prize from server, leaderboard, history, looks save through RPC, locked look unselectable; share channels and URLs; Profile card: 12 designs, 3 locked, **QR decoded with OpenCV equals the profile link for 20 design x size combinations**, PNG and JPEG download; Card Studio opens; public page applies validated look classes + badge; feature-off states are honest; service worker registers, cache versioned, no private HTML/Supabase URL cached, offline page shown; SW push handler builds correct notification, survives bad payload and ignores external URLs; no horizontal overflow at 390px and 360px on 6 pages; no console errors.

## 2. Failed
Nothing in the final run. During testing: profile-card QR was cut off on square/portrait cards (fixed, retested); two test-selector mistakes (test bugs).

## 3. Not tested
- **SQL migration 6 and all RPCs were never executed** (no Postgres available). Review carefully on staging; use `sql/7_tests_push_referrals.sql`.
- **Edge Functions never run** (no Deno/network), including `web-push` delivery, JWT checks, allow-list, rate limit.
- **Real push delivery** to a phone, notification click, rotated subscription, iOS Home Screen push.
- Real Supabase auth, storage uploads, signed URLs, 30-day cleanup, avatar upload/crop UI, attachment picker/upload (existing code, not re-run).
- Native share sheet with files, WhatsApp / WhatsApp Business intent, Messenger deep link on devices.
- HTML validator (W3C) not run; only structural checks. Lighthouse/performance on a low-end Android not measured.
- Card Studio export fidelity (opened and rendered only).

## 4. Requires external configuration (then run on staging)
- [ ] SQL 6 applies cleanly; `7_tests` outputs match comments (anon denied, RLS true)
- [ ] Two accounts: B signs up via A's `/join/CODE`; after confirmation + 24 h (or temporarily set `referral_min_age_hours` to 0) A's count becomes 1; self/duplicate impossible
- [ ] Badge awarded at 3; Looks at 3 unlock; public page shows the look; lowering count hides it
- [ ] Leaderboard opt-out hides user; competition prize text appears
- [ ] Enable push on Android Chrome; "Send a test notification" arrives; closing app, send a message from a private tab -> push arrives, text not included; tap opens Inbox
- [ ] Turn push off -> subscription row deleted; disable a category -> no push for it
- [ ] Invalid endpoint (e.g. `https://example.com`) rejected by `push-subscription`
- [ ] Message with 2 images <= 1 MB sends; 3rd image / >1 MB / GIF rejected; recipient sees images via signed URL; after cleanup text remains
- [ ] Avatar upload/replace/remove; avatar not removed by cleanup
- [ ] Share profile card via system sheet on Android; download fallback on desktop
- [ ] Install prompt, offline page, new deploy replaces old cache (bump `VERSION` in `sw.js`)
- [ ] `grep -ri "service_role\|VAPID_PRIVATE" .` returns nothing in frontend files
