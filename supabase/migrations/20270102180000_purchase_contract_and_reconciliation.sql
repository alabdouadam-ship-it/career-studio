-- Pre-launch Batch B (ب2 & ب3): Durable purchase contract snapshots (Art. L221-13),
-- atomic confirmation email outbox/retry, checkout intent cross-validation,
-- idempotent Stripe refund/dispute accounting reconciliation, and daily summary RPC.
-- 100% additive: preserves existing points_fulfill_stripe_purchase 8-param signature.

alter table public.stripe_purchases
  add column if not exists purchase_ref text,
  add column if not exists locale text not null default 'fr',
  add column if not exists terms_version text not null default '',
  add column if not exists base_points integer not null default 0,
  add column if not exists bonus_points integer not null default 0,
  add column if not exists base_cents integer not null default 0,
  add column if not exists validity_days integer not null default 365,
  add column if not exists expires_at timestamptz,
  add column if not exists contract_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists buyer_email text not null default '',
  add column if not exists confirmation_email_status text not null default 'pending'
    check (confirmation_email_status in ('pending', 'sent', 'failed', 'skipped')),
  add column if not exists confirmation_email_attempts integer not null default 0,
  add column if not exists confirmation_email_id text,
  add column if not exists confirmation_email_last_error text,
  add column if not exists confirmation_email_sent_at timestamptz,
  add column if not exists confirmation_email_claiming_at timestamptz,
  add column if not exists status text not null default 'fulfilled'
    check (status in ('fulfilled', 'refunded_partial', 'refunded_full', 'disputed')),
  add column if not exists refunded_cents integer not null default 0,
  add column if not exists refunded_points integer not null default 0,
  add column if not exists dispute_id text,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists stripe_purchases_payment_intent_idx
  on public.stripe_purchases (payment_intent_id)
  where payment_intent_id <> '';

create index if not exists stripe_purchases_email_status_idx
  on public.stripe_purchases (confirmation_email_status, created_at desc);

create table if not exists public.stripe_checkout_sessions (
  session_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pack_id text not null,
  expected_points integer not null check (expected_points > 0),
  expected_cents integer not null check (expected_cents > 0),
  currency text not null default 'eur',
  livemode boolean not null default false,
  locale text not null default 'fr',
  terms_version text not null default '',
  contract_snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'fulfilled', 'failed', 'expired')),
  created_at timestamptz not null default now(),
  fulfilled_at timestamptz,
  alerted_at timestamptz
);

create index if not exists stripe_checkout_sessions_user_idx
  on public.stripe_checkout_sessions (user_id, created_at desc);

create index if not exists stripe_checkout_sessions_pending_idx
  on public.stripe_checkout_sessions (status, created_at asc)
  where status = 'pending';

alter table public.stripe_checkout_sessions enable row level security;
revoke all on public.stripe_checkout_sessions from public, anon, authenticated;
grant all on public.stripe_checkout_sessions to service_role;

create table if not exists public.stripe_reconciliation_events (
  event_id text primary key,
  event_type text not null,
  session_id text,
  payment_intent_id text,
  user_id uuid references auth.users(id) on delete set null,
  amount_cents integer not null default 0,
  points_delta integer not null default 0,
  shortfall_points integer not null default 0,
  needs_owner_review boolean not null default false,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists stripe_reconciliation_events_created_idx
  on public.stripe_reconciliation_events (created_at desc);

alter table public.stripe_reconciliation_events enable row level security;
revoke all on public.stripe_reconciliation_events from public, anon, authenticated;
grant all on public.stripe_reconciliation_events to service_role;

-- 1. Attach immutable contract snapshot once (never overwrites an already-stored snapshot).
create or replace function public.points_record_purchase_contract(
  p_session_id text,
  p_purchase_ref text,
  p_locale text,
  p_terms_version text,
  p_base_points integer,
  p_bonus_points integer,
  p_base_cents integer,
  p_validity_days integer,
  p_expires_at timestamptz,
  p_buyer_email text,
  p_contract_snapshot jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  if p_session_id is null or length(trim(p_session_id)) < 5 then
    raise exception 'Invalid session_id' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('stripe:' || p_session_id, 0));

  update public.stripe_purchases
     set purchase_ref = coalesce(nullif(trim(p_purchase_ref), ''), purchase_ref),
         locale = case when lower(coalesce(p_locale, '')) = 'en' then 'en' else 'fr' end,
         terms_version = coalesce(p_terms_version, ''),
         base_points = greatest(0, coalesce(p_base_points, 0)),
         bonus_points = greatest(0, coalesce(p_bonus_points, 0)),
         base_cents = greatest(0, coalesce(p_base_cents, 0)),
         validity_days = greatest(1, coalesce(p_validity_days, 365)),
         expires_at = coalesce(p_expires_at, expires_at),
         buyer_email = coalesce(trim(p_buyer_email), ''),
         contract_snapshot = case
           when contract_snapshot = '{}'::jsonb and p_contract_snapshot is not null and p_contract_snapshot <> '{}'::jsonb
           then p_contract_snapshot
           else contract_snapshot
         end,
         updated_at = now()
   where session_id = p_session_id;

  get diagnostics updated_rows = row_count;

  update public.stripe_checkout_sessions
     set status = 'fulfilled',
         fulfilled_at = coalesce(fulfilled_at, now())
   where session_id = p_session_id;

  return jsonb_build_object(
    'ok', updated_rows > 0,
    'recorded', updated_rows > 0
  );
end;
$$;

revoke all on function public.points_record_purchase_contract(text, text, text, text, integer, integer, integer, integer, timestamptz, text, jsonb) from public, anon, authenticated;
grant execute on function public.points_record_purchase_contract(text, text, text, text, integer, integer, integer, integer, timestamptz, text, jsonb) to service_role;

-- 2. Atomically claim a purchase confirmation email for delivery (prevents duplicate sends).
create or replace function public.points_claim_purchase_email(p_session_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.stripe_purchases;
begin
  perform pg_advisory_xact_lock(hashtextextended('stripe-email:' || coalesce(p_session_id, ''), 0));

  select * into rec from public.stripe_purchases where session_id = p_session_id for update;
  if not found then
    return jsonb_build_object('claimed', false, 'reason', 'not_found');
  end if;

  if rec.confirmation_email_status = 'sent' then
    return jsonb_build_object('claimed', false, 'reason', 'already_sent', 'status', rec.confirmation_email_status);
  end if;

  if rec.confirmation_email_claiming_at is not null
     and rec.confirmation_email_claiming_at > now() - interval '5 minutes' then
    return jsonb_build_object('claimed', false, 'reason', 'in_progress', 'status', rec.confirmation_email_status);
  end if;

  update public.stripe_purchases
     set confirmation_email_claiming_at = now(),
         confirmation_email_attempts = confirmation_email_attempts + 1,
         updated_at = now()
   where session_id = p_session_id
   returning * into rec;

  return jsonb_build_object(
    'claimed', true,
    'buyerEmail', rec.buyer_email,
    'purchaseRef', coalesce(rec.purchase_ref, ''),
    'attempts', rec.confirmation_email_attempts,
    'contractSnapshot', rec.contract_snapshot
  );
end;
$$;

revoke all on function public.points_claim_purchase_email(text) from public, anon, authenticated;
grant execute on function public.points_claim_purchase_email(text) to service_role;

-- 3. Complete a claimed purchase confirmation email attempt.
create or replace function public.points_complete_purchase_email(
  p_session_id text,
  p_status text,
  p_email_id text default null,
  p_error text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('sent', 'failed', 'skipped') then
    raise exception 'Invalid confirmation email status' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('stripe-email:' || coalesce(p_session_id, ''), 0));

  update public.stripe_purchases
     set confirmation_email_status = p_status,
         confirmation_email_claiming_at = null,
         confirmation_email_id = case when p_status = 'sent' then coalesce(p_email_id, confirmation_email_id) else confirmation_email_id end,
         confirmation_email_last_error = case when p_status = 'sent' then null else left(coalesce(p_error, ''), 400) end,
         confirmation_email_sent_at = case when p_status = 'sent' then coalesce(confirmation_email_sent_at, now()) else confirmation_email_sent_at end,
         updated_at = now()
   where session_id = p_session_id;

  return jsonb_build_object('ok', true, 'status', p_status);
end;
$$;

revoke all on function public.points_complete_purchase_email(text, text, text, text) from public, anon, authenticated;
grant execute on function public.points_complete_purchase_email(text, text, text, text) to service_role;

-- 4. Idempotent Stripe refund & dispute accounting reconciliation.
create or replace function public.points_reconcile_stripe_refund(
  p_event_id text,
  p_event_type text,
  p_payment_intent text,
  p_session_id text,
  p_cumulative_refunded_cents integer,
  p_dispute_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing_ev public.stripe_reconciliation_events;
  rec public.stripe_purchases;
  lot_rem integer := 0;
  clamped_cum integer := 0;
  delta_cents integer := 0;
  target_clawback integer := 0;
  clawback integer := 0;
  shortfall integer := 0;
  next_status text := 'fulfilled';
  is_dispute boolean := false;
  needs_review boolean := false;
begin
  if p_event_id is null or length(trim(p_event_id)) < 3 then
    raise exception 'Invalid Stripe event_id' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('stripe-ev:' || p_event_id, 0));

  select * into existing_ev from public.stripe_reconciliation_events where event_id = p_event_id;
  if found then
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'clawbackPoints', existing_ev.points_delta,
      'shortfallPoints', existing_ev.shortfall_points,
      'needsOwnerReview', existing_ev.needs_owner_review,
      'purchaseSessionId', existing_ev.session_id
    );
  end if;

  if nullif(trim(coalesce(p_session_id, '')), '') is not null then
    select * into rec from public.stripe_purchases where session_id = trim(p_session_id) for update;
  end if;
  if not found and nullif(trim(coalesce(p_payment_intent, '')), '') is not null then
    select * into rec from public.stripe_purchases where payment_intent_id = trim(p_payment_intent) order by created_at desc limit 1 for update;
  end if;

  if not found then
    insert into public.stripe_reconciliation_events (
      event_id, event_type, session_id, payment_intent_id, amount_cents, needs_owner_review, details
    ) values (
      p_event_id,
      coalesce(p_event_type, 'unknown'),
      nullif(trim(coalesce(p_session_id, '')), ''),
      nullif(trim(coalesce(p_payment_intent, '')), ''),
      greatest(0, coalesce(p_cumulative_refunded_cents, 0)),
      true,
      jsonb_build_object('reason', 'purchase_not_found', 'dispute_id', p_dispute_id)
    );
    return jsonb_build_object(
      'ok', true,
      'duplicate', false,
      'found', false,
      'clawbackPoints', 0,
      'shortfallPoints', 0,
      'needsOwnerReview', true
    );
  end if;

  perform pg_advisory_xact_lock(hashtextextended('points:' || rec.user_id::text, 0));

  is_dispute := (coalesce(p_event_type, '') like '%dispute%') or (nullif(trim(coalesce(p_dispute_id, '')), '') is not null);
  clamped_cum := greatest(rec.refunded_cents, least(rec.amount_cents, greatest(0, coalesce(p_cumulative_refunded_cents, 0))));
  delta_cents := greatest(0, clamped_cum - rec.refunded_cents);

  if rec.lot_id is not null then
    select remaining into lot_rem from public.points_lots where id = rec.lot_id for update;
    lot_rem := coalesce(lot_rem, 0);
  end if;

  if clamped_cum >= rec.amount_cents then
    target_clawback := greatest(0, rec.points - rec.refunded_points);
  elsif delta_cents > 0 then
    target_clawback := greatest(0, floor((rec.points::numeric * clamped_cum::numeric) / rec.amount_cents::numeric)::integer - rec.refunded_points);
  else
    target_clawback := 0;
  end if;

  clawback := least(lot_rem, target_clawback);
  shortfall := greatest(0, target_clawback - clawback);
  needs_review := (shortfall > 0) or is_dispute;

  if is_dispute then
    next_status := 'disputed';
  elsif clamped_cum >= rec.amount_cents then
    next_status := 'refunded_full';
  elsif clamped_cum > 0 then
    next_status := 'refunded_partial';
  else
    next_status := rec.status;
  end if;

  if clawback > 0 and rec.lot_id is not null then
    update public.points_lots
       set remaining = remaining - clawback
     where id = rec.lot_id;

    insert into public.points_ledger (user_id, kind, amount, description, lot_id)
    values (
      rec.user_id,
      'refund_clawback',
      -clawback,
      coalesce(p_event_type, 'charge.refunded') || ':' || p_event_id,
      rec.lot_id
    );
  end if;

  update public.stripe_purchases
     set refunded_cents = clamped_cum,
         refunded_points = rec.refunded_points + clawback,
         status = next_status,
         dispute_id = coalesce(nullif(trim(coalesce(p_dispute_id, '')), ''), dispute_id),
         updated_at = now()
   where session_id = rec.session_id;

  insert into public.stripe_reconciliation_events (
    event_id, event_type, session_id, payment_intent_id, user_id,
    amount_cents, points_delta, shortfall_points, needs_owner_review, details
  ) values (
    p_event_id,
    coalesce(p_event_type, 'unknown'),
    rec.session_id,
    rec.payment_intent_id,
    rec.user_id,
    delta_cents,
    -clawback,
    shortfall,
    needs_review,
    jsonb_build_object(
      'status', next_status,
      'cumulativeRefundedCents', clamped_cum,
      'targetClawback', target_clawback,
      'lotRemainingBefore', lot_rem,
      'disputeId', p_dispute_id
    )
  );

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'found', true,
    'status', next_status,
    'clawbackPoints', clawback,
    'shortfallPoints', shortfall,
    'needsOwnerReview', needs_review,
    'purchaseSessionId', rec.session_id,
    'userId', rec.user_id
  );
end;
$$;

revoke all on function public.points_reconcile_stripe_refund(text, text, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.points_reconcile_stripe_refund(text, text, text, text, integer, text) to service_role;

-- 5. Daily/period Stripe reconciliation summary for admin & operational audits.
create or replace function public.points_stripe_reconciliation_summary(p_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  since_ts timestamptz := now() - make_interval(days => greatest(1, least(365, coalesce(p_days, 30))));
begin
  return jsonb_build_object(
    'windowDays', greatest(1, least(365, coalesce(p_days, 30))),
    'generatedAt', now(),
    'purchasesTotal', (select count(*) from public.stripe_purchases where created_at >= since_ts),
    'fulfilledCount', (select count(*) from public.stripe_purchases where created_at >= since_ts and status = 'fulfilled'),
    'refundedPartialCount', (select count(*) from public.stripe_purchases where created_at >= since_ts and status = 'refunded_partial'),
    'refundedFullCount', (select count(*) from public.stripe_purchases where created_at >= since_ts and status = 'refunded_full'),
    'disputedCount', (select count(*) from public.stripe_purchases where created_at >= since_ts and status = 'disputed'),
    'grossCents', (select coalesce(sum(amount_cents), 0) from public.stripe_purchases where created_at >= since_ts),
    'refundedCents', (select coalesce(sum(refunded_cents), 0) from public.stripe_purchases where created_at >= since_ts),
    'grantedPoints', (select coalesce(sum(points), 0) from public.stripe_purchases where created_at >= since_ts),
    'clawedBackPoints', (select coalesce(sum(refunded_points), 0) from public.stripe_purchases where created_at >= since_ts),
    'emailPendingCount', (select count(*) from public.stripe_purchases where created_at >= since_ts and confirmation_email_status = 'pending'),
    'emailFailedCount', (select count(*) from public.stripe_purchases where created_at >= since_ts and confirmation_email_status = 'failed'),
    'delayedPendingCheckouts', (select count(*) from public.stripe_checkout_sessions where status = 'pending' and created_at <= now() - interval '5 minutes'),
    'eventsNeedingReview', (select count(*) from public.stripe_reconciliation_events where created_at >= since_ts and needs_owner_review = true),
    'lotMismatches', (
      select count(*)
      from public.stripe_purchases sp
      left join public.points_lots pl on pl.id = sp.lot_id
      where sp.created_at >= since_ts
        and (pl.id is null or pl.original <> sp.points)
    )
  );
end;
$$;

revoke all on function public.points_stripe_reconciliation_summary(integer) from public, anon, authenticated;
grant execute on function public.points_stripe_reconciliation_summary(integer) to service_role;

notify pgrst, 'reload schema';
