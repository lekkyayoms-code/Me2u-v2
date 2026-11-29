# Database migrations

All SQL is in `sql/`. **None of it has been executed by the people who prepared Stage 2 and Stage 3** (no PostgreSQL was available).
Treat every file as unreviewed-by-a-database until it has run cleanly on a staging project.

## Order

| Order | File | Purpose | Apply? |
|---|---|---|---|
| 1 | `1_tables.sql` | `profiles`, `messages`, `reports`, `rate_limits`, indexes, RLS on, base grants | Yes (new project only) |
| 2 | `2_rls.sql` | Policies for own profile/messages, report insert | Yes (new project only) |
| 3 | `3_trigger_rpc.sql` | `handle_new_user` trigger (creates profile + slug), `get_public_profile` | Yes (new project only) |
| - | `4_tests.sql` | Manual checks: anon gets "permission denied", RLS flags | Test script |
| 4 | `5_upgrade_backend.sql` | avatar + attachment columns, upload-limit tables, deletion queue + triggers, **storage buckets and policies**, `consume_message_limits`, `consume_profile_picture_limit` | Yes |
| 5 | `6_push_referrals.sql` | settings, referrals, tiers, badges, rewards, appearance, competitions, push tables, notification history, referral RPCs; **replaces** `handle_new_user` and `get_public_profile` with supersets | Yes |
| - | `7_tests_push_referrals.sql` | Manual checks for migration 6 | Test script |
| 6 | `8_push_security_hardening.sql` | atomic push registration, device cap, test rate limit, job locks, claim/lease/retry, cleanup, constraints; drops the avatar-bucket *listing* policy. One transaction with a self-check | Yes |
| - | `8_tests_phase4.sql` | Rollback-only tests for migration 8 | Test script (staging only) |
| 7 | `9_audit_hardening.sql` | `reports.body_copy` <= 500 characters. One transaction with a self-check | Optional |
| - | `8_down.sql`, `9_down.sql` | Rollbacks | Emergency / staging only |

The numbers 4 and 7 are test files by historical accident; there is no "migration 4" or "migration 7" to apply.

## Existing production project
Production reportedly already has 1-3 and possibly 5/6. **Do not assume.** Before touching it:
1. Take a backup (Supabase dashboard > Database > Backups, or `pg_dump`) and confirm you can restore it.
2. Determine what is applied: `select to_regclass('public.referrals'), to_regclass('public.job_locks'), to_regclass('public.storage_deletion_queue');` (NULL = not applied), and `select proname from pg_proc where proname = 'register_push_subscription';`.
3. Apply only the missing files, in order, on **staging first**, then production in a maintenance window.

## Properties of the migrations
* 5, 6, 8, 9 are written to be idempotent (`if not exists`, `drop ... if exists`, `on conflict`); 1-3 are not (plain `create table`). Do not re-run 1-3.
* 8 and 9 run inside `begin; ... commit;` and end with a self-check; a failure rolls everything back. 5 and 6 are not wrapped in one transaction (the SQL editor runs the script as sent): if one fails midway, fix and re-run it (idempotent).
* 8 adds constraints `NOT VALID` then validates them; legacy rows that violate a rule only produce a NOTICE.
* 8 removes the `profile avatar public read` policy on `storage.objects` (stops anyone listing every avatar file). Public avatar URLs are expected to keep working because the bucket is public; **this must be confirmed on staging** (rollback: `8_down.sql`).
* No migration contains secrets. `app_settings` holds tunables only (`referral_min_age_hours`, `referral_daily_cap`, `push_max_devices`, `push_max_attempts`).

## Verifying after applying (staging)
1. `4_tests.sql`, `7_tests_push_referrals.sql`: run statement by statement; compare with the comments.
2. `8_tests_phase4.sql`: runs inside a transaction that rolls back; every block prints `NOTICE PASS ...` or raises.
3. The built-in self-checks of 8 and 9 passing is necessary but not sufficient.
4. Record the real results in `docs/FINAL-TESTING-REPORT.md` (section "Staging results").

## Writing a new migration
New numbered file; idempotent; transaction; revoke-then-grant; `SECURITY DEFINER` + `set search_path` for anything privileged; a `*_down.sql`; tests; an entry here and in `CHANGELOG.md`. Never edit an applied migration.
