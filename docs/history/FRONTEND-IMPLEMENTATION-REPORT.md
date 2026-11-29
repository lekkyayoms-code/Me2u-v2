# Frontend implementation report (V2 integration)

## Approach
The existing app already shared the prototype's tokens (indigo `#3b3be0`/`#7a5cff`, yellow slip) and contained working auth, inbox, attachments, avatar cropper, QR, sharing and Card Studio. The prototype's data and "demo" logic were **not** copied. Its visual language and information architecture were applied to the real code; new modules were added only where the prototype had screens the app lacked.

## Prototype screen -> where it lives
| Prototype screen | Implementation |
|---|---|
| Landing, register, login, recover | `index.html` + `auth.js` (real Supabase auth, reset flow, `/join/CODE`) |
| Dashboard | `dashboard.html#home` (stats, link, latest messages, push/install prompts, shortcuts) |
| Inbox, filters | `#inbox` (search, All/Unread/Read, sort, bulk select/read/delete, report, load more) |
| Message details | `#msg/<id>` (marks read, attachments, card, copy, report, delete) |
| Public profile | `u.html` (send form, attachments, reward look + badge) |
| Profile customisation | `#settings` (name, prompt, accepting, picture crop/upload/remove) + `#rewards/looks` |
| Profile cards, QR | `#share` -> `profilecard.js`; QR panel in `share.js` |
| Card Studio / image editor | `imagecard.js` (kept; all requested shapes, styles, typography, effects, export) opened from Share or a message |
| Sharing sheet | `share.js` (native sheet, WhatsApp, WhatsApp Business, Telegram, Messenger, Facebook, X, copy) |
| Notifications + settings | `#notifications` history, `#settings` card (`notify.js`) |
| Referral dashboard / leaderboard | `#rewards` (`referrals.js`) |
| Account settings, Privacy, Terms | `#settings`, `privacy.html`, `terms.html` |

## Design decisions
- Glass blur only on a handful of large surfaces (hero, auth card, bars, sheets); everything else flat. `prefers-reduced-transparency` and `prefers-reduced-motion` respected.
- Modules plug in through `app.js` (`App.view`, `App.ready`, `App.on`), so `dashboard.js` does not know about each feature.
- All DOM is built with `textContent`/element builders; user content is never put in `innerHTML`.
- Feature switches in `config.js` (`messageAttachments`, `profilePictures`, `notifications`, `referrals`) keep the UI honest until the backend exists.

## Known frontend limits
- Reward **card designs** are drawn locally; the server decides which are unlocked, but a determined user could render any design locally. Public-page looks *are* enforced server-side.
- WhatsApp Business uses an Android intent link; it falls back to the normal WhatsApp link and was not tried on a device.
- Push needs a secure origin; iPhone needs the app added to the Home Screen.
- Card Studio, avatar cropper and attachment picker are unchanged from the existing app and were only smoke-tested (Studio opens and renders), not re-verified end to end.
