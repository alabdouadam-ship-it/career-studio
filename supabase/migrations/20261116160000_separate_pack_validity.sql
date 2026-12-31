-- Separate validity durations for free/welcome points (90 days) vs purchased point packs (365 days).
-- Additive only: preserves all existing lots and upgrades points_fulfill_stripe_purchase to use purchased_validity_days.

alter table public.points_policy
  add column if not exists purchased_validity_days integer not null default 365
    check (purchased_validity_days between 1 and 3650);

alter table public.points_packs
  add column if not exists validity_days integer
    check (validity_days is null or (validity_days between 1 and 3650));

update public.points_policy
  set validity_days = 90,
      purchased_validity_days = 365
  where id = true;

create or replace function public.points_fulfill_stripe_purchase(
  p_session_id text,
  p_payment_intent text,
  p_user uuid,
  p_pack_id text,
  p_points integer,
  p_amount_cents integer,
  p_currency text default 'usd',
  p_livemode boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.stripe_purchases;
  days integer;
  lot uuid;
  expiry timestamptz;
begin
  if p_session_id is null or length(trim(p_session_id)) < 5
     or p_user is null
     or p_pack_id is null or length(trim(p_pack_id)) < 1
     or p_points is null or p_points not between 1 and 1000000
     or p_amount_cents is null or p_amount_cents < 1 then
    raise exception 'Invalid Stripe purchase payload' using errcode = '22023';
  end if;

  -- Serialize concurrent webhook + return-URL confirm calls for the same session and user.
  perform pg_advisory_xact_lock(hashtextextended('stripe:' || p_session_id, 0));
  perform pg_advisory_xact_lock(hashtextextended('points:' || p_user::text, 0));

  select * into existing from public.stripe_purchases where session_id = p_session_id;
  if found then
    return jsonb_build_object(
      'alreadyFulfilled', true,
      'lotId', existing.lot_id,
      'points', existing.points
    );
  end if;

  perform public.points_initialize(p_user);
  select coalesce(
    (select pp.validity_days from public.points_packs pp where pp.id = trim(p_pack_id)),
    p.purchased_validity_days
  )
  into strict days
  from public.points_policy p
  where p.id = true;
  expiry := now() + make_interval(days => days);

  -- funding = 'purchased' automatically adds floor(p_points / 10) free voice minutes in voice_free_summary.
  insert into public.points_lots (user_id, source, original, remaining, expires_at, reference, funding)
  values (p_user, 'purchase', p_points, p_points, expiry, 'stripe:' || p_session_id, 'purchased')
  on conflict (reference) do nothing
  returning id into lot;

  if lot is null then
    select id into lot from public.points_lots where reference = 'stripe:' || p_session_id;
  else
    insert into public.points_ledger (user_id, kind, amount, description, lot_id)
    values (p_user, 'grant', p_points, 'purchase:' || trim(p_pack_id), lot);
  end if;

  insert into public.stripe_purchases (
    session_id, payment_intent_id, user_id, pack_id, points, amount_cents, currency, livemode, lot_id
  )
  values (
    p_session_id,
    coalesce(p_payment_intent, ''),
    p_user,
    trim(p_pack_id),
    p_points,
    p_amount_cents,
    lower(coalesce(nullif(trim(p_currency), ''), 'usd')),
    coalesce(p_livemode, false),
    lot
  )
  on conflict (session_id) do nothing;

  return jsonb_build_object(
    'alreadyFulfilled', false,
    'lotId', lot,
    'points', p_points,
    'expiresAt', expiry
  );
end;
$$;

revoke all on function public.points_fulfill_stripe_purchase(text, text, uuid, text, integer, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.points_fulfill_stripe_purchase(text, text, uuid, text, integer, integer, text, boolean) to service_role;
