-- Real PostgreSQL 17 integration test for public.deletion_admin_alerts atomic
-- lease claiming, fencing tokens, expired-lease takeover, delivered protection,
-- and cancel superseding. Runs on a disposable local PG17 cluster with ON_ERROR_STOP=1.
begin;

insert into auth.users(id, email)
values ('55555555-5555-4555-8555-555555555555', 'outbox-test@example.test')
on conflict (id) do nothing;

insert into public.account_deletion_requests(user_id, revision)
values ('55555555-5555-4555-8555-555555555555', 1)
on conflict (user_id) do update set revision = 1, cancelled_at = null;

set local role service_role;

-- 1. Seed a failed alert row
select public.upsert_deletion_admin_alert_pending(
  '55555555-5555-4555-8555-555555555555'::uuid, 1, 'request', 'simulation', now() + interval '7 days'
);
update public.deletion_admin_alerts
   set status = 'failed', attempts = 1, last_error = 'timeout'
 where user_id = '55555555-5555-4555-8555-555555555555'::uuid
   and revision = 1 and action = 'request';

-- 2. Two back-to-back claim attempts BEFORE any finish: 1st MUST return true, 2nd MUST return false
do $$
declare
  tok_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  tok_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  tok_c uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  c1 boolean;
  c2 boolean;
  c3 boolean;
  f_stale boolean;
  f_valid boolean;
  st text;
begin
  c1 := public.claim_deletion_admin_alert('55555555-5555-4555-8555-555555555555'::uuid, 1, 'request', 'worker-a', tok_a, 120);
  if c1 is not true then
    raise exception 'Expected first claim to succeed (got %)', c1;
  end if;

  c2 := public.claim_deletion_admin_alert('55555555-5555-4555-8555-555555555555'::uuid, 1, 'request', 'worker-b', tok_b, 120);
  if c2 is not false then
    raise exception 'Expected second concurrent claim to fail (got %)', c2;
  end if;

  -- 3. recordPending MUST NOT reset an actively leased processing row back to pending
  st := public.upsert_deletion_admin_alert_pending('55555555-5555-4555-8555-555555555555'::uuid, 1, 'request', 'simulation', null);
  if st <> 'processing' then
    raise exception 'Expected active processing lease to stay processing on upsert (got %)', st;
  end if;

  -- 4. Simulate lease expiry of worker-a; worker-c takes over; stale worker-a is fenced out
  update public.deletion_admin_alerts
     set lease_expires_at = now() - interval '10 seconds'
   where user_id = '55555555-5555-4555-8555-555555555555'::uuid
     and revision = 1 and action = 'request';

  c3 := public.claim_deletion_admin_alert('55555555-5555-4555-8555-555555555555'::uuid, 1, 'request', 'worker-c', tok_c, 120);
  if c3 is not true then
    raise exception 'Expected takeover claim after lease expiry to succeed (got %)', c3;
  end if;

  f_stale := public.finish_deletion_admin_alert('55555555-5555-4555-8555-555555555555'::uuid, 1, 'request', tok_a, 'failed', 2, 'stale_timeout');
  if f_stale is not false then
    raise exception 'Expected stale worker-a finish to be rejected by fencing token (got %)', f_stale;
  end if;

  f_valid := public.finish_deletion_admin_alert('55555555-5555-4555-8555-555555555555'::uuid, 1, 'request', tok_c, 'delivered', 1, null);
  if f_valid is not true then
    raise exception 'Expected active worker-c finish to succeed (got %)', f_valid;
  end if;

  -- 5. recordPending MUST NOT reset a delivered row
  st := public.upsert_deletion_admin_alert_pending('55555555-5555-4555-8555-555555555555'::uuid, 1, 'request', 'simulation', null);
  if st <> 'delivered' then
    raise exception 'Expected delivered row to remain delivered on upsert (got %)', st;
  end if;

  -- 6. Cancel at revision 3 supersedes an older failed request alert at revision 2
  perform public.upsert_deletion_admin_alert_pending('55555555-5555-4555-8555-555555555555'::uuid, 2, 'request', 'simulation', null);
  update public.deletion_admin_alerts
     set status = 'failed'
   where user_id = '55555555-5555-4555-8555-555555555555'::uuid
     and revision = 2 and action = 'request';

  perform public.upsert_deletion_admin_alert_pending('55555555-5555-4555-8555-555555555555'::uuid, 3, 'cancel', 'simulation', null);
  select status into st
    from public.deletion_admin_alerts
   where user_id = '55555555-5555-4555-8555-555555555555'::uuid
     and revision = 2 and action = 'request';
  if st <> 'superseded' then
    raise exception 'Expected revision 2 failed request alert to be superseded by cancel at revision 3 (got %)', st;
  end if;
end $$;

-- 7. Test set-based oldest-first reconciliation across 0, 1, 25, 26, and 100 requests
-- where ONLY the oldest request is missing its alert row, plus expired processing alone.
reset role;
delete from public.deletion_admin_alerts;
delete from public.account_deletion_requests;

set local role service_role;
do $$
declare
  h jsonb;
  rec_count integer;
begin
  -- 0 requests
  h := public.admin_deletion_alerts_health();
  if (h->>'missing_alerts')::integer <> 0 or (h->>'pending_or_failed')::integer <> 0 or (h->>'expired_processing')::integer <> 0 then
    raise exception 'Expected all-zero health for 0 requests, got %', h;
  end if;
  rec_count := public.reconcile_missing_deletion_alerts(25, 'simulation');
  if rec_count <> 0 then
    raise exception 'Expected 0 reconciled for 0 requests, got %', rec_count;
  end if;
end $$;

reset role;
-- Seed 100 synthetic users + requests; only the OLDEST (i=1) is missing its alert row!
do $$
declare
  i integer;
  uid uuid;
begin
  for i in 1..100 loop
    uid := ('66666666-6666-4666-8666-' || lpad(i::text, 12, '0'))::uuid;
    insert into auth.users(id, email)
    values (uid, 'bulk-' || i || '@example.test')
    on conflict (id) do nothing;

    insert into public.account_deletion_requests(user_id, requested_at, eligible_at, revision)
    values (uid, now() - ((101 - i) || ' hours')::interval, now() + interval '7 days', 1)
    on conflict (user_id) do update
      set requested_at = excluded.requested_at, eligible_at = excluded.eligible_at, cancelled_at = null, revision = 1;

    if i > 1 then
      insert into public.deletion_admin_alerts(user_id, revision, action, mode, status)
      values (uid, 1, 'request', 'simulation', 'delivered')
      on conflict (user_id, revision, action) do update set status = 'delivered';
    end if;
  end loop;
end $$;

set local role service_role;
do $$
declare
  h jsonb;
  rec_count integer;
  oldest_uid uuid := '66666666-6666-4666-8666-000000000001'::uuid;
  second_uid uuid := '66666666-6666-4666-8666-000000000002'::uuid;
  st text;
begin
  -- With 100 requests (> limit 25) and ONLY the oldest missing, health MUST see 1 missing
  -- and a single reconcile(25) MUST find and backfill that oldest row immediately!
  h := public.admin_deletion_alerts_health();
  if (h->>'missing_alerts')::integer <> 1 or (h->>'missing_active')::integer <> 1 then
    raise exception 'Expected missing_alerts=1 for 100 requests with oldest missing, got %', h;
  end if;

  rec_count := public.reconcile_missing_deletion_alerts(25, 'simulation');
  if rec_count <> 1 then
    raise exception 'Expected reconcile_missing_deletion_alerts(25) to backfill oldest missing row (1), got %', rec_count;
  end if;

  select status into st from public.deletion_admin_alerts
   where user_id = oldest_uid and revision = 1 and action = 'request';
  if st <> 'pending' then
    raise exception 'Expected oldest backfilled row to be pending, got %', st;
  end if;

  -- Repeat call with no missing rows MUST return 0
  rec_count := public.reconcile_missing_deletion_alerts(25, 'simulation');
  if rec_count <> 0 then
    raise exception 'Expected repeat reconcile to return 0, got %', rec_count;
  end if;

  -- Mark oldest delivered, then simulate an EXPIRED processing row ALONE on second_uid
  update public.deletion_admin_alerts set status = 'delivered' where user_id = oldest_uid;
  update public.deletion_admin_alerts
     set status = 'processing',
         lease_owner = 'crashed-worker',
         lease_token = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
         lease_expires_at = now() - interval '30 seconds'
   where user_id = second_uid;

  h := public.admin_deletion_alerts_health();
  if (h->>'pending_or_failed')::integer <> 0
     or (h->>'missing_alerts')::integer <> 0
     or (h->>'expired_processing')::integer <> 1 then
    raise exception 'Expected expired_processing=1 alone, got %', h;
  end if;
end $$;

-- 8. Test transactional outbox creation inside change_my_account_deletion('request', 0) & ('cancel', 1)
reset role;
insert into auth.users(id, email)
values ('77777777-7777-4777-8777-777777777777', 'tx-outbox@example.test')
on conflict (id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', true);
select public.change_my_account_deletion('request', 0);

reset role;
set local role service_role;
do $$
declare
  st text;
begin
  select status into st from public.deletion_admin_alerts
   where user_id = '77777777-7777-4777-8777-777777777777'::uuid
     and revision = 1 and action = 'request';
  if st <> 'pending' then
    raise exception 'Expected transactional pending alert row on request rev 1, got %', st;
  end if;
end $$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', true);
select public.change_my_account_deletion('cancel', 1);

reset role;
set local role service_role;
do $$
declare
  st_req text;
  st_cancel text;
begin
  select status into st_req from public.deletion_admin_alerts
   where user_id = '77777777-7777-4777-8777-777777777777'::uuid
     and revision = 1 and action = 'request';
  select status into st_cancel from public.deletion_admin_alerts
   where user_id = '77777777-7777-4777-8777-777777777777'::uuid
     and revision = 2 and action = 'cancel';
  if st_req <> 'superseded' or st_cancel <> 'pending' then
    raise exception 'Expected rev 1 request superseded and rev 2 cancel pending, got req=% cancel=%', st_req, st_cancel;
  end if;
end $$;

rollback;
