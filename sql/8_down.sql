-- Reverses sql/8_push_security_hardening.sql. Staging use / emergency rollback only. NOT executed by the author.
-- Data in the dropped tables/columns (job locks, test-limit counters, retry state) is lost; subscriptions,
-- notifications and everything from migrations 1-7 are kept.
-- NOTE: qualify_referrals_for() is NOT reverted here (the migration-8 version is a strict superset of behaviour).
-- To restore the exact original, re-run the qualify_referrals_for section of sql/6_push_referrals.sql.
begin;
drop function if exists public.cleanup_push_infrastructure(integer, integer);
drop function if exists public.complete_notification_push(uuid, text, text, text, integer);
drop function if exists public.claim_notifications_for_push(text, integer, integer, text[]);
drop function if exists public.release_job_lock(text, text);
drop function if exists public.renew_job_lock(text, text, integer);
drop function if exists public.acquire_job_lock(text, text, integer);
drop function if exists public.consume_push_test_limit(uuid);
drop function if exists public.register_push_subscription(uuid, text, text, text, text, integer);
drop table if exists public.job_locks;
drop table if exists public.push_test_rate_limits;
drop index if exists public.notifications_push_queue_idx;
create index if not exists notifications_unpushed_idx on public.notifications(created_at) where pushed_at is null;
alter table public.notifications drop constraint if exists notifications_url_same_site;
alter table public.notifications drop constraint if exists notifications_push_attempts_nonneg;
alter table public.notifications drop constraint if exists notifications_push_last_error_len;
alter table public.notifications drop column if exists push_attempts, drop column if exists next_push_at,
  drop column if exists push_claimed_by, drop column if exists push_claimed_until,
  drop column if exists push_last_error, drop column if exists push_failed_at;
drop index if exists public.push_subscriptions_failing_idx;
drop index if exists public.push_subscriptions_user_created_idx;
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions
  drop constraint if exists push_subscriptions_endpoint_https, drop constraint if exists push_subscriptions_endpoint_len,
  drop constraint if exists push_subscriptions_p256dh_len, drop constraint if exists push_subscriptions_auth_len,
  drop constraint if exists push_subscriptions_user_agent_len, drop constraint if exists push_subscriptions_failure_count_nonneg;
alter table public.push_subscriptions drop column if exists last_registered_at;
delete from public.app_settings where key in ('push_max_devices','push_max_attempts');
-- Restore the migration-5 public avatar listing policy
drop policy if exists "profile avatar public read" on storage.objects;
create policy "profile avatar public read" on storage.objects for select to public using (bucket_id = 'profile-avatars');
commit;
