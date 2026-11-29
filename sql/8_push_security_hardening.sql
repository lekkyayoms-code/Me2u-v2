-- ME2U V2 migration 8: Web Push security, atomic subscription registration, per-user device cap,
-- test-notification rate limit, dispatch locking (acquire / renew / release), reliable retries with backoff,
-- expired-subscription cleanup, extra constraints and indexes, and a few hardening fixes.
--
-- Run AFTER sql/1..7 on a STAGING project first. NOT executed against any database by the author
-- (no Postgres was available when this was written; see STAGE-2-TESTING-REPORT.md).
-- Idempotent: safe to re-run. Runs in ONE transaction: if any statement or the final self-check fails,
-- nothing is applied. It does not disable RLS, does not drop any existing policy that grants access, and
-- does not widen any existing grant. Reverse with sql/8_down.sql.

begin;

-- ===========================================================================================
-- 0. Settings (server-side, not client-changeable; app_settings is service_role only)
-- ===========================================================================================
insert into public.app_settings(key, value) values
  ('push_max_devices', '5'::jsonb),          -- max registered push devices per user
  ('push_max_attempts', '5'::jsonb)          -- delivery attempts before a notification is marked failed
on conflict (key) do nothing;

-- ===========================================================================================
-- 1. push_subscriptions: constraints + indexes
--    Constraints are added NOT VALID (enforced for every new/updated row) and then validated; if legacy rows
--    break a rule the validation is skipped with a NOTICE instead of aborting the migration.
-- ===========================================================================================
alter table public.push_subscriptions add column if not exists last_registered_at timestamptz not null default now();

do $$
declare c record;
begin
  for c in select * from (values
    ('push_subscriptions_endpoint_https',   'check (endpoint like ''https://%'')'),
    ('push_subscriptions_endpoint_len',     'check (char_length(endpoint) between 20 and 1024)'),
    ('push_subscriptions_p256dh_len',       'check (char_length(p256dh) between 80 and 100)'),
    ('push_subscriptions_auth_len',         'check (char_length(auth) between 16 and 32)'),
    ('push_subscriptions_user_agent_len',   'check (user_agent is null or char_length(user_agent) <= 200)'),
    ('push_subscriptions_failure_count_nonneg', 'check (failure_count >= 0)')
  ) as t(name, def)
  loop
    if not exists (select 1 from pg_constraint where conname = c.name and conrelid = 'public.push_subscriptions'::regclass) then
      execute format('alter table public.push_subscriptions add constraint %I %s not valid', c.name, c.def);
    end if;
    begin
      execute format('alter table public.push_subscriptions validate constraint %I', c.name);
    exception when check_violation then
      raise notice 'constraint % left NOT VALID: legacy rows violate it; clean them up and validate manually', c.name;
    end;
  end loop;
end $$;

-- The single-column index from migration 6 is a prefix of this one, so it is replaced rather than duplicated.
create index if not exists push_subscriptions_user_created_idx on public.push_subscriptions(user_id, created_at, id);
drop index if exists public.push_subscriptions_user_idx;
create index if not exists push_subscriptions_failing_idx on public.push_subscriptions(failure_count, last_success_at) where failure_count > 0;

-- ===========================================================================================
-- 2. Atomic registration with ownership check and per-user device cap
--    * Two advisory transaction locks (endpoint first, then user: fixed order, so no deadlock) serialise
--      concurrent registrations, so the device cap cannot be exceeded by a race.
--    * An endpoint that already belongs to ANOTHER user is only re-assigned if the caller presents the same
--      p256dh and auth secrets (proof that the caller holds the real browser subscription: the legitimate
--      "second account on the same browser" case). Otherwise 'ownership' is returned and nothing changes.
-- ===========================================================================================
create or replace function public.register_push_subscription(
  p_user_id uuid, p_endpoint text, p_p256dh text, p_auth text,
  p_user_agent text default null, p_max_devices integer default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_max integer; v_existing public.push_subscriptions%rowtype; v_others integer; v_evicted integer := 0; v_reassigned boolean := false;
begin
  if p_user_id is null or p_endpoint is null or p_p256dh is null or p_auth is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  v_max := least(greatest(coalesce(p_max_devices,
            (select (value #>> '{}')::integer from public.app_settings where key = 'push_max_devices'), 5), 1), 20);

  perform pg_advisory_xact_lock(hashtextextended('push-sub-endpoint:' || p_endpoint, 0));
  perform pg_advisory_xact_lock(hashtextextended('push-sub-user:' || p_user_id::text, 0));

  select * into v_existing from public.push_subscriptions where endpoint = p_endpoint for update;
  if found and v_existing.user_id <> p_user_id then
    if v_existing.p256dh <> p_p256dh or v_existing.auth <> p_auth then
      return jsonb_build_object('ok', false, 'reason', 'ownership');
    end if;
    v_reassigned := true;
  end if;

  -- Enforce the cap on the user's OTHER devices: keep the newest (cap - 1) so the new/refreshed one fits.
  select count(*) into v_others from public.push_subscriptions where user_id = p_user_id and endpoint <> p_endpoint;
  if v_others >= v_max then
    with doomed as (
      select id from public.push_subscriptions
      where user_id = p_user_id and endpoint <> p_endpoint
      order by created_at asc, id asc
      limit v_others - v_max + 1
    )
    delete from public.push_subscriptions s using doomed d where s.id = d.id;
    get diagnostics v_evicted = row_count;
  end if;

  insert into public.push_subscriptions(user_id, endpoint, p256dh, auth, user_agent, failure_count, last_registered_at)
  values (p_user_id, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 200), 0, now())
  on conflict (endpoint) do update set
    user_id = excluded.user_id,
    p256dh = excluded.p256dh,
    auth = excluded.auth,
    user_agent = excluded.user_agent,
    failure_count = 0,
    last_registered_at = now(),
    created_at = case when public.push_subscriptions.user_id <> excluded.user_id then now() else public.push_subscriptions.created_at end,
    last_success_at = case when public.push_subscriptions.user_id <> excluded.user_id then null else public.push_subscriptions.last_success_at end;

  insert into public.notification_preferences(user_id) values (p_user_id) on conflict (user_id) do nothing;
  return jsonb_build_object('ok', true, 'evicted', v_evicted, 'reassigned', v_reassigned);
end $$;
revoke all on function public.register_push_subscription(uuid, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.register_push_subscription(uuid, text, text, text, text, integer) to service_role;

-- ===========================================================================================
-- 3. Test-notification rate limit (atomic): 3 per minute and 10 per hour per user
-- ===========================================================================================
create table if not exists public.push_test_rate_limits (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists push_test_rate_limits_user_created_idx on public.push_test_rate_limits(user_id, created_at);
alter table public.push_test_rate_limits enable row level security;
revoke all on public.push_test_rate_limits from anon, authenticated;
grant all on public.push_test_rate_limits to service_role;

create or replace function public.consume_push_test_limit(p_user_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_min integer; v_hour integer;
begin
  if p_user_id is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('push-test:' || p_user_id::text, 0));
  select count(*) filter (where created_at >= now() - interval '1 minute'), count(*)
    into v_min, v_hour
    from public.push_test_rate_limits where user_id = p_user_id and created_at >= now() - interval '1 hour';
  if v_min >= 3 or v_hour >= 10 then return false; end if;
  insert into public.push_test_rate_limits(user_id) values (p_user_id);
  return true;
end $$;
revoke all on function public.consume_push_test_limit(uuid) from public, anon, authenticated;
grant execute on function public.consume_push_test_limit(uuid) to service_role;

-- ===========================================================================================
-- 4. Job locks (dispatch worker): acquire / renew / release. Expiry makes a crashed run recoverable.
-- ===========================================================================================
create table if not exists public.job_locks (
  name text primary key check (name ~ '^[a-z0-9_-]{1,64}$'),
  owner text not null check (char_length(owner) between 8 and 64),
  locked_until timestamptz not null,
  acquired_at timestamptz not null default now(),
  heartbeat_at timestamptz not null default now(),
  run_count bigint not null default 1
);
alter table public.job_locks enable row level security;
revoke all on public.job_locks from anon, authenticated;
grant all on public.job_locks to service_role;

create or replace function public.acquire_job_lock(p_name text, p_owner text, p_ttl_seconds integer default 120) returns boolean
language plpgsql security definer set search_path = public as $$
declare n integer; v_ttl integer := least(greatest(coalesce(p_ttl_seconds, 120), 10), 900);
begin
  if p_name is null or p_owner is null or p_name !~ '^[a-z0-9_-]{1,64}$' or char_length(p_owner) not between 8 and 64 then return false; end if;
  insert into public.job_locks(name, owner, locked_until, acquired_at, heartbeat_at)
  values (p_name, p_owner, now() + make_interval(secs => v_ttl), now(), now())
  on conflict (name) do update set
    owner = excluded.owner, locked_until = excluded.locked_until, acquired_at = now(), heartbeat_at = now(),
    run_count = public.job_locks.run_count + 1
  where public.job_locks.locked_until <= now() or public.job_locks.owner = excluded.owner;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- Renewal only succeeds for the current owner while the lock has NOT yet expired. A run that lost its lock must stop.
create or replace function public.renew_job_lock(p_name text, p_owner text, p_ttl_seconds integer default 120) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_ttl integer := least(greatest(coalesce(p_ttl_seconds, 120), 10), 900);
begin
  update public.job_locks set locked_until = now() + make_interval(secs => v_ttl), heartbeat_at = now()
  where name = p_name and owner = p_owner and locked_until > now();
  return found;
end $$;

create or replace function public.release_job_lock(p_name text, p_owner text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.job_locks set locked_until = now(), heartbeat_at = now() where name = p_name and owner = p_owner;
  return found;
end $$;
revoke all on function public.acquire_job_lock(text, text, integer) from public, anon, authenticated;
revoke all on function public.renew_job_lock(text, text, integer) from public, anon, authenticated;
revoke all on function public.release_job_lock(text, text) from public, anon, authenticated;
grant execute on function public.acquire_job_lock(text, text, integer) to service_role;
grant execute on function public.renew_job_lock(text, text, integer) to service_role;
grant execute on function public.release_job_lock(text, text) to service_role;

-- ===========================================================================================
-- 5. Notification delivery state: claim leases, retry with exponential backoff, terminal failure
--    pushed_at stays "delivered or deliberately skipped". A failed delivery is NO LONGER marked pushed.
-- ===========================================================================================
alter table public.notifications add column if not exists push_attempts integer not null default 0;
alter table public.notifications add column if not exists next_push_at timestamptz;
alter table public.notifications add column if not exists push_claimed_by text;
alter table public.notifications add column if not exists push_claimed_until timestamptz;
alter table public.notifications add column if not exists push_last_error text;
alter table public.notifications add column if not exists push_failed_at timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'notifications_push_attempts_nonneg' and conrelid = 'public.notifications'::regclass) then
    alter table public.notifications add constraint notifications_push_attempts_nonneg check (push_attempts >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'notifications_push_last_error_len' and conrelid = 'public.notifications'::regclass) then
    alter table public.notifications add constraint notifications_push_last_error_len check (push_last_error is null or char_length(push_last_error) <= 200);
  end if;
  -- Defence in depth for notification click targets: same-site absolute paths only ("//host" and "/\host" are external).
  if not exists (select 1 from pg_constraint where conname = 'notifications_url_same_site' and conrelid = 'public.notifications'::regclass) then
    alter table public.notifications add constraint notifications_url_same_site
      check (url not like '//%' and url not like '/\\%' and char_length(url) <= 200) not valid;
  end if;
  begin
    alter table public.notifications validate constraint notifications_url_same_site;
  exception when check_violation then
    raise notice 'notifications_url_same_site left NOT VALID: legacy rows violate it';
  end;
end $$;

-- Replaces the narrower migration-6 index (created_at where pushed_at is null).
create index if not exists notifications_push_queue_idx on public.notifications(next_push_at, created_at)
  where pushed_at is null and push_failed_at is null;
drop index if exists public.notifications_unpushed_idx;

-- Claim a batch. FOR UPDATE SKIP LOCKED + a lease stop two workers (or a retry racing a slow run) from taking the same row.
create or replace function public.claim_notifications_for_push(
  p_owner text, p_limit integer default 20, p_lease_seconds integer default 120,
  p_kinds text[] default array['referral','badge','system']
) returns table(id uuid, user_id uuid, kind text, title text, body text, url text, push_attempts integer)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if p_owner is null or char_length(p_owner) not between 8 and 64 then raise exception 'invalid owner' using errcode = '22023'; end if;
  return query
  with c as (
    select n.id from public.notifications n
    where n.pushed_at is null and n.push_failed_at is null
      and n.kind = any(p_kinds)
      and n.created_at >= now() - interval '24 hours'
      and (n.next_push_at is null or n.next_push_at <= now())
      and (n.push_claimed_until is null or n.push_claimed_until <= now())
    order by n.created_at
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
    for update skip locked
  )
  update public.notifications n
     set push_claimed_by = p_owner,
         push_claimed_until = now() + make_interval(secs => least(greatest(coalesce(p_lease_seconds, 120), 10), 900))
    from c where n.id = c.id
  returning n.id, n.user_id, n.kind, n.title, n.body, n.url, n.push_attempts;
end $$;

-- Report the outcome of one claimed notification. Only the claim owner may complete it (duplicate-processing guard).
--   sent / skipped : final (skipped = user disabled this kind, or no device registered, or all devices were expired)
--   retry          : counts an attempt, exponential backoff 2,4,8,.. minutes capped at 1 h, terminal after max attempts
--   defer          : release without counting an attempt (e.g. server push not configured yet)
create or replace function public.complete_notification_push(
  p_id uuid, p_owner text, p_outcome text, p_error text default null, p_max_attempts integer default null
) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_max integer; v_att integer;
begin
  if p_outcome not in ('sent','skipped','retry','defer') then raise exception 'invalid outcome' using errcode = '22023'; end if;
  v_max := least(greatest(coalesce(p_max_attempts,
           (select (value #>> '{}')::integer from public.app_settings where key = 'push_max_attempts'), 5), 1), 10);
  if p_outcome in ('sent','skipped') then
    update public.notifications
       set pushed_at = now(), push_attempts = push_attempts + case when p_outcome = 'sent' then 1 else 0 end,
           push_last_error = null, push_claimed_by = null, push_claimed_until = null, next_push_at = null
     where id = p_id and push_claimed_by = p_owner and pushed_at is null and push_failed_at is null;
    return found;
  elsif p_outcome = 'defer' then
    update public.notifications
       set push_claimed_by = null, push_claimed_until = null, next_push_at = now() + interval '1 minute'
     where id = p_id and push_claimed_by = p_owner and pushed_at is null and push_failed_at is null;
    return found;
  else
    select push_attempts + 1 into v_att from public.notifications
     where id = p_id and push_claimed_by = p_owner and pushed_at is null and push_failed_at is null for update;
    if not found then return false; end if;
    update public.notifications
       set push_attempts = v_att,
           push_last_error = left(coalesce(p_error, 'delivery failed'), 200),
           push_claimed_by = null, push_claimed_until = null,
           push_failed_at = case when v_att >= v_max then now() end,
           next_push_at = case when v_att >= v_max then null
                               else now() + least(power(2, v_att)::double precision * interval '1 minute', interval '1 hour') end
     where id = p_id;
    return true;
  end if;
end $$;
revoke all on function public.claim_notifications_for_push(text, integer, integer, text[]) from public, anon, authenticated;
revoke all on function public.complete_notification_push(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.claim_notifications_for_push(text, integer, integer, text[]) to service_role;
grant execute on function public.complete_notification_push(uuid, text, text, text, integer) to service_role;

-- ===========================================================================================
-- 6. Expired / dead subscription cleanup (called by push-dispatch each run)
--    * failure_count >= p_max_failures (repeated delivery failures)
--    * failing (failure_count > 0) and not successfully delivered to for p_stale_days
--    * wrongly-formed endpoints (should be impossible given the checks; belt and braces)
--    Healthy but quiet devices (failure_count = 0) are NEVER removed here. 404/410 from the push service are
--    removed immediately by _shared/push.ts.
-- ===========================================================================================
create or replace function public.cleanup_push_infrastructure(p_max_failures integer default 5, p_stale_days integer default 30) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_subs integer; v_tests integer; v_dead integer;
begin
  delete from public.push_subscriptions
   where failure_count >= greatest(p_max_failures, 1)
      or (failure_count > 0 and coalesce(last_success_at, last_registered_at) < now() - make_interval(days => greatest(p_stale_days, 1)))
      or endpoint not like 'https://%';
  get diagnostics v_subs = row_count;
  delete from public.push_test_rate_limits where created_at < now() - interval '2 days';
  get diagnostics v_tests = row_count;
  -- Notifications that exhausted retries are kept for the history but no longer claimable; nothing to delete here.
  select count(*) into v_dead from public.notifications where push_failed_at is not null and created_at >= now() - interval '24 hours';
  return jsonb_build_object('subscriptions_removed', v_subs, 'test_limit_rows_removed', v_tests, 'notifications_failed_24h', v_dead);
end $$;
revoke all on function public.cleanup_push_infrastructure(integer, integer) from public, anon, authenticated;
grant execute on function public.cleanup_push_infrastructure(integer, integer) to service_role;

-- ===========================================================================================
-- 7. Referral qualification: serialise concurrent runs so the daily cap cannot be exceeded by a race,
--    and make the "day" explicitly UTC (it previously followed the session time zone).
--    Logic is otherwise identical to migration 6.
-- ===========================================================================================
create or replace function public.qualify_referrals_for(p_referrer uuid default null) returns integer
language plpgsql security definer set search_path = public, auth as $$
declare v_hours integer; v_cap integer; r record; n integer := 0; v_today integer; v_day_start timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('qualify-referrals', 0));
  v_hours := coalesce((select (value #>> '{}')::integer from public.app_settings where key = 'referral_min_age_hours'), 24);
  v_cap   := coalesce((select (value #>> '{}')::integer from public.app_settings where key = 'referral_daily_cap'), 20);
  v_day_start := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  for r in
    select rf.id, rf.referrer_id
    from public.referrals rf
    join auth.users u on u.id = rf.referred_id
    where rf.status = 'pending'
      and (p_referrer is null or rf.referrer_id = p_referrer)
      and u.email_confirmed_at is not null
      and u.created_at <= now() - make_interval(hours => v_hours)
    order by rf.created_at
  loop
    select count(*) into v_today from public.referrals
      where referrer_id = r.referrer_id and status = 'qualified' and qualified_at >= v_day_start;
    if v_today >= v_cap then continue; end if;
    update public.referrals set status = 'qualified', qualified_at = now() where id = r.id and status = 'pending';
    if found then
      n := n + 1;
      perform public.after_referral_qualified(r.referrer_id);
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.qualify_referrals_for(uuid) from public, anon, authenticated;
grant execute on function public.qualify_referrals_for(uuid) to service_role;

-- ===========================================================================================
-- 8. Storage: the public avatar bucket serves objects by URL without any SELECT policy. The migration-5 policy
--    additionally let anyone LIST every file in the bucket (user ids are the folder names). It is removed.
--    Public avatar URLs keep working. Re-create the policy (see 8_down.sql) if a client ever needs to list.
-- ===========================================================================================
drop policy if exists "profile avatar public read" on storage.objects;

-- ===========================================================================================
-- 9. Self-check. Any failure aborts the whole migration (nothing is applied).
-- ===========================================================================================
do $$
declare t text; f record; bad text := '';
begin
  -- RLS on every table this migration adds or relies on
  for t in select unnest(array['push_subscriptions','notifications','notification_preferences','push_test_rate_limits','job_locks','app_settings']) loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then bad := bad || ' rls:' || t; end if;
  end loop;
  -- Anonymous and signed-in clients must have no direct access to the new service-only tables
  for t in select unnest(array['push_test_rate_limits','job_locks']) loop
    if has_table_privilege('anon', 'public.' || t, 'select,insert,update,delete')
       or has_table_privilege('authenticated', 'public.' || t, 'select,insert,update,delete') then bad := bad || ' grant:' || t; end if;
  end loop;
  -- Clients must not be able to write push_subscriptions or read its secrets
  if has_table_privilege('authenticated', 'public.push_subscriptions', 'insert,update')
     or has_column_privilege('authenticated', 'public.push_subscriptions', 'p256dh', 'select')
     or has_column_privilege('authenticated', 'public.push_subscriptions', 'auth', 'select')
     or has_column_privilege('authenticated', 'public.push_subscriptions', 'endpoint', 'select') then bad := bad || ' push_subscriptions-client-access'; end if;
  -- Service-only functions must not be callable by clients
  for f in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('register_push_subscription','consume_push_test_limit','acquire_job_lock',
             'renew_job_lock','release_job_lock','claim_notifications_for_push','complete_notification_push',
             'cleanup_push_infrastructure','qualify_referrals_for') loop
    if has_function_privilege('anon', f.oid, 'execute') or has_function_privilege('authenticated', f.oid, 'execute')
       or has_function_privilege('public', f.oid, 'execute') then bad := bad || ' exec:' || f.proname; end if;
    if not has_function_privilege('service_role', f.oid, 'execute') then bad := bad || ' no-service-exec:' || f.proname; end if;
  end loop;
  if bad <> '' then raise exception 'migration 8 self-check failed:%', bad; end if;
end $$;

commit;
