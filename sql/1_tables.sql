create table public.profiles(
 id uuid primary key references auth.users(id) on delete cascade,
 slug text unique not null,
 display_name text not null default 'Me2U user' check (char_length(display_name) between 1 and 40),
 prompt text not null default 'Send me an anonymous message' check (char_length(prompt) between 1 and 120),
 accepting boolean not null default true,
 created_at timestamptz not null default now());
create table public.messages(
 id uuid primary key default gen_random_uuid(),
 recipient_id uuid not null references public.profiles(id) on delete cascade,
 body text not null check (char_length(body) between 1 and 500),
 is_read boolean not null default false,
 created_at timestamptz not null default now());
create index on public.messages(recipient_id, created_at desc);
create table public.reports(
 id uuid primary key default gen_random_uuid(),
 message_id uuid references public.messages(id) on delete set null,
 reporter_id uuid not null references auth.users(id) on delete cascade,
 reason text check (char_length(reason) <= 200),
 body_copy text,
 created_at timestamptz not null default now());
create table public.rate_limits(
 id bigint generated always as identity primary key,
 k text not null,
 created_at timestamptz not null default now());
create index on public.rate_limits(k, created_at);
