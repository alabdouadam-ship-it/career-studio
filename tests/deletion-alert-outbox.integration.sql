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

rollback;
