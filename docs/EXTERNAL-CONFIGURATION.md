# External configuration still required

| Item | Where | Notes |
|---|---|---|
| Staging Supabase project + backup | Supabase | the supplied `config.js` still points at the original project URL with every new feature OFF |
| Run SQL 5 and 6 | SQL Editor | never executed by this work |
| Edge Function deploys (6 functions) | Supabase | |
| `ALLOWED_ORIGIN` | Edge secret | exact Pages origin |
| `IP_SALT` (>=32 chars), `CRON_SECRET` | Edge secrets | long random values |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Edge secrets | `mailto:you@example.com`; private key **only** here |
| Public VAPID key | `assets/js/config.js` | public half only |
| Schedulers | Supabase cron / external | `cleanup-attachments` daily, `push-dispatch` 1-5 min |
| Auth settings | Supabase Auth | URLs, SMTP, Confirm email ON for competitions |
| Competition row + prize text | `competitions` table | not hard-coded anywhere |
| Cloudflare Pages | Cloudflare | HTTPS (required for push, install, share) |
| Real-device checks | phones | Android Chrome, iPhone (Home Screen install for push), WhatsApp / WhatsApp Business |
| Legal review | you | updated Privacy/Terms wording is not legal advice |
