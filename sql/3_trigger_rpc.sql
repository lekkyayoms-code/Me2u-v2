create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare s text;
begin
 loop
  s := substr(md5(random()::text || clock_timestamp()::text), 1, 8);
  exit when not exists(select 1 from public.profiles where slug = s);
 end loop;
 insert into public.profiles(id, slug, display_name)
 values(new.id, s, coalesce(nullif(left(trim(new.raw_user_meta_data->>'display_name'), 40), ''), 'Me2U user'));
 return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
 for each row execute function public.handle_new_user();
create or replace function public.get_public_profile(p_slug text)
returns table(display_name text, prompt text, accepting boolean)
language sql stable security definer set search_path = public as $$
 select display_name, prompt, accepting from public.profiles where slug = lower(p_slug) limit 1 $$;
grant execute on function public.get_public_profile(text) to anon, authenticated;
