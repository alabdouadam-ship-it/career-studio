-- Cap accumulated free voice minutes at 300 minutes (18,000 seconds / 5 hours).
-- Welcome allowance stays 120 min (7,200 s) with no expiry, and every 2 points spent
-- on non-transcribe operations earns +1 free voice minute (+5 min per 10 points),
-- stopping cleanly at 300 minutes max (e.g. 299 min + 5 min = 304 -> clamped to 300 min).
-- Chronological replay ensures no hidden overflow accumulates above 300 min.
-- Additive / idempotent only.

create or replace function public.voice_free_summary(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  welcome_seconds integer := 7200;  -- 2 hours (120 minutes)
  max_seconds integer := 18000;     -- 5 hours (300 minutes) hard balance cap
  spent_points integer := 0;
  earned_seconds integer := 0;
  used_seconds integer := 0;
  balance_seconds integer := 7200;
  point_carry integer := 0;
  total_pts integer;
  add_seconds integer;
  total_seconds integer;
  remaining_seconds integer;
  paid_per_minute integer;
  has_purchase boolean;
  ev record;
begin
  select exists(
    select 1 from public.points_lots
    where user_id = p_user and funding = 'purchased'
  ) into has_purchase;

  for ev in
    select created_at as ev_at, 0 as ev_kind, id::text as ev_id, price as ev_val
      from public.points_operations
      where user_id = p_user
        and state = 'succeeded'
        and price > 0
        and action <> 'transcribe'
    union all
    select created_at as ev_at, 1 as ev_kind, id::text as ev_id, seconds as ev_val
      from public.voice_usage
      where user_id = p_user
        and billed_free = true
    order by ev_at asc, ev_kind asc, ev_id asc
  loop
    if ev.ev_kind = 0 then
      spent_points := spent_points + ev.ev_val;
      if balance_seconds >= max_seconds then
        point_carry := 0;
      else
        total_pts := point_carry + ev.ev_val;
        add_seconds := (total_pts / 2) * 60;
        point_carry := total_pts % 2;
        if balance_seconds + add_seconds >= max_seconds then
          earned_seconds := earned_seconds + (max_seconds - balance_seconds);
          balance_seconds := max_seconds;
          point_carry := 0;
        else
          earned_seconds := earned_seconds + add_seconds;
          balance_seconds := balance_seconds + add_seconds;
        end if;
      end if;
    else
      used_seconds := used_seconds + ev.ev_val;
      balance_seconds := greatest(0, balance_seconds - ev.ev_val);
    end if;
  end loop;

  remaining_seconds := balance_seconds;
  total_seconds := least(max_seconds, greatest(remaining_seconds, welcome_seconds + earned_seconds));

  select coalesce((select points from public.points_prices where action = 'transcribe'), 1)
    into paid_per_minute;

  return jsonb_build_object(
    'welcomeSeconds', welcome_seconds,
    'maxSeconds', max_seconds,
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
