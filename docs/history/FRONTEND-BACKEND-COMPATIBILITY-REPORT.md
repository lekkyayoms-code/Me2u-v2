# Frontend <-> Backend Compatibility Report

**Method: static review of frontend code against `sql/*.sql` and `supabase/functions/*`. No live Supabase call was made.** "Compatible" below means "the frontend's names, parameters and expectations match what the SQL/function source defines", not "tested against the running project".

## Surface check
| Frontend uses | Defined in backend | Status |
|---|---|---|
| tables `messages, profiles, reports, notifications, notification_preferences` | `1_tables.sql`, `6_push_referrals.sql` | match |
| RPCs `get_public_profile(p_slug)`, `get_my_referral_summary()`, `get_my_referrals(p_limit,p_offset)`, `get_leaderboard(p_scope,p_limit)`, `set_my_appearance(p_theme,p_border,p_decoration,p_effect)` | `6_push_referrals.sql` (grants: public profile -> anon+authenticated; others authenticated) | names, params, grants match |
| Edge Functions `send-message`, `upload-profile-picture`, `remove-profile-picture`, `push-subscription` | `supabase/functions/*` | routes match |
| Storage `message-attachments` (signed URLs) | `5_upgrade_backend.sql` (private bucket, owner-folder read policy) | match |
| `push-dispatch`, `cleanup-attachments` | cron/service workers, no frontend call | n/a |

## Feature by feature
| Feature | Tables / RPC / Function | Params and columns | Auth / RLS | Notes |
|---|---|---|---|---|
| Register | `auth.signUp`, trigger `handle_new_user` | `data.display_name`, optional `referral_code` | public | referral code attribution is server-side |
| Login / logout / session / guard | `auth.*` | - | - | `dashboard.html` guards session |
| Password recovery | `resetPasswordForEmail`, `PASSWORD_RECOVERY`, `updateUser` | redirect to `/index.html` | - | Account page reuses the same reset-email flow |
| Anonymous send | `send-message` | JSON `{slug, body}` or multipart `slug, body, attachments[]` | anon (verify_jwt=false) | requires server `IP_SALT` (>=32 chars) else 503; frontend shows server error text |
| Inbox / search / filter / sort | `messages` select, `ilike body`, `is_read` | all columns exist | RLS "own messages read" | |
| Mark read (single / bulk / all) | `messages.update({is_read})` | column grant `update(is_read)` | RLS own update | |
| Delete (single / bulk) | `messages.delete` | - | RLS own delete | |
| Report | `reports.insert({message_id, reporter_id, reason, body_copy})` | all columns exist, reason <=200 | insert grant + policy | |
| Attachments | `messages.attachments` jsonb, signed URL | frontend reads `{path|url}`; function stores items | storage policy | **switch off** |
| Profile load/edit | `profiles select *`, `update(display_name,prompt,accepting)` | matches column grants and check constraints | RLS | |
| Avatar upload/remove | `upload-/remove-profile-picture` (Bearer + apikey, multipart `file`, expects `{url}`) | matches | JWT checked in function | **switch off** |
| Public profile | RPC `get_public_profile` | returns display_name, prompt, accepting, avatar_url, badge_name, theme, border, decoration, effect | anon | |
| Referral code / link / tracking | `profiles.referral_code`, `get_my_referral_summary`, `get_my_referrals` | match | authenticated | **switch off** |
| Badges / rewards / appearance | summary RPC + `set_my_appearance` | match | server validates rewards | **switch off** |
| Leaderboard | `get_leaderboard`, `profiles.show_on_leaderboard` update | grant exists (migration 6) | authenticated | **switch off** |
| Notifications list / read / delete / clear | `notifications` select/update(is_read)/delete | columns match | grants match | |
| Notification prefs | `notification_preferences` select/update/insert | `push_new_message, push_referral, push_badge` | grants match | |
| Push subscribe / unsubscribe / test | `push-subscription` `{action, subscription{endpoint,keys}}`, `{action:"unsubscribe", endpoint}` | matches | JWT validated in function | **switch off**, needs VAPID |
| Sharing (WhatsApp, WA Business, Telegram, Messenger, Facebook, X, native, copy) | client-side URLs / Web Share | - | - | no backend dependency; real hand-off untested |
| QR | client-side canvas encoder | - | - | |
| PWA | `sw.js`, manifest | precache files exist (checked) | - | cache `me2u-v3.1.1` |

## Mismatches found and fixed
1. Inline styles vs. CSP (see Integration Report §3). Fixed in HTML/JS/CSS without changing `_headers`.

## Mismatches not fixed (documented)
- Items unsupported by backend (listed in Integration Report §7) are absent, not mocked.
- Feature switches remain off; enabling them is Stage 2.
- `TESTING-CHECKLIST.md` / `docs/previous/*` describe earlier states and were left as-is.
