-- ME2U V2 migration 6: Web Push, notification history, referral programme, badges, rewards, monthly competition.
-- Run AFTER sql/1_tables.sql .. sql/3_trigger_rpc.sql and sql/5_upgrade_backend.sql, on a STAGING project first.
-- Idempotent (safe to re-run). It does not disable RLS, does not loosen any existing policy, and keeps
-- every existing column grant. It REPLACES two existing functions (handle_new_user, get_public_profile) with
-- supersets of their current behaviour: see the notes next to each one.

-- ===========================================================================================
-- 0. Server-side settings (configurable thresholds; nothing client-side can change these)
-- ===========================================================================================
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant all on public.app_settings to service_role;
insert into public.app_settings(key, value) values
  ('referral_min_age_hours', '24'::jsonb),   -- a referred account must be at least this old to qualify
  ('referral_daily_cap', '20'::jsonb)        -- max referrals that can qualify per referrer per UTC day
on conflict (key) do nothing;

-- ===========================================================================================
-- 1. Profile columns: referral code + leaderboard visibility
-- ===========================================================================================
alter table public.profiles add column if not exists referral_code text;
alter table public.profiles add column if not exists show_on_leaderboard boolean not null default true;
create unique index if not exists profiles_referral_code_key on public.profiles(referral_code);

create or replace function public.gen_referral_code() returns text
language plpgsql volatile set search_path = public as $$
declare alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := '';
    for i in 1..8 loop c := c || substr(alphabet, 1 + floor(random() * 32)::int, 1); end loop;
    exit when not exists (select 1 from public.profiles where referral_code = c);
  end loop;
  return c;
end $$;
revoke all on function public.gen_referral_code() from public, anon, authenticated;

create or replace function public.set_referral_code() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.referral_code is null or new.referral_code = '' then new.referral_code := public.gen_referral_code(); end if;
  return new;
end $$;
revoke all on function public.set_referral_code() from public, anon, authenticated;
drop trigger if exists profiles_set_referral_code on public.profiles;
create trigger profiles_set_referral_code before insert on public.profiles
  for each row execute function public.set_referral_code();

update public.profiles set referral_code = public.gen_referral_code() where referral_code is null;

-- Users may toggle only this extra column; the existing grant on display_name/prompt/accepting is untouched.
grant update(show_on_leaderboard) on public.profiles to authenticated;

-- ===========================================================================================
-- 2. Referral programme tables (no points, no credits: badges, cosmetics and a monthly competition only)
-- ===========================================================================================
create table if not exists public.referrals (
  id bigint generated always as identity primary key,
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  referred_id uuid not null references public.profiles(id) on delete cascade,
  code_used text not null,
  status text not null default 'pending' check (status in ('pending','qualified','rejected')),
  reject_reason text,
  created_at timestamptz not null default now(),
  qualified_at timestamptz,
  constraint referrals_no_self_referral check (referrer_id <> referred_id),
  constraint referrals_one_referrer_per_user unique (referred_id)      -- duplicate attribution impossible
);
create index if not exists referrals_referrer_status_idx on public.referrals(referrer_id, status);
create index if not exists referrals_qualified_at_idx on public.referrals(qualified_at) where status = 'qualified';
alter table public.referrals enable row level security;
revoke all on public.referrals from anon, authenticated;
grant all on public.referrals to service_role;
-- No client policy at all: clients read referral data only through the SECURITY DEFINER functions below.

create table if not exists public.referral_tiers (
  key text primary key,
  name text not null,
  min_referrals integer not null check (min_referrals > 0),
  sort_order integer not null default 0
);
alter table public.referral_tiers enable row level security;
revoke all on public.referral_tiers from anon, authenticated;
grant select on public.referral_tiers to authenticated;
grant all on public.referral_tiers to service_role;
drop policy if exists "tiers readable" on public.referral_tiers;
create policy "tiers readable" on public.referral_tiers for select to authenticated using (true);
insert into public.referral_tiers(key, name, min_referrals, sort_order) values
  ('supporter', 'Supporter', 3, 1),
  ('ambassador', 'Ambassador', 10, 2),
  ('legend', 'ME2U Legend', 25, 3),
  ('champion', 'ME2U Champion', 50, 4)
on conflict (key) do update set name = excluded.name, min_referrals = excluded.min_referrals, sort_order = excluded.sort_order;

create table if not exists public.user_badges (
  user_id uuid not null references public.profiles(id) on delete cascade,
  tier_key text not null references public.referral_tiers(key) on delete cascade,
  awarded_at timestamptz not null default now(),
  primary key (user_id, tier_key)
);
alter table public.user_badges enable row level security;
revoke all on public.user_badges from anon, authenticated;
grant select on public.user_badges to authenticated;
grant all on public.user_badges to service_role;
drop policy if exists "own badges read" on public.user_badges;
create policy "own badges read" on public.user_badges for select to authenticated using (user_id = auth.uid());

create table if not exists public.reward_catalog (
  key text primary key,
  kind text not null check (kind in ('theme','border','decoration','effect','card_design')),
  name text not null,
  min_referrals integer not null default 0 check (min_referrals >= 0),
  sort_order integer not null default 0,
  active boolean not null default true
);
alter table public.reward_catalog enable row level security;
revoke all on public.reward_catalog from anon, authenticated;
grant select on public.reward_catalog to authenticated;
grant all on public.reward_catalog to service_role;
drop policy if exists "catalog readable" on public.reward_catalog;
create policy "catalog readable" on public.reward_catalog for select to authenticated using (active);
insert into public.reward_catalog(key, kind, name, min_referrals, sort_order) values
  ('theme:default',  'theme', 'Classic',        0, 0),
  ('theme:sunset',   'theme', 'Sunset',         3, 1),
  ('theme:midnight', 'theme', 'Midnight',      10, 2),
  ('theme:aurora',   'theme', 'Aurora',        25, 3),
  ('theme:gold',     'theme', 'Gold',          50, 4),
  ('border:none',    'border','No border',      0, 0),
  ('border:silver',  'border','Silver',         3, 1),
  ('border:gradient','border','Gradient',      10, 2),
  ('border:neon',    'border','Neon',          25, 3),
  ('border:gold',    'border','Gold',          50, 4),
  ('decoration:none',     'decoration','None',      0, 0),
  ('decoration:hearts',   'decoration','Hearts',    3, 1),
  ('decoration:sparkles', 'decoration','Sparkles', 10, 2),
  ('decoration:stars',    'decoration','Stars',    25, 3),
  ('effect:none',    'effect','None',           0, 0),
  ('effect:glow',    'effect','Soft glow',     10, 1),
  ('effect:shimmer', 'effect','Shimmer',       25, 2),
  ('card:sunset',    'card_design','Sunset card',   3, 1),
  ('card:midnight',  'card_design','Midnight card',10, 2),
  ('card:holo',      'card_design','Holographic card',25, 3),
  ('card:gold',      'card_design','Gold card',    50, 4)
on conflict (key) do update set kind = excluded.kind, name = excluded.name, min_referrals = excluded.min_referrals, sort_order = excluded.sort_order;

create table if not exists public.profile_appearance (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme_key text not null default 'theme:default',
  border_key text not null default 'border:none',
  decoration_key text not null default 'decoration:none',
  effect_key text not null default 'effect:none',
  updated_at timestamptz not null default now()
);
alter table public.profile_appearance enable row level security;
revoke all on public.profile_appearance from anon, authenticated;
grant select on public.profile_appearance to authenticated;
grant all on public.profile_appearance to service_role;
drop policy if exists "own appearance read" on public.profile_appearance;
create policy "own appearance read" on public.profile_appearance for select to authenticated using (user_id = auth.uid());
-- Writes happen only in set_my_appearance(), which checks eligibility server-side.

-- Monthly competition: the prize text is configured here (SQL editor / service role). Nothing is hard-coded.
create table if not exists public.competitions (
  id bigint generated always as identity primary key,
  title text not null,
  description text,
  prize_description text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_active boolean not null default true,
  winner_user_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
alter table public.competitions enable row level security;
revoke all on public.competitions from anon, authenticated;
grant select on public.competitions to authenticated;
grant all on public.competitions to service_role;
drop policy if exists "active competitions readable" on public.competitions;
create policy "active competitions readable" on public.competitions for select to authenticated using (is_active);

-- ===========================================================================================
-- 3. Web Push tables + notification history
-- ===========================================================================================
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count integer not null default 0
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
-- The owner may see and remove their own devices. The auth/p256dh secrets are not exposed to clients.
grant select(id, user_id, created_at, last_success_at) on public.push_subscriptions to authenticated;
grant delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;
drop policy if exists "own subscriptions read" on public.push_subscriptions;
drop policy if exists "own subscriptions delete" on public.push_subscriptions;
create policy "own subscriptions read" on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy "own subscriptions delete" on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());
-- Inserts/updates: only the push-subscription Edge Function (service role) validates and stores subscriptions.

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  push_new_message boolean not null default true,
  push_referral boolean not null default true,
  push_badge boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from anon, authenticated;
grant select on public.notification_preferences to authenticated;
grant insert(user_id, push_new_message, push_referral, push_badge) on public.notification_preferences to authenticated;
grant update(push_new_message, push_referral, push_badge, updated_at) on public.notification_preferences to authenticated;
grant all on public.notification_preferences to service_role;
drop policy if exists "own prefs read" on public.notification_preferences;
drop policy if exists "own prefs insert" on public.notification_preferences;
drop policy if exists "own prefs update" on public.notification_preferences;
create policy "own prefs read" on public.notification_preferences for select to authenticated using (user_id = auth.uid());
create policy "own prefs insert" on public.notification_preferences for insert to authenticated with check (user_id = auth.uid());
create policy "own prefs update" on public.notification_preferences for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('message','referral','badge','system')),
  title text not null check (char_length(title) <= 80),
  body text not null default '' check (char_length(body) <= 200),   -- never contains message text
  url text not null default '/dashboard.html' check (url like '/%'),
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  pushed_at timestamptz
);
create index if not exists notifications_user_created_idx on public.notifications(user_id, created_at desc);
create index if not exists notifications_unpushed_idx on public.notifications(created_at) where pushed_at is null;
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update(is_read) on public.notifications to authenticated;
grant all on public.notifications to service_role;
drop policy if exists "own notifications read" on public.notifications;
drop policy if exists "own notifications update" on public.notifications;
drop policy if exists "own notifications delete" on public.notifications;
create policy "own notifications read" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "own notifications update" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own notifications delete" on public.notifications for delete to authenticated using (user_id = auth.uid());

-- ===========================================================================================
-- 4. Referral logic (all rules enforced here, in the database)
-- ===========================================================================================
create or replace function public.after_referral_qualified(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare cnt integer; t record;
begin
  select count(*) into cnt from public.referrals where referrer_id = p_user and status = 'qualified';
  insert into public.notifications(user_id, kind, title, body, url)
    values (p_user, 'referral', 'New referral', 'A friend you invited is now part of ME2U.', '/dashboard.html#rewards');
  for t in
    select rt.key, rt.name from public.referral_tiers rt
    where rt.min_referrals <= cnt
      and not exists (select 1 from public.user_badges b where b.user_id = p_user and b.tier_key = rt.key)
    order by rt.min_referrals
  loop
    insert into public.user_badges(user_id, tier_key) values (p_user, t.key) on conflict do nothing;
    insert into public.notifications(user_id, kind, title, body, url)
      values (p_user, 'badge', 'Badge unlocked: ' || t.name, 'You earned the ' || t.name || ' badge for inviting friends.', '/dashboard.html#rewards');
  end loop;
end $$;
revoke all on function public.after_referral_qualified(uuid) from public, anon, authenticated;
grant execute on function public.after_referral_qualified(uuid) to service_role;

-- A referral qualifies only when the referred account (a) exists and has a confirmed email, (b) is at least
-- referral_min_age_hours old, and (c) the referrer has not hit referral_daily_cap qualified referrals today (UTC).
-- Rejected referrals never qualify. p_referrer = null processes everyone (used by the scheduled worker).
create or replace function public.qualify_referrals_for(p_referrer uuid default null) returns integer
language plpgsql security definer set search_path = public, auth as $$
declare v_hours integer; v_cap integer; r record; n integer := 0; v_today integer;
begin
  v_hours := coalesce((select (value #>> '{}')::integer from public.app_settings where key = 'referral_min_age_hours'), 24);
  v_cap   := coalesce((select (value #>> '{}')::integer from public.app_settings where key = 'referral_daily_cap'), 20);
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
      where referrer_id = r.referrer_id and status = 'qualified' and qualified_at >= date_trunc('day', now());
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

-- Sign-up trigger. SUPERSET of the original: same slug + display_name behaviour, plus referral attribution.
-- Referral problems can never block a sign-up (the nested block swallows errors).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare s text; v_code text; v_ref uuid;
begin
  loop
    s := substr(md5(random()::text || clock_timestamp()::text), 1, 8);
    exit when not exists (select 1 from public.profiles where slug = s);
  end loop;
  insert into public.profiles(id, slug, display_name)
  values (new.id, s, coalesce(nullif(left(trim(new.raw_user_meta_data->>'display_name'), 40), ''), 'Me2U user'));
  begin
    v_code := upper(left(trim(coalesce(new.raw_user_meta_data->>'referral_code', '')), 16));
    if v_code <> '' then
      select id into v_ref from public.profiles where referral_code = v_code and id <> new.id;
      if v_ref is not null then
        insert into public.referrals(referrer_id, referred_id, code_used) values (v_ref, new.id, v_code)
        on conflict (referred_id) do nothing;
      end if;
    end if;
  exception when others then
    null;
  end;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Rewards the caller currently qualifies for. Used by every function below.
create or replace function public.qualified_count(p_user uuid) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.referrals where referrer_id = p_user and status = 'qualified' $$;
revoke all on function public.qualified_count(uuid) from public, anon, authenticated;
grant execute on function public.qualified_count(uuid) to service_role;

create or replace function public.valid_reward_key(p_key text, p_kind text, p_cnt integer, p_default text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select c.key from public.reward_catalog c
                   where c.key = p_key and c.kind = p_kind and c.active and c.min_referrals <= p_cnt), p_default) $$;
revoke all on function public.valid_reward_key(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.valid_reward_key(text, text, integer, text) to service_role;

-- Public profile lookup (REPLACES migration 5 version; superset). New columns are cosmetic only and are
-- re-validated against the owner's CURRENT qualified count on every read.
drop function if exists public.get_public_profile(text);
create function public.get_public_profile(p_slug text)
returns table(display_name text, prompt text, accepting boolean, avatar_url text,
              badge_name text, theme text, border text, decoration text, effect text)
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid; v_cnt integer;
begin
  select p.id into v_id from public.profiles p where p.slug = lower(p_slug);
  if v_id is null then return; end if;
  v_cnt := public.qualified_count(v_id);
  return query
    select p.display_name, p.prompt, p.accepting, p.avatar_url,
      (select t.name from public.user_badges b join public.referral_tiers t on t.key = b.tier_key
         where b.user_id = p.id and t.min_referrals <= v_cnt order by t.min_referrals desc limit 1),
      public.valid_reward_key(a.theme_key, 'theme', v_cnt, 'theme:default'),
      public.valid_reward_key(a.border_key, 'border', v_cnt, 'border:none'),
      public.valid_reward_key(a.decoration_key, 'decoration', v_cnt, 'decoration:none'),
      public.valid_reward_key(a.effect_key, 'effect', v_cnt, 'effect:none')
    from public.profiles p left join public.profile_appearance a on a.user_id = p.id
    where p.id = v_id;
end $$;
grant execute on function public.get_public_profile(text) to anon, authenticated;

create or replace function public.set_my_appearance(p_theme text, p_border text, p_decoration text, p_effect text) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_cnt integer;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform public.qualify_referrals_for(v_uid);
  v_cnt := public.qualified_count(v_uid);
  if public.valid_reward_key(p_theme, 'theme', v_cnt, null) is null
     or public.valid_reward_key(p_border, 'border', v_cnt, null) is null
     or public.valid_reward_key(p_decoration, 'decoration', v_cnt, null) is null
     or public.valid_reward_key(p_effect, 'effect', v_cnt, null) is null then
    raise exception 'reward not unlocked' using errcode = '42501';
  end if;
  insert into public.profile_appearance(user_id, theme_key, border_key, decoration_key, effect_key, updated_at)
  values (v_uid, p_theme, p_border, p_decoration, p_effect, now())
  on conflict (user_id) do update set theme_key = excluded.theme_key, border_key = excluded.border_key,
    decoration_key = excluded.decoration_key, effect_key = excluded.effect_key, updated_at = now();
end $$;
revoke all on function public.set_my_appearance(text, text, text, text) from public, anon;
grant execute on function public.set_my_appearance(text, text, text, text) to authenticated;

create or replace function public.get_my_referral_summary() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_cnt integer; v_pending integer; v_month integer; v_code text; v_next jsonb;
        v_rank_month integer; v_rank_all integer; v_show boolean;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform public.qualify_referrals_for(v_uid);
  select referral_code, show_on_leaderboard into v_code, v_show from public.profiles where id = v_uid;
  v_cnt := public.qualified_count(v_uid);
  select count(*) into v_pending from public.referrals where referrer_id = v_uid and status = 'pending';
  select count(*) into v_month from public.referrals where referrer_id = v_uid and status = 'qualified' and qualified_at >= date_trunc('month', now());
  select jsonb_build_object('key', key, 'name', name, 'min', min_referrals, 'remaining', min_referrals - v_cnt)
    into v_next from public.referral_tiers where min_referrals > v_cnt order by min_referrals limit 1;
  select 1 + count(*) into v_rank_all from (
    select r.referrer_id from public.referrals r join public.profiles p on p.id = r.referrer_id
    where r.status = 'qualified' and p.show_on_leaderboard group by r.referrer_id having count(*) > v_cnt) x;
  select 1 + count(*) into v_rank_month from (
    select r.referrer_id from public.referrals r join public.profiles p on p.id = r.referrer_id
    where r.status = 'qualified' and p.show_on_leaderboard and r.qualified_at >= date_trunc('month', now())
    group by r.referrer_id having count(*) > v_month) x;
  return jsonb_build_object(
    'code', v_code, 'qualified', v_cnt, 'pending', v_pending, 'month', v_month,
    'show_on_leaderboard', v_show,
    'rank_month', case when v_month > 0 and v_show then v_rank_month end,
    'rank_all', case when v_cnt > 0 and v_show then v_rank_all end,
    'next_tier', v_next,
    'tiers', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'name', name, 'min', min_referrals) order by min_referrals) from public.referral_tiers), '[]'::jsonb),
    'badges', coalesce((select jsonb_agg(jsonb_build_object('key', b.tier_key, 'awarded_at', b.awarded_at)) from public.user_badges b where b.user_id = v_uid), '[]'::jsonb),
    'catalog', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'kind', kind, 'name', name, 'min', min_referrals, 'unlocked', min_referrals <= v_cnt) order by kind, sort_order) from public.reward_catalog where active), '[]'::jsonb),
    'appearance', coalesce((select jsonb_build_object('theme', theme_key, 'border', border_key, 'decoration', decoration_key, 'effect', effect_key) from public.profile_appearance where user_id = v_uid),
                           jsonb_build_object('theme','theme:default','border','border:none','decoration','decoration:none','effect','effect:none')),
    'competition', (select jsonb_build_object('title', title, 'description', description, 'prize', prize_description, 'starts_at', starts_at, 'ends_at', ends_at)
                    from public.competitions where is_active and now() >= starts_at and now() < ends_at order by ends_at limit 1)
  );
end $$;
revoke all on function public.get_my_referral_summary() from public, anon;
grant execute on function public.get_my_referral_summary() to authenticated;

create or replace function public.get_my_referrals(p_limit integer default 30, p_offset integer default 0)
returns table(display_name text, status text, joined_at timestamptz, qualified_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.display_name, r.status, r.created_at, r.qualified_at
  from public.referrals r join public.profiles p on p.id = r.referred_id
  where r.referrer_id = auth.uid()
  order by r.created_at desc
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0) $$;
revoke all on function public.get_my_referrals(integer, integer) from public, anon;
grant execute on function public.get_my_referrals(integer, integer) to authenticated;

create or replace function public.get_leaderboard(p_scope text default 'month', p_limit integer default 20)
returns table(rank bigint, display_name text, avatar_url text, referrals bigint, badge_name text, is_me boolean)
language sql stable security definer set search_path = public as $$
  with c as (
    select r.referrer_id, count(*) as n
    from public.referrals r
    where r.status = 'qualified' and (p_scope = 'all' or r.qualified_at >= date_trunc('month', now()))
    group by r.referrer_id
  ), ranked as (
    select row_number() over (order by c.n desc, p.created_at asc) as rk, p.id, p.display_name, p.avatar_url, c.n
    from c join public.profiles p on p.id = c.referrer_id
    where p.show_on_leaderboard or p.id = auth.uid()
  )
  select ranked.rk, ranked.display_name, ranked.avatar_url, ranked.n,
    (select t.name from public.user_badges b join public.referral_tiers t on t.key = b.tier_key
       where b.user_id = ranked.id order by t.min_referrals desc limit 1),
    (ranked.id = auth.uid())
  from ranked order by ranked.rk limit least(greatest(p_limit, 1), 50) $$;
revoke all on function public.get_leaderboard(text, integer) from public, anon;
grant execute on function public.get_leaderboard(text, integer) to authenticated;

-- Scheduled worker entry points (service role only).
create or replace function public.qualify_all_pending_referrals() returns integer
language sql security definer set search_path = public as $$ select public.qualify_referrals_for(null) $$;
revoke all on function public.qualify_all_pending_referrals() from public, anon, authenticated;
grant execute on function public.qualify_all_pending_referrals() to service_role;

-- ===========================================================================================
-- 5. Housekeeping helper used by push-dispatch (notification history kept 90 days)
-- ===========================================================================================
create or replace function public.prune_notifications() returns void
language sql security definer set search_path = public as $$
  delete from public.notifications where created_at < now() - interval '90 days' $$;
revoke all on function public.prune_notifications() from public, anon, authenticated;
grant execute on function public.prune_notifications() to service_role;
