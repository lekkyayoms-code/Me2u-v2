-- ME2U migration 8 test script. Run in the SQL editor of a STAGING project, AFTER sql/1..8.
-- Every block runs inside a transaction that is ROLLED BACK, so no data persists. Each block raises an exception
-- if an expectation fails and prints NOTICE 'PASS ...' otherwise.
-- STATUS: written but NOT EXECUTED by the author (no Postgres available). See STAGE-2-TESTING-REPORT.md.

-- Helper: create 3 throwaway users inside the transaction (handle_new_user creates their profiles).
-- ---------------------------------------------------------------------------------------------------
begin;
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); r jsonb; i int; n int;
        k1 text := repeat('A', 87); s1 text := repeat('B', 22); k2 text := repeat('C', 87); s2 text := repeat('D', 22);
        ep text;
begin
  insert into auth.users(id, email) values (a, a || '@t.invalid'), (b, b || '@t.invalid');

  -- T1 registration + preference row
  r := public.register_push_subscription(a, 'https://fcm.googleapis.com/fcm/send/test-1-aaaaaaaaaaaa', k1, s1, 'ua', 5);
  assert (r->>'ok')::boolean, 'T1 register failed';
  assert exists (select 1 from public.notification_preferences where user_id = a), 'T1 prefs row missing';
  raise notice 'PASS T1 register';

  -- T2 re-registering the same endpoint is idempotent (no duplicate row)
  r := public.register_push_subscription(a, 'https://fcm.googleapis.com/fcm/send/test-1-aaaaaaaaaaaa', k1, s1, 'ua', 5);
  select count(*) into n from public.push_subscriptions where user_id = a; assert n = 1, 'T2 duplicate row';
  raise notice 'PASS T2 idempotent';

  -- T3 device cap: register 7 devices with cap 5 -> exactly 5 remain, newest kept
  for i in 2..7 loop
    ep := 'https://fcm.googleapis.com/fcm/send/test-' || i || '-aaaaaaaaaaaa';
    perform public.register_push_subscription(a, ep, k1, s1, 'ua', 5);
    perform pg_sleep(0.01);
  end loop;
  select count(*) into n from public.push_subscriptions where user_id = a; assert n = 5, 'T3 cap exceeded: ' || n;
  assert not exists (select 1 from public.push_subscriptions where endpoint like '%test-1-aaaa%'), 'T3 oldest not evicted';
  assert exists (select 1 from public.push_subscriptions where endpoint like '%test-7-aaaa%'), 'T3 newest missing';
  raise notice 'PASS T3 device cap';

  -- T4 cross-user takeover with WRONG keys is refused and changes nothing
  r := public.register_push_subscription(b, 'https://fcm.googleapis.com/fcm/send/test-7-aaaaaaaaaaaa', k2, s2, 'evil', 5);
  assert (r->>'ok')::boolean = false and r->>'reason' = 'ownership', 'T4 takeover allowed';
  assert (select user_id from public.push_subscriptions where endpoint like '%test-7-aaaa%') = a, 'T4 owner changed';
  raise notice 'PASS T4 ownership check';

  -- T5 same browser, second account, SAME keys: allowed and re-assigned
  r := public.register_push_subscription(b, 'https://fcm.googleapis.com/fcm/send/test-7-aaaaaaaaaaaa', k1, s1, 'ua', 5);
  assert (r->>'ok')::boolean and (r->>'reassigned')::boolean, 'T5 reassign failed';
  assert (select user_id from public.push_subscriptions where endpoint like '%test-7-aaaa%') = b, 'T5 owner not changed';
  raise notice 'PASS T5 legitimate reassign';

  -- T6 constraints: http endpoint, short keys rejected
  begin perform public.register_push_subscription(a, 'http://fcm.googleapis.com/x-aaaaaaaaaaaaaaaaaaa', k1, s1, 'ua', 5); assert false, 'T6 http accepted';
  exception when check_violation then null; end;
  begin perform public.register_push_subscription(a, 'https://fcm.googleapis.com/short-key-aaaaaaaaaaaa', 'short', s1, 'ua', 5); assert false, 'T6 short key accepted';
  exception when check_violation then null; end;
  raise notice 'PASS T6 constraints';

  -- T7 test-notification limit: 3 allowed then refused
  assert public.consume_push_test_limit(a) and public.consume_push_test_limit(a) and public.consume_push_test_limit(a), 'T7 first three refused';
  assert not public.consume_push_test_limit(a), 'T7 4th not refused';
  assert public.consume_push_test_limit(b), 'T7 other user affected';
  raise notice 'PASS T7 test rate limit';

  -- T8 job lock
  assert public.acquire_job_lock('push-dispatch', 'owner-0001', 30), 'T8 acquire';
  assert not public.acquire_job_lock('push-dispatch', 'owner-0002', 30), 'T8 second owner got lock';
  assert public.renew_job_lock('push-dispatch', 'owner-0001', 30), 'T8 renew';
  assert not public.renew_job_lock('push-dispatch', 'owner-0002', 30), 'T8 stranger renewed';
  assert not public.release_job_lock('push-dispatch', 'owner-0002'), 'T8 stranger released';
  assert public.release_job_lock('push-dispatch', 'owner-0001'), 'T8 release';
  assert public.acquire_job_lock('push-dispatch', 'owner-0002', 30), 'T8 not acquirable after release';
  update public.job_locks set locked_until = now() - interval '1 second' where name = 'push-dispatch';   -- simulate crash
  assert not public.renew_job_lock('push-dispatch', 'owner-0002', 30), 'T8 expired lock renewed';
  assert public.acquire_job_lock('push-dispatch', 'owner-0003', 30), 'T8 expired lock not taken over';
  raise notice 'PASS T8 job lock';

  -- T9 retry state machine
  insert into public.notifications(id, user_id, kind, title, body, url) values
    ('00000000-0000-0000-0000-0000000000a1', a, 'badge', 't', 'b', '/dashboard.html#rewards'),
    ('00000000-0000-0000-0000-0000000000a2', a, 'badge', 't', 'b', '/dashboard.html#rewards');
  select count(*) into n from public.claim_notifications_for_push('worker-0001', 10, 60); assert n = 2, 'T9 claim count ' || n;
  select count(*) into n from public.claim_notifications_for_push('worker-0002', 10, 60); assert n = 0, 'T9 duplicate claim ' || n;
  assert not public.complete_notification_push('00000000-0000-0000-0000-0000000000a1', 'worker-0002', 'sent'), 'T9 stranger completed';
  assert public.complete_notification_push('00000000-0000-0000-0000-0000000000a1', 'worker-0001', 'sent'), 'T9 complete sent';
  assert (select pushed_at is not null from public.notifications where id = '00000000-0000-0000-0000-0000000000a1'), 'T9 pushed_at not set';
  assert public.complete_notification_push('00000000-0000-0000-0000-0000000000a2', 'worker-0001', 'retry', 'boom', 3), 'T9 retry';
  assert (select pushed_at is null and push_attempts = 1 and next_push_at > now() and push_failed_at is null from public.notifications where id = '00000000-0000-0000-0000-0000000000a2'), 'T9 retry state wrong';
  select count(*) into n from public.claim_notifications_for_push('worker-0003', 10, 60); assert n = 0, 'T9 reclaimed before backoff';
  update public.notifications set next_push_at = now() - interval '1 second' where id = '00000000-0000-0000-0000-0000000000a2';
  select count(*) into n from public.claim_notifications_for_push('worker-0003', 10, 60); assert n = 1, 'T9 not reclaimed after backoff';
  perform public.complete_notification_push('00000000-0000-0000-0000-0000000000a2', 'worker-0003', 'retry', 'boom', 3);
  update public.notifications set next_push_at = now() - interval '1 second' where id = '00000000-0000-0000-0000-0000000000a2';
  perform public.claim_notifications_for_push('worker-0004', 10, 60);
  perform public.complete_notification_push('00000000-0000-0000-0000-0000000000a2', 'worker-0004', 'retry', 'boom', 3);
  assert (select push_failed_at is not null and push_attempts = 3 from public.notifications where id = '00000000-0000-0000-0000-0000000000a2'), 'T9 not terminal after max attempts';
  select count(*) into n from public.claim_notifications_for_push('worker-0005', 10, 60); assert n = 0, 'T9 failed row reclaimed';
  raise notice 'PASS T9 claim / retry / terminal failure';

  -- T10 expired-subscription cleanup keeps healthy quiet devices (user a still holds test-3..test-6 after T3/T5)
  update public.push_subscriptions set failure_count = 5 where user_id = a and endpoint like '%test-3-aaaa%';
  update public.push_subscriptions set failure_count = 1, last_success_at = now() - interval '40 days' where user_id = a and endpoint like '%test-4-aaaa%';
  update public.push_subscriptions set failure_count = 0, last_success_at = null where user_id = a and endpoint like '%test-5-aaaa%';
  perform public.cleanup_push_infrastructure(5, 30);
  assert not exists (select 1 from public.push_subscriptions where endpoint like '%test-3-aaaa%'), 'T10 failing device kept';
  assert not exists (select 1 from public.push_subscriptions where endpoint like '%test-4-aaaa%'), 'T10 stale failing device kept';
  assert exists (select 1 from public.push_subscriptions where endpoint like '%test-5-aaaa%'), 'T10 healthy device removed';
  raise notice 'PASS T10 cleanup';

  -- T11 notification URL constraint
  begin insert into public.notifications(user_id, kind, title, url) values (a, 'system', 't', '//evil.example/x'); assert false, 'T11 // accepted';
  exception when check_violation then null; end;
  raise notice 'PASS T11 same-site url';
end $$;
rollback;

-- Role-level checks (run each statement separately; each must fail with "permission denied"):
--   set role authenticated; select public.register_push_subscription(gen_random_uuid(),'x','y','z');
--   set role anon;          select public.acquire_job_lock('x','yyyyyyyy',30);
--   set role authenticated; insert into public.push_subscriptions(user_id,endpoint,p256dh,auth) values (gen_random_uuid(),'https://x','a','b');
--   set role authenticated; select endpoint from public.push_subscriptions;        -- permission denied (column not granted)
--   set role authenticated; select p256dh from public.push_subscriptions;          -- permission denied
--   reset role;
-- Expected after migration 8: no policy named "profile avatar public read" on storage.objects; the avatar public URL still loads.
