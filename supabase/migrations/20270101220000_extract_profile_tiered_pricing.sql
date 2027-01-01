-- Tiered free-then-paid pricing for profile-building actions:
-- 1) `extract_profile`: free (0 pts) up to 3/24h AND 15/30d, then 25 pts.
-- 2) `structure_experience`: free (0 pts) up to 30/30d, then 5 pts.
-- 3) `review_experience`: free (0 pts) up to 30/30d, then 3 pts.
-- 4) `regenerate_experience`: free (0 pts) for first 3 retries of the same experience, then 3 pts.
-- 5) `contextualize_transcript`: always free (0 pts).
-- Additive only (preserves 20270101210000_fair_pricing_and_voice_credits.sql).

update public.points_prices set points = 25 where action = 'extract_profile';
update public.points_prices set points = 5 where action = 'structure_experience';
update public.points_prices set points = 3 where action = 'review_experience';
update public.points_prices set points = 0 where action = 'contextualize_transcript';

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
  extract_day_count integer;
  extract_month_count integer;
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
    if p_action = 'extract_profile' then
      select
        count(*) filter (where created_at > now() - interval '24 hours')::integer,
        count(*)::integer
      into extract_day_count, extract_month_count
      from public.points_operations
      where user_id = p_user
        and action = 'extract_profile'
        and state = 'succeeded'
        and created_at > now() - interval '30 days';
      if extract_day_count < 3 and extract_month_count < 15 then
        price := 0;
      else
        select points into strict price from public.points_prices where action = 'extract_profile';
      end if;
    elsif p_action in ('structure_experience', 'review_experience') then
      select count(*)::integer
        into recent_count
        from public.points_operations
        where user_id = p_user
          and action = p_action
          and state = 'succeeded'
          and created_at > now() - interval '30 days';
      if recent_count < 30 then
        price := 0;
      else
        select points into strict price from public.points_prices where action = p_action;
      end if;
    elsif p_action = 'regenerate_experience' then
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
  extract_used_24h integer;
  extract_used_30d integer;
  structure_used integer;
  review_used integer;
begin
  perform public.points_sweep(p_user);

  select
    count(*) filter (where action = 'extract_profile' and created_at > now() - interval '24 hours')::integer,
    count(*) filter (where action = 'extract_profile')::integer,
    count(*) filter (where action = 'structure_experience')::integer,
    count(*) filter (where action = 'review_experience')::integer
  into extract_used_24h, extract_used_30d, structure_used, review_used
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
      'extractProfileUsed24h', extract_used_24h,
      'extractProfileLimit24h', 3,
      'extractProfileUsed30d', extract_used_30d,
      'extractProfileLimit30d', 15,
      'structureExperienceUsed30d', structure_used,
      'structureExperienceLimit30d', 30,
      'reviewExperienceUsed30d', review_used,
      'reviewExperienceLimit30d', 30,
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
