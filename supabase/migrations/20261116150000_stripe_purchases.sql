-- Stripe one-time point pack purchases: idempotent fulfillment ledger + atomic points/voice grant RPC.
-- Additive only: no existing tables or policies are modified.

create table if not exists public.stripe_purchases (
  session_id text primary key,
  payment_intent_id text not null default '',
  user_id uuid not null references auth.users(id) on delete cascade,
  pack_id text not null,
  points integer not null check (points > 0),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'usd',
  livemode boolean not null default false,
  lot_id uuid references public.points_lots(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists stripe_purchases_user_idx
  on public.stripe_purchases (user_id, created_at desc);

alter table public.stripe_purchases enable row level security;
revoke all on public.stripe_purchases from public, anon, authenticated;
grant all on public.stripe_purchases to service_role;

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
  select validity_days into strict days from public.points_policy where id;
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
