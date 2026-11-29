-- ME2U upgrade backend migration.
-- Run AFTER sql/1_tables.sql through sql/3_trigger_rpc.sql on the target Supabase project.
-- Safe to re-run. Does not modify the existing auth, message, or rate-limit policies.

alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists avatar_path text;
alter table public.messages add column if not exists attachments jsonb not null default '[]'::jsonb;

-- Keep attachment metadata in the message row. Actual bytes live in private Storage.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'messages_attachments_is_array') then
    alter table public.messages add constraint messages_attachments_is_array
      check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 2);
  end if;
end $$;

-- A queue lets DB delete triggers record Storage paths without trying to call Storage from SQL.
create table if not exists public.message_upload_limits (
  id bigint generated always as identity primary key,
  k text not null,
  byte_count integer not null check (byte_count > 0),
  created_at timestamptz not null default now()
);
create index if not exists message_upload_limits_k_created_idx on public.message_upload_limits(k, created_at);
alter table public.message_upload_limits enable row level security;
revoke all on public.message_upload_limits from anon, authenticated;
grant all on public.message_upload_limits to service_role;

create table if not exists public.profile_picture_rate_limits (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists profile_picture_rate_limits_user_created_idx on public.profile_picture_rate_limits(user_id, created_at);
alter table public.profile_picture_rate_limits enable row level security;
revoke all on public.profile_picture_rate_limits from anon, authenticated;
grant all on public.profile_picture_rate_limits to service_role;

create table if not exists public.storage_deletion_queue (
  id bigint generated always as identity primary key,
  bucket_id text not null check (bucket_id in ('message-attachments','profile-avatars')),
  object_path text not null,
  created_at timestamptz not null default now(),
  unique(bucket_id, object_path)
);
alter table public.storage_deletion_queue enable row level security;
revoke all on public.storage_deletion_queue from anon, authenticated;
grant all on public.storage_deletion_queue to service_role;

create or replace function public.queue_message_attachment_deletion()
returns trigger language plpgsql security definer set search_path = public as $$
declare item jsonb;
begin
  for item in select value from jsonb_array_elements(coalesce(old.attachments, '[]'::jsonb)) loop
    if item ? 'path' then
      insert into public.storage_deletion_queue(bucket_id, object_path)
      values ('message-attachments', item->>'path') on conflict do nothing;
    end if;
  end loop;
  return old;
end $$;
revoke all on function public.queue_message_attachment_deletion() from public, anon, authenticated;
drop trigger if exists messages_queue_attachment_deletion on public.messages;
create trigger messages_queue_attachment_deletion before delete on public.messages
for each row execute function public.queue_message_attachment_deletion();

create or replace function public.queue_profile_avatar_deletion()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(old.avatar_path, '') <> '' then
    insert into public.storage_deletion_queue(bucket_id, object_path)
    values ('profile-avatars', old.avatar_path) on conflict do nothing;
  elsif old.avatar_url is not null and old.avatar_url <> '' then
    -- Clean up legacy fixed-name avatars created by the first upgrade implementation.
    insert into public.storage_deletion_queue(bucket_id, object_path)
    values ('profile-avatars', old.id::text || '/avatar.jpg'),
           ('profile-avatars', old.id::text || '/avatar.png'),
           ('profile-avatars', old.id::text || '/avatar.webp') on conflict do nothing;
  end if;
  return old;
end $$;
revoke all on function public.queue_profile_avatar_deletion() from public, anon, authenticated;
drop trigger if exists profiles_queue_avatar_deletion on public.profiles;
create trigger profiles_queue_avatar_deletion before delete on public.profiles
for each row execute function public.queue_profile_avatar_deletion();

-- Public profile lookup now includes the publicly visible avatar URL.
drop function if exists public.get_public_profile(text);
create function public.get_public_profile(p_slug text)
returns table(display_name text, prompt text, accepting boolean, avatar_url text)
language sql stable security definer set search_path = public as $$
  select p.display_name, p.prompt, p.accepting, p.avatar_url
  from public.profiles p where p.slug = lower(p_slug) limit 1;
$$;
grant execute on function public.get_public_profile(text) to anon, authenticated;

-- Storage buckets. Message images are private; profile avatars are public by design.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('message-attachments','message-attachments',false,1048576,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('profile-avatars','profile-avatars',true,2097152,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- No direct client writes or reads to private message storage. Edge Functions use service role.
drop policy if exists "message attachment recipient read" on storage.objects;
drop policy if exists "profile avatar public read" on storage.objects;
create policy "message attachment recipient read" on storage.objects for select to authenticated
using (bucket_id = 'message-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "profile avatar public read" on storage.objects for select to public
using (bucket_id = 'profile-avatars');
-- Deliberately no anon/authenticated INSERT/UPDATE/DELETE policy for either bucket.

-- A small index helps the daily retention worker find expired rows.
create index if not exists messages_attachment_retention_idx
on public.messages(created_at) where attachments <> '[]'::jsonb;

-- Account deletion cascades profile deletion; the trigger queues avatar cleanup.


-- Atomic rate-limit consumption. Advisory locks serialize concurrent requests that
-- share an IP hash or recipient, preventing parallel requests from passing stale counts.
create or replace function public.consume_message_limits(
  p_ip_key text,
  p_recipient_key text,
  p_bytes integer default 0
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_lock bigint;
  v_ip_count integer;
  v_recipient_count integer;
  v_ip_bytes bigint;
  v_recipient_bytes bigint;
begin
  if p_ip_key is null or p_recipient_key is null or p_bytes < 0 or p_bytes > 1048576 then
    return jsonb_build_object('allowed', false, 'reason', 'invalid');
  end if;

  -- Acquire locks in a deterministic order to avoid deadlocks.
  for v_lock in
    select hashtextextended(k, 0)
    from unnest(array['ip:' || p_ip_key, 'recipient:' || p_recipient_key]) as t(k)
    order by k
  loop
    perform pg_advisory_xact_lock(v_lock);
  end loop;

  select count(*) into v_ip_count from public.rate_limits
    where k = p_ip_key and created_at >= now() - interval '10 minutes';
  select count(*) into v_recipient_count from public.rate_limits
    where k = p_recipient_key and created_at >= now() - interval '1 hour';
  select coalesce(sum(byte_count), 0) into v_ip_bytes from public.message_upload_limits
    where k = p_ip_key and created_at >= now() - interval '10 minutes';
  select coalesce(sum(byte_count), 0) into v_recipient_bytes from public.message_upload_limits
    where k = p_recipient_key and created_at >= now() - interval '10 minutes';

  if v_ip_count >= 5 or v_recipient_count >= 30 then
    return jsonb_build_object('allowed', false, 'reason', 'messages');
  end if;
  if v_ip_bytes + p_bytes > 5242880 or v_recipient_bytes + p_bytes > 5242880 then
    return jsonb_build_object('allowed', false, 'reason', 'bytes');
  end if;

  insert into public.rate_limits(k) values (p_ip_key), (p_recipient_key);
  if p_bytes > 0 then
    insert into public.message_upload_limits(k, byte_count)
      values (p_ip_key, p_bytes), (p_recipient_key, p_bytes);
  end if;
  return jsonb_build_object('allowed', true);
end $$;
revoke all on function public.consume_message_limits(text, text, integer) from public, anon, authenticated;
grant execute on function public.consume_message_limits(text, text, integer) to service_role;

create or replace function public.consume_profile_picture_limit(p_user_id uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  if p_user_id is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('profile-picture:' || p_user_id::text, 0));
  select count(*) into v_count from public.profile_picture_rate_limits
    where user_id = p_user_id and created_at >= now() - interval '1 hour';
  if v_count >= 10 then return false; end if;
  insert into public.profile_picture_rate_limits(user_id) values (p_user_id);
  return true;
end $$;
revoke all on function public.consume_profile_picture_limit(uuid) from public, anon, authenticated;
grant execute on function public.consume_profile_picture_limit(uuid) to service_role;
