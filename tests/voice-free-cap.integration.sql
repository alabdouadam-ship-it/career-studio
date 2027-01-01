-- Real PostgreSQL 17 integration test for the 300-minute (18,000 s) cap in
-- public.voice_free_summary(p_user). Runs on a disposable local PG17 cluster.
begin;

insert into auth.users(id, email)
values ('77777777-7777-4777-8777-777777777777', 'voice-cap-test@example.test')
on conflict (id) do nothing;

insert into auth.users(id, email)
values ('88888888-8888-4888-8888-888888888888', 'voice-carry-test@example.test')
on conflict (id) do nothing;

insert into public.points_accounts(user_id)
values
  ('77777777-7777-4777-8777-777777777777'),
  ('88888888-8888-4888-8888-888888888888')
on conflict (user_id) do nothing;

set local role service_role;

do $$
declare
  u1 uuid := '77777777-7777-4777-8777-777777777777';
  u2 uuid := '88888888-8888-4888-8888-888888888888';
  s jsonb;
  t0 timestamptz := now() - interval '10 hours';
begin
  -- 1. Fresh user starts with 120 min (7,200 s) welcome and 300 min (18,000 s) max.
  s := public.voice_free_summary(u1);
  if (s->>'remainingSeconds')::integer <> 7200 or (s->>'totalSeconds')::integer <> 7200 or (s->>'maxSeconds')::integer <> 18000 then
    raise exception 'Expected fresh user 7200/7200/18000, got %', s;
  end if;

  -- 2. Odd-point carry: two 5-pt ops grant +2 min then +3 min (= +5 min total).
  insert into public.points_operations(id, user_id, action, request_hash, price, state, created_at)
  values
    (gen_random_uuid(), u2, 'structure_experience', 'h1', 5, 'succeeded', t0 + interval '1 minute');
  s := public.voice_free_summary(u2);
  if (s->>'remainingSeconds')::integer <> 7320 then
    raise exception 'Expected 7320 after first 5-pt op, got %', s;
  end if;

  insert into public.points_operations(id, user_id, action, request_hash, price, state, created_at)
  values
    (gen_random_uuid(), u2, 'structure_experience', 'h2', 5, 'succeeded', t0 + interval '2 minutes');
  s := public.voice_free_summary(u2);
  if (s->>'remainingSeconds')::integer <> 7500 then
    raise exception 'Expected 7500 after second 5-pt op, got %', s;
  end if;

  -- 3. Exact user scenario: bring u1 to 299 min (120 + 179 = 299 min via 358 pts),
  -- then spend 10 pts (+5 min -> 304 min) => clamped cleanly to 300 min (18,000 s).
  insert into public.points_operations(id, user_id, action, request_hash, price, state, created_at)
  values
    (gen_random_uuid(), u1, 'rewrite_cv', 'c1', 358, 'succeeded', t0 + interval '1 minute');
  s := public.voice_free_summary(u1);
  if (s->>'remainingSeconds')::integer <> 17940 then
    raise exception 'Expected 17940 (299 min), got %', s;
  end if;

  insert into public.points_operations(id, user_id, action, request_hash, price, state, created_at)
  values
    (gen_random_uuid(), u1, 'analyze_job', 'c2', 10, 'succeeded', t0 + interval '2 minutes');
  s := public.voice_free_summary(u1);
  if (s->>'remainingSeconds')::integer <> 18000 or (s->>'totalSeconds')::integer <> 18000 then
    raise exception 'Expected clamp to 18000/18000 after 299+5=304, got %', s;
  end if;

  -- 4. Spending another 100 pts while at 300 min adds 0 minutes (no hidden overflow).
  insert into public.points_operations(id, user_id, action, request_hash, price, state, created_at)
  values
    (gen_random_uuid(), u1, 'generate_letter', 'c3', 100, 'succeeded', t0 + interval '3 minutes');
  s := public.voice_free_summary(u1);
  if (s->>'remainingSeconds')::integer <> 18000 then
    raise exception 'Expected balance to stay 18000 at cap, got %', s;
  end if;

  -- 5. Using 5 min (300 s) of free voice drops balance cleanly from 18,000 -> 17,700 (295 min).
  insert into public.voice_usage(user_id, seconds, release_key, billed_free, created_at)
  values (u1, 300, gen_random_uuid(), true, t0 + interval '4 minutes');
  s := public.voice_free_summary(u1);
  if (s->>'remainingSeconds')::integer <> 17700 then
    raise exception 'Expected 17700 (295 min) after 5 min use (no hidden overflow), got %', s;
  end if;

  -- 6. Paid transcribe op does NOT grant free voice minutes.
  insert into public.points_operations(id, user_id, action, request_hash, price, state, created_at)
  values
    (gen_random_uuid(), u1, 'transcribe', 'c4', 10, 'succeeded', t0 + interval '5 minutes');
  s := public.voice_free_summary(u1);
  if (s->>'remainingSeconds')::integer <> 17700 then
    raise exception 'Expected transcribe op not to grant minutes, got %', s;
  end if;

  -- 7. Subsequent 10-pt non-transcribe op refills 295 -> 300 min (18,000 s).
  insert into public.points_operations(id, user_id, action, request_hash, price, state, created_at)
  values
    (gen_random_uuid(), u1, 'rewrite_cv', 'c5', 10, 'succeeded', t0 + interval '6 minutes');
  s := public.voice_free_summary(u1);
  if (s->>'remainingSeconds')::integer <> 18000 then
    raise exception 'Expected refill back to 18000 (300 min), got %', s;
  end if;
end $$;

rollback;
