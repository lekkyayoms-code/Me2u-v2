# Security Policy

## Reporting a vulnerability
Please report suspected vulnerabilities **privately**. Do not open a public issue or pull request with exploit details.

* Use GitHub's *Report a vulnerability* (private security advisory) on this repository once it is created, **or**
* email the maintainer at the address published in `privacy.html` (the project owner should replace this line with a dedicated security contact before publishing the repository).

Include what you found, steps to reproduce, the affected file or endpoint, and the impact. Do not access, change or delete other people's data while testing.
We aim to acknowledge reports within a few days; this is a small project and no fixed response time is promised.

## Scope
In scope: this repository's front end, SQL migrations, Edge Functions and the documentation. Out of scope: Supabase, Cloudflare, browser vendors and third-party services themselves.

## Security design (summary)
* Row Level Security on every table; clients can only read their own rows; there is no client INSERT path for messages, referrals, badges or push subscriptions.
* Anonymous sending goes through the `send-message` Edge Function: validation, atomic rate limits keyed by a salted hash of the client IP and by recipient, image re-checking and metadata stripping, private storage with recipient-only signed URLs.
* Privileged database functions are `SECURITY DEFINER` with a fixed `search_path` and are not executable by `anon`/`authenticated` (a migration self-check asserts this).
* Cron endpoints require `x-cron-secret` (constant-time compare). User endpoints verify the JWT with `auth.getUser`.
* Strict CSP (`_headers`): no inline scripts or styles, `connect-src` limited to the app origin and `*.supabase.co`.
* Secrets live only in Edge Function secrets. The browser only ever holds the public anon/publishable key and the public VAPID key.

## Known limitations
See `docs/FINAL-AUDIT-REPORT.md`, section "Remaining risks". Most importantly: the SQL and Edge Functions have not yet been executed on a live Supabase project, and the supabase-js CDN script has no Subresource Integrity hash.

## Never commit
Service-role / `sb_secret_` keys, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `IP_SALT`, Supabase access tokens, `.env` files, database dumps containing user data. If one leaks: rotate it immediately (see `docs/DEPLOYMENT-GUIDE.md`, "Rotating secrets"), then remove it from git history.
