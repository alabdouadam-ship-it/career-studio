-- Free voice minutes quota:
-- - Every account starts with 30 free minutes (1,800 seconds) to build their profile by voice.
-- - Every purchased points lot adds 1 free voice minute per 10 purchased points (floor(original / 10) * 60 s).
-- - While free voice seconds remain, voice transcription consumes free seconds at 0 points.
-- - Once exhausted, transcription falls back to the standard points price (5 points).
-- Additive only: existing voice_usage rows remain billed_free = false so existing users receive their full allowance.

alter table public.voice_usage
  add column if not exists billed_free boolean not null default false;

-- Keep release_key hidden from authenticated users while allowing them to inspect billed_free.
revoke select on public.voice_usage from authenticated;
grant select (id, user_id, seconds, created_at, billed_free) on public.voice_usage to authenticated;

create or replace function public.voice_free_summary(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  welcome_seconds integer := 1800;
  purchased_points integer;
  purchased_seconds integer;
  total_seconds integer;
  used_seconds integer;
  remaining_seconds integer;
begin
  select coalesce(sum(original), 0)::integer
    into purchased_points
    from public.points_lots
    where user_id = p_user and funding = 'purchased';

  purchased_seconds := (purchased_points / 10) * 60;
  total_seconds := welcome_seconds + purchased_seconds;

  select coalesce(sum(seconds), 0)::integer
    into used_seconds
    from public.voice_usage
    where user_id = p_user and billed_free = true;

  remaining_seconds := greatest(0, total_seconds - used_seconds);

  return jsonb_build_object(
    'welcomeSeconds', welcome_seconds,
    'purchasedSeconds', purchased_seconds,
    'totalSeconds', total_seconds,
    'usedSeconds', used_seconds,
    'remainingSeconds', remaining_seconds,
    'pointsPerMinute', 10
  );
end;
$$;

revoke all on function public.voice_free_summary(uuid) from public, anon, authenticated;
grant execute on function public.voice_free_summary(uuid) to service_role;

create or replace function public.points_wallet(p_user uuid, p_before bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.points_sweep(p_user);
  return jsonb_build_object(
    'balance', (select coalesce(sum(remaining), 0) from public.points_lots where user_id = p_user and expires_at > now()),
    'reserved', (select coalesce(sum(price), 0) from public.points_operations where user_id = p_user and state = 'reserved'),
    'welcomeSeen', (select welcome_seen from public.points_accounts where user_id = p_user),
    'welcomePoints', (select coalesce(sum(original), 0) from public.points_lots where user_id = p_user and source = 'welcome'),
    'voiceFree', public.voice_free_summary(p_user),
    'lots', coalesce((select jsonb_agg(x order by x.expires_at) from (select id, source, original, remaining, created_at, expires_at from public.points_lots where user_id = p_user and expires_at > now() and remaining > 0) x), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(x order by x.id desc) from (select * from public.points_ledger where user_id = p_user and (p_before is null or id < p_before) order by id desc limit 50) x), '[]'::jsonb),
    'prices', (select jsonb_object_agg(action, points) from public.points_prices),
    'packs', (select jsonb_agg(x order by x.points) from (select * from public.points_packs where active) x),
    'policy', (select to_jsonb(p) from public.points_policy p where id)
  );
end;
$$;

revoke all on function public.points_wallet(uuid, bigint) from public, anon, authenticated;
grant execute on function public.points_wallet(uuid, bigint) to service_role;

-- Replace the 2-arg function with a backwards-compatible 3-arg function (default require_free = false)
-- so PostgREST resolves both 2-arg and 3-arg RPC calls unambiguously while preserving the
-- /rpc/reserve_voice_seconds account_access guard.
drop function if exists public.reserve_voice_seconds(integer, integer);

create function public.reserve_voice_seconds(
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
  claim_id bigint;
  claim_key uuid := gen_random_uuid();
begin
  if uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if requested is null or requested < 1 or requested > 3600 or daily_limit is null or daily_limit < 1 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  -- One claim at a time per user, so parallel requests cannot pass either limit together.
  perform pg_advisory_xact_lock(hashtextextended('voice_usage:' || uid::text, 0));
  select coalesce(sum(seconds), 0) into used
    from public.voice_usage
    where user_id = uid and created_at > now() - interval '24 hours';
  if used + requested > daily_limit then
    raise exception 'Voice limit reached' using errcode = 'CS429';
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
