# Contributing to ME2U V2

Thanks for helping. This project has strict safety rules because it handles anonymous messages from real people.

## Ground rules
1. **No secrets in git.** Never commit a service-role/`sb_secret_` key, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `IP_SALT`, or a real `.env`. `tests/static-check.mjs` scans for several of these; it is a safety net, not a licence to be careless.
2. **Never test against production.** Use a separate Supabase staging project. Never run migrations or deploy functions to production from a pull request.
3. **Do not weaken security.** RLS stays on for every table; clients get the minimum grants; privileged functions stay `SECURITY DEFINER` with a fixed `search_path` and are granted to `service_role` only unless they are explicitly a client API. Notification payloads must never contain message text.
4. **Honest tests.** Do not mark a test as passing unless it ran. Say what you could not test.
5. **No new features in a fix PR**, and keep the existing UI design unless the PR is a design change.

## Setup
```sh
git clone <repo> && cd me2u
sh configure.sh https://<staging-ref>.supabase.co <staging-anon-key> you@example.com   # do not commit the result
python3 -m pip install playwright opencv-python numpy && python3 -m playwright install chromium
npm i -D typescript                                                                      # optional, for the TS syntax check
sh tests/run-all.sh
```
Node >= 22.6 is required (`--experimental-strip-types`). Run `git checkout assets/js/config.js` before committing so the placeholders stay.

## Making changes
* **Frontend:** plain ES5-style JavaScript in `assets/js/`, no build step, no inline `<script>` or `style=""` (the CSP forbids them), no `innerHTML` with dynamic data (use `UI.el` / `textContent`). Bump `VERSION` in `sw.js` for every release that changes cached files.
* **SQL:** add a **new** numbered file in `sql/`; never edit an applied migration. Make it idempotent, wrap it in a transaction when possible, add a `*_down.sql` and test statements, and revoke default privileges (`revoke all ... from public, anon, authenticated`) before granting. Update `tests/sql-contract-check.mjs` if you add a service-only function.
* **Edge Functions:** pin dependency versions; verify user JWTs with `auth.getUser(jwt)`; compare secrets with `_shared/auth.ts` `safeEqual`; use `_shared/cors.ts`. Keep orchestration logic in `_shared/` so it can be unit-tested without Deno.
* **Docs:** update `CHANGELOG.md` and any guide you touch.

## Pull requests
Describe what changed and why, list the tests you ran (with output), and list what you could **not** test. Link the checklist items in `docs/FINAL-RELEASE-CHECKLIST.md` that your change affects.

## Reporting security problems
Do **not** open a public issue. See [SECURITY.md](SECURITY.md).
