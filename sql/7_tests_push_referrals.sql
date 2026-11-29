-- Run each statement separately in the SQL editor of the STAGING project after sql/6_push_referrals.sql.
-- Expected results are in the comments.

-- 1) RLS is on for every new table (all rows must show true):
select relname, relrowsecurity from pg_class
where relname in ('app_settings','referrals','referral_tiers','user_badges','reward_catalog','profile_appearance','competitions','push_subscriptions','notification_preferences','notifications');

-- 2) Anonymous users can read nothing (every statement: permission denied):
set role anon;
select * from public.referrals;
select * from public.push_subscriptions;
select * from public.notifications;
select * from public.user_badges;
select public.get_leaderboard('all', 5);          -- permission denied
reset role;

-- 3) Anonymous users can still call the public profile lookup (0 rows for an unknown slug):
set role anon;
select * from public.get_public_profile('doesnotexist');
reset role;

-- 4) Authenticated users cannot write referral, badge or reward tables directly (permission denied):
set role authenticated;
insert into public.referrals(referrer_id, referred_id, code_used) values (gen_random_uuid(), gen_random_uuid(), 'X');
insert into public.user_badges(user_id, tier_key) values (gen_random_uuid(), 'champion');
insert into public.push_subscriptions(user_id, endpoint, p256dh, auth) values (gen_random_uuid(), 'https://fcm.googleapis.com/x', 'a', 'b');
update public.profiles set referral_code = 'HACKED12';   -- permission denied (column not granted)
reset role;

-- 5) Self-referral and duplicate attribution are impossible by constraint:
--    insert into public.referrals(referrer_id, referred_id, code_used) select id, id, 'X' from public.profiles limit 1;   -- violates referrals_no_self_referral (run as postgres)

-- 6) Tier catalogue matches the product definition (3 / 10 / 25 / 50):
select key, name, min_referrals from public.referral_tiers order by min_referrals;
