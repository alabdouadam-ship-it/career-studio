-- Fair pricing & generous voice credits:
-- 1) Profile-building actions are FREE (0 points) with 30-day fair-use guards:
--    - extract_profile: 0 pts (max 3 succeeded / 30 days)
--    - structure_experience: 0 pts (max 20 succeeded / 30 days)
--    - review_experience: 0 pts (max 15 succeeded / 30 days)
--    - contextualize_transcript: 0 pts
-- 2) Experience regeneration (`regenerate_experience`):
--    - First 3 regenerations for the same experience text are FREE (0 pts).
--    - From the 4th regeneration onward: 3 points.
-- 3) Voice transcription (`transcribe`):
--    - Welcome allowance: 2 hours (120 minutes = 7,200 seconds) included on sign-up.
--    - Earned bonus: +5 free minutes per 10 points spent (+1 min per 2 points spent)
--      on non-transcribe succeeded operations.
--    - After free voice minutes are exhausted: 1 point per minute (ceil(seconds / 60), 1..5 min).
-- 4) Core paid deliverables remain unchanged:
--    analyze_job (10), rewrite_cv (10), generate_letter (10), prepare_interview (10), interview_report (5).

update public.points_prices set points = 0 where action in ('extract_profile', 'structure_experience', 'review_experience', 'contextualize_transcript');
update public.points_prices set points = 1 where action = 'transcribe';
update public.points_prices set points = 3 where action = 'regenerate_experience';

create or replace function public.voice_free_summary(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  welcome_seconds integer := 7200; -- 2 hours (120 minutes)
  spent_points integer;
  earned_seconds integer;
  total_seconds integer;
  used_seconds integer;
  remaining_seconds integer;
  paid_per_minute integer;
  has_purchase boolean;
begin
  select exists(
    select 1 from public.points_lots
    where user_id = p_user and funding = 'purchased'
  ) into has_purchase;

  select coalesce(sum(price), 0)::integer
    into spent_points
    from public.points_operations
    where user_id = p_user
      and state = 'succeeded'
      and price > 0
      and action <> 'transcribe';

  -- 5 free minutes per 10 points spent = 1 free minute per 2 points spent.
  earned_seconds := (spent_points / 2) * 60;
  total_seconds := welcome_seconds + earned_seconds;

  select coalesce(sum(seconds), 0)::integer
    into used_seconds
    from public.voice_usage
    where user_id = p_user and billed_free = true;

  remaining_seconds := greatest(0, total_seconds - used_seconds);

  select coalesce((select points from public.points_prices where action = 'transcribe'), 1)
    into paid_per_minute;

  return jsonb_build_object(
    'welcomeSeconds', welcome_seconds,
    'purchasedSeconds', earned_seconds,
    'earnedSeconds', earned_seconds,
    'spentPoints', spent_points,
    'totalSeconds', total_seconds,
    'usedSeconds', used_seconds,
    'remainingSeconds', remaining_seconds,
    'pointsPerMinute', 2,
    'paidPointsPerMinute', paid_per_minute,
    'hasPurchased', has_purchase,
    'dailyLimitSeconds', case when has_purchase then 7200 else 1800 end
  );
end;
$$;

revoke all on function public.voice_free_summary(uuid) from public, anon, authenticated;
grant execute on function public.voice_free_summary(uuid) to service_role;

-- Tiered daily voice transcription limit:
-- - Free voice minutes, no purchase yet: 30 min / 24h (1,800 s), detail 'free_daily_limit'.
-- - Free voice minutes, >=1 purchase: 2 h / 24h (7,200 s), detail 'paid_free_daily_limit'.
-- - Paid voice minutes (1 pt / min, require_free = false): 8 h / 24h (28,800 s) safety valve, detail 'paid_safety_limit'.
create or replace function public.reserve_voice_seconds(
  requested integer,
  daily_limit integer,
  require_free boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  used integer;
  remaining_free integer;
  use_free boolean;
  has_purchase boolean;
  effective_daily_limit integer;
  limit_detail text;
  claim_id bigint;
  claim_key uuid := gen_random_uuid();
begin
  if uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if requested is null or requested < 1 or requested > 3600 or daily_limit is null or daily_limit < 1 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  -- One claim at a time per user, so parallel requests cannot pass either limit together.
  perform pg_advisory_xact_lock(hashtextextended('voice_usage:' || uid::text, 0));

  select exists(
    select 1 from public.points_lots
    where user_id = uid and funding = 'purchased'
  ) into has_purchase;

  if not require_free then
    effective_daily_limit := 28800; -- 8 hours / 24h safety valve for paid transcription (1 pt / min)
    limit_detail := 'paid_safety_limit';
  elsif has_purchase then
    effective_daily_limit := greatest(daily_limit, 7200);
    limit_detail := 'paid_free_daily_limit';
  else
    effective_daily_limit := least(daily_limit, 1800);
    limit_detail := 'free_daily_limit';
  end if;

  select coalesce(sum(seconds), 0) into used
    from public.voice_usage
    where user_id = uid and created_at > now() - interval '24 hours';
  if used + requested > effective_daily_limit then
    raise exception 'Voice limit reached'
      using errcode = 'CS429',
            detail = limit_detail;
  end if;

  remaining_free := ((public.voice_free_summary(uid))->>'remainingSeconds')::integer;
  if require_free and remaining_free <= 0 then
    raise exception 'Free voice minutes exhausted' using errcode = 'CS402';
  end if;
  use_free := require_free and remaining_free > 0;

  insert into public.voice_usage (user_id, seconds, release_key, billed_free)
    values (uid, requested, claim_key, use_free)
    returning id into claim_id;

  return jsonb_build_object(
    'id', claim_id,
    'key', claim_key,
    'free', use_free,
    'remainingSeconds', greatest(0, remaining_free - case when use_free then requested else 0 end)
  );
end;
$$;

revoke all on function public.reserve_voice_seconds(integer, integer, boolean) from public, anon;
grant execute on function public.reserve_voice_seconds(integer, integer, boolean) to authenticated;

create or replace function public.points_finish(
  p_user uuid,
  p_id uuid,
  p_claim uuid,
  p_success boolean,
  p_result jsonb default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  op public.points_operations;
  allocation record;
begin
  perform pg_advisory_xact_lock(hashtextextended('points:' || p_user::text, 0));
  select * into op from public.points_operations where id = p_id and user_id = p_user for update;
  if not found or op.claim <> p_claim then raise exception 'Invalid operation claim'; end if;
  if op.state = 'succeeded' then return; end if;
  if op.state <> 'reserved' then
    if p_success then raise exception 'Operation no longer active'; end if;
    return;
  end if;
  if p_success then
    if p_result is null then raise exception 'A recoverable result is required'; end if;
    update public.points_operations set state = 'succeeded', result = p_result, updated_at = now() where id = p_id;
    if op.price > 0 then
      insert into public.points_ledger(user_id, kind, amount, description, operation_id)
      values (p_user, 'consumption', -op.price, op.action, p_id);
    end if;
  else
    for allocation in
      select a.*, l.expires_at
      from public.points_allocations a
      join public.points_lots l on l.id = a.lot_id
      where a.operation_id = p_id
    loop
      if allocation.expires_at > now() then
        update public.points_lots set remaining = remaining + allocation.points where id = allocation.lot_id;
      else
        insert into public.points_ledger(user_id, kind, amount, description, operation_id, lot_id)
        values (p_user, 'expiration', -allocation.points, 'expiration', p_id, allocation.lot_id);
      end if;
    end loop;
    update public.points_operations set state = 'failed', updated_at = now() where id = p_id;
    if op.price > 0 then
      insert into public.points_ledger(user_id, kind, amount, description, operation_id)
      values (p_user, 'released', 0, op.action, p_id);
    end if;
    delete from public.points_allocations where operation_id = p_id;
  end if;
end;
$$;

revoke all on function public.points_finish(uuid, uuid, uuid, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.points_finish(uuid, uuid, uuid, boolean, jsonb) to service_role;

drop function if exists public.points_reserve(uuid, uuid, text, text, integer);

create or replace function public.points_reserve(
  p_user uuid,
  p_id uuid,
  p_action text,
  p_hash text,
  p_price integer,
  p_units integer default 1
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  op public.points_operations;
  price integer;
  needed integer;
  amount integer;
  lot record;
  token uuid;
  recent_count integer;
  prior_regen_count integer;
begin
  if p_units is null or p_units not between 1 and 10 then
    raise exception 'Invalid units' using errcode = '22023';
  end if;
  perform public.points_sweep(p_user);
  select * into op from public.points_operations where id = p_id;
  if found then
    if op.user_id <> p_user or op.action <> p_action or op.request_hash <> p_hash then
      raise exception 'Operation conflict';
    end if;
    if op.state = 'succeeded' then
      if op.result is null then raise exception 'Result deleted' using errcode = 'P0005'; end if;
      return jsonb_build_object('state', 'succeeded', 'result', op.result);
    end if;
    if op.state = 'reserved' then raise exception 'Operation already running' using errcode = 'P0002'; end if;
    price := op.price;
  else
    -- 30-day fair-use anti-abuse guards on free profile-building actions.
    if p_action in ('extract_profile', 'structure_experience', 'review_experience') then
      select count(*)::integer
        into recent_count
        from public.points_operations
        where user_id = p_user
          and action = p_action
          and state = 'succeeded'
          and created_at > now() - interval '30 days';
      if (p_action = 'extract_profile' and recent_count >= 3)
         or (p_action = 'structure_experience' and recent_count >= 20)
         or (p_action = 'review_experience' and recent_count >= 15) then
        raise exception 'Fair-use limit reached' using errcode = 'P0006';
      end if;
    end if;

    if p_action = 'regenerate_experience' then
      select count(*)::integer
        into prior_regen_count
        from public.points_operations
        where user_id = p_user
          and action = 'regenerate_experience'
          and request_hash = p_hash
          and state = 'succeeded'
          and id <> p_id;
      if prior_regen_count < 3 then
        price := 0;
      else
        select points into strict price from public.points_prices where action = 'regenerate_experience';
      end if;
    elsif p_action = 'transcribe' then
      select points * p_units into strict price from public.points_prices where action = 'transcribe';
    else
      select points into strict price from public.points_prices where action = p_action;
    end if;
  end if;

  if price <> p_price then raise exception 'Price changed' using errcode = 'P0003'; end if;
  if price > 0 and (select coalesce(sum(remaining), 0) from public.points_lots where user_id = p_user and expires_at > now()) < price then
    raise exception 'Insufficient points' using errcode = 'P0004';
  end if;

  token := gen_random_uuid();
  insert into public.points_operations(id, user_id, action, request_hash, price, state, claim)
  values (p_id, p_user, p_action, p_hash, price, 'reserved', token)
  on conflict (id) do update
    set state = 'reserved', claim = token, lease_until = now() + interval '30 minutes', updated_at = now();

  needed := price;
  for lot in
    select * from public.points_lots
    where user_id = p_user and expires_at > now() and remaining > 0
    order by expires_at, created_at, id
    for update
  loop
    exit when needed = 0;
    amount := least(needed, lot.remaining);
    update public.points_lots set remaining = remaining - amount where id = lot.id;
    insert into public.points_allocations values (p_id, lot.id, amount);
    needed := needed - amount;
  end loop;

  return jsonb_build_object('state', 'reserved', 'claim', token);
end;
$$;

revoke all on function public.points_reserve(uuid, uuid, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.points_reserve(uuid, uuid, text, text, integer, integer) to service_role;

create or replace function public.points_wallet(p_user uuid, p_before bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  extract_used integer;
  structure_used integer;
  review_used integer;
begin
  perform public.points_sweep(p_user);

  select
    count(*) filter (where action = 'extract_profile')::integer,
    count(*) filter (where action = 'structure_experience')::integer,
    count(*) filter (where action = 'review_experience')::integer
  into extract_used, structure_used, review_used
  from public.points_operations
  where user_id = p_user
    and state = 'succeeded'
    and created_at > now() - interval '30 days'
    and action in ('extract_profile', 'structure_experience', 'review_experience');

  return jsonb_build_object(
    'balance', (select coalesce(sum(remaining), 0) from public.points_lots where user_id = p_user and expires_at > now()),
    'reserved', (select coalesce(sum(price), 0) from public.points_operations where user_id = p_user and state = 'reserved'),
    'welcomeSeen', (select welcome_seen from public.points_accounts where user_id = p_user),
    'welcomePoints', (select coalesce(sum(original), 0) from public.points_lots where user_id = p_user and source in ('welcome', 'welcome_promo')),
    'voiceFree', public.voice_free_summary(p_user),
    'fairUse', jsonb_build_object(
      'extractProfileUsed30d', extract_used,
      'extractProfileLimit30d', 3,
      'structureExperienceUsed30d', structure_used,
      'structureExperienceLimit30d', 20,
      'reviewExperienceUsed30d', review_used,
      'reviewExperienceLimit30d', 15,
      'freeRegenerationsPerExperience', 3
    ),
    'lots', coalesce((select jsonb_agg(x order by x.expires_at) from (select id, source, original, remaining, created_at, expires_at from public.points_lots where user_id = p_user and expires_at > now() and remaining > 0) x), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(x order by x.id desc) from (select * from public.points_ledger where user_id = p_user and (p_before is null or id < p_before) order by id desc limit 50) x), '[]'::jsonb),
    'prices', (select jsonb_object_agg(action, points) from public.points_prices),
    'packs', coalesce((select jsonb_agg(x order by x.sort_order, x.points) from (select * from public.points_packs where active) x), '[]'::jsonb),
    'policy', (select to_jsonb(p) from public.points_policy p where id)
  );
end;
$$;

revoke all on function public.points_wallet(uuid, bigint) from public, anon, authenticated;
grant execute on function public.points_wallet(uuid, bigint) to service_role;
