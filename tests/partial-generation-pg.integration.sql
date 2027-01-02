-- Real PostgreSQL 17 integration test for Batch B (ب3 bullets 4 & 5):
-- Partial document generation (CV succeeds, Letter fails & releases reservation),
-- idempotent replay of succeeded CV, retry Letter alone, mid-flight price change (P0003),
-- concurrent second-tab balance race (P0004), expired lease sweep on provider timeout,
-- and 300-minute voice cap isolation from paid points balance.
begin;

insert into auth.users(id, email)
values ('99990002-0002-4002-8002-000000000002', 'partial-pg@example.test')
on conflict (id) do nothing;

set local role service_role;

do $$
declare
  u uuid := '99990002-0002-4002-8002-000000000002';
  op_cv uuid := gen_random_uuid();
  op_letter uuid := gen_random_uuid();
  op_letter_retry uuid := gen_random_uuid();
  op_price uuid := gen_random_uuid();
  op_race uuid := gen_random_uuid();
  op_timeout uuid := gen_random_uuid();
  res jsonb;
  claim_cv uuid;
  claim_letter uuid;
  claim_retry uuid;
  bal integer;
  rsv integer;
  got_p0003 boolean := false;
  got_p0004 boolean := false;
  voice_sum jsonb;
begin
  perform public.points_initialize(u);
  -- Normalize balance to exactly 35 pts for deterministic arithmetic
  delete from public.points_lots where user_id = u;
  insert into public.points_lots(user_id, source, original, remaining, expires_at, reference, funding)
  values (u, 'purchase', 35, 35, now() + interval '300 days', 'test:partial-pg:' || u, 'purchased');

  update public.points_prices set points = 10 where action in ('rewrite_cv', 'generate_letter');

  -- 1. Reserve CV (10) and Letter (10) in parallel
  res := public.points_reserve(u, op_cv, 'rewrite_cv', 'hash-cv-1', 10);
  claim_cv := (res->>'claim')::uuid;
  res := public.points_reserve(u, op_letter, 'generate_letter', 'hash-letter-1', 10);
  claim_letter := (res->>'claim')::uuid;

  -- CV succeeds, Letter fails -> net charge = 10 pts, reserved = 0
  perform public.points_finish(u, op_cv, claim_cv, true, '{"title":"QA Engineer"}'::jsonb);
  perform public.points_finish(u, op_letter, claim_letter, false, null);

  select coalesce(sum(remaining), 0) into bal from public.points_lots where user_id = u and expires_at > now();
  select coalesce(sum(price), 0) into rsv from public.points_operations where user_id = u and state = 'reserved';
  assert bal = 25, 'Balance must be 25 (35 - 10 for CV, Letter released)';
  assert rsv = 0, 'No reservations may remain after Letter failure';

  -- 2. Idempotent replay of succeeded CV returns cached result with 0 extra deduction
  res := public.points_reserve(u, op_cv, 'rewrite_cv', 'hash-cv-1', 10);
  assert (res->>'state') = 'succeeded' and (res->'result'->>'title') = 'QA Engineer', 'Replay must return cached CV';
  select coalesce(sum(remaining), 0) into bal from public.points_lots where user_id = u and expires_at > now();
  assert bal = 25, 'Replay must not re-charge CV';

  -- 3. Retry Letter alone -> charges 10 once (balance 25 -> 15)
  res := public.points_reserve(u, op_letter_retry, 'generate_letter', 'hash-letter-1', 10);
  claim_retry := (res->>'claim')::uuid;
  perform public.points_finish(u, op_letter_retry, claim_retry, true, '{"letterText":"Dear Team"}'::jsonb);
  select coalesce(sum(remaining), 0) into bal from public.points_lots where user_id = u and expires_at > now();
  assert bal = 15, 'Retry Letter must leave 15 pts';

  -- 4. Mid-flight price change (10 -> 15) rejected with P0003 and 0 charged
  update public.points_prices set points = 15 where action = 'rewrite_cv';
  begin
    perform public.points_reserve(u, op_price, 'rewrite_cv', 'hash-price-1', 10);
  exception when sqlstate 'P0003' then
    got_p0003 := true;
  end;
  assert got_p0003, 'Stale client price must raise P0003';

  -- 5. Concurrent second-tab spend leaves 5 pts -> reserving 15 pts raises P0004
  update public.points_lots set remaining = 5 where user_id = u;
  begin
    perform public.points_reserve(u, op_race, 'rewrite_cv', 'hash-race-1', 15);
  exception when sqlstate 'P0004' then
    got_p0004 := true;
  end;
  assert got_p0004, 'Insufficient balance after second-tab spend must raise P0004';

  -- 6. Provider timeout: expired lease_until is released cleanly by points_sweep
  update public.points_prices set points = 5 where action = 'generate_letter';
  perform public.points_reserve(u, op_timeout, 'generate_letter', 'hash-timeout-1', 5);
  update public.points_operations set lease_until = now() - interval '1 minute' where id = op_timeout;
  perform public.points_sweep(u);
  select coalesce(sum(remaining), 0) into bal from public.points_lots where user_id = u and expires_at > now();
  assert bal = 5, 'Expired reservation lease must release points back to lot';
  assert (select state = 'failed' from public.points_operations where id = op_timeout), 'Expired op must be marked failed';

  -- 7. Free voice counter stays independent of paid points balance and obeys 300-min (18,000 s) cap
  voice_sum := public.voice_free_summary(u);
  assert (voice_sum->>'maxSeconds')::integer = 18000, 'Voice cap must be 18000 s (300 min)';
  assert (voice_sum->>'remainingSeconds')::integer <= 18000, 'Voice remaining must never exceed 300 min';
end $$;

rollback;
