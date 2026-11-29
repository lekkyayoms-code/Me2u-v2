-- Run each statement separately. Anon should get "permission denied".
set role anon;
select * from public.messages;
select * from public.profiles;
insert into public.messages(recipient_id, body) values (gen_random_uuid(), 'x');
reset role;
-- Public lookup works (0 rows for unknown slug):
select * from public.get_public_profile('doesnotexist');
-- RLS must be true for all 4 tables:
select relname, relrowsecurity from pg_class where relname in ('profiles','messages','reports','rate_limits');
