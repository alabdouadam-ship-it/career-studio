-- Real PostgreSQL 17 integration test for Batch B (ب2 & ب3):
-- Stripe pack fulfillment (+50% bonus & 300d validity), duplicate replay protection,
-- immutable contract_snapshot, atomic confirmation email claim/fail/retry,
-- partial/full refund clawback with shortfall tracking, dispute handling,
-- and daily reconciliation summary RPC.
begin;

insert into auth.users(id, email)
values ('99990001-0001-4001-8001-000000000001', 'stripe-recon@example.test')
on conflict (id) do nothing;

set local role service_role;

do $$
declare
  u uuid := '99990001-0001-4001-8001-000000000001';
  r1 jsonb;
  r2 jsonb;
  claim1 jsonb;
  claim2 jsonb;
  claim3 jsonb;
  ref1 jsonb;
  ref1_dup jsonb;
  ref2 jsonb;
  disp jsonb;
  summary jsonb;
  lot_id uuid;
  lot_rem integer;
  snap_ver text;
  ledger_clawbacks integer;
begin
  -- Configure 300-day purchased validity and +50% bonus packs
  update public.points_policy set purchased_validity_days = 300 where id = true;

  -- 1. Fulfill Essentiel (+50%: 10€ -> 1500 pts)
  r1 := public.points_fulfill_stripe_purchase(
    'cs_test_recon_essentiel_01',
    'pi_test_recon_01',
    u,
    'essentiel',
    1500,
    1000,
    'eur',
    false
  );
  assert (r1->>'alreadyFulfilled')::boolean = false, 'First fulfillment must credit';
  assert (r1->>'points')::integer = 1500, 'Must credit 1500 pts';
  lot_id := (r1->>'lotId')::uuid;

  -- Verify 300-day validity on created lot
  assert (
    select extract(epoch from (expires_at - created_at)) between 299 * 86400 and 301 * 86400
    from public.points_lots where id = lot_id
  ), 'Purchased lot must have ~300 days validity';

  -- 2. Duplicate replay of same session_id -> credited strictly once
  r2 := public.points_fulfill_stripe_purchase(
    'cs_test_recon_essentiel_01',
    'pi_test_recon_01',
    u,
    'essentiel',
    1500,
    1000,
    'eur',
    false
  );
  assert (r2->>'alreadyFulfilled')::boolean = true, 'Replay must return alreadyFulfilled=true';
  assert (select count(*) = 1 from public.stripe_purchases where session_id = 'cs_test_recon_essentiel_01'), 'Must have 1 purchase row';

  -- 3. Immutable contract_snapshot: write once, attempt overwrite -> original preserved
  perform public.points_record_purchase_contract(
    'cs_test_recon_essentiel_01',
    'CS-RECON00001',
    'fr',
    '2027-01-02-v2',
    1000,
    500,
    1000,
    300,
    now() + interval '300 days',
    'stripe-recon@example.test',
    '{"schemaVersion":1,"purchaseRef":"CS-RECON00001","termsVersion":"2027-01-02-v2"}'::jsonb
  );
  perform public.points_record_purchase_contract(
    'cs_test_recon_essentiel_01',
    'CS-RECON00001',
    'fr',
    '2027-09-01-v9',
    1000,
    500,
    1000,
    300,
    now() + interval '300 days',
    'stripe-recon@example.test',
    '{"schemaVersion":1,"purchaseRef":"CS-RECON00001","termsVersion":"2027-09-01-v9"}'::jsonb
  );
  select contract_snapshot->>'termsVersion' into snap_ver
  from public.stripe_purchases where session_id = 'cs_test_recon_essentiel_01';
  assert snap_ver = '2027-01-02-v2', 'Stored contract_snapshot must stay immutable after later edits';

  -- 4. Atomic confirmation email outbox: claim -> fail -> retry -> sent -> second claim blocked
  claim1 := public.points_claim_purchase_email('cs_test_recon_essentiel_01');
  assert (claim1->>'claimed')::boolean = true and (claim1->>'attempts')::integer = 1, 'First email claim must succeed';
  perform public.points_complete_purchase_email('cs_test_recon_essentiel_01', 'failed', null, 'http_502');

  claim2 := public.points_claim_purchase_email('cs_test_recon_essentiel_01');
  assert (claim2->>'claimed')::boolean = true and (claim2->>'attempts')::integer = 2, 'Retry after failure must claim';
  perform public.points_complete_purchase_email('cs_test_recon_essentiel_01', 'sent', 're_test_ok_01', null);

  claim3 := public.points_claim_purchase_email('cs_test_recon_essentiel_01');
  assert (claim3->>'claimed')::boolean = false and (claim3->>'reason') = 'already_sent', 'Already-sent email must not resend';

  -- 5. Consume 300 pts from the purchased lot (leaving 1200 pts)
  update public.points_lots set remaining = 1200 where id = lot_id;

  -- Partial refund (50% = 500c) -> claws back 750 pts (1200 -> 450), 0 shortfall
  ref1 := public.points_reconcile_stripe_refund(
    'evt_refund_partial_01',
    'charge.refunded',
    'pi_test_recon_01',
    'cs_test_recon_essentiel_01',
    500,
    null
  );
  assert (ref1->>'duplicate')::boolean = false, 'First partial refund must process';
  assert (ref1->>'clawbackPoints')::integer = 750, 'Partial refund must claw back 750 pts';
  assert (ref1->>'shortfallPoints')::integer = 0, 'No shortfall expected yet';
  assert (ref1->>'status') = 'refunded_partial', 'Status must be refunded_partial';

  -- Replay same event_id -> idempotent no-op
  ref1_dup := public.points_reconcile_stripe_refund(
    'evt_refund_partial_01',
    'charge.refunded',
    'pi_test_recon_01',
    'cs_test_recon_essentiel_01',
    500,
    null
  );
  assert (ref1_dup->>'duplicate')::boolean = true, 'Duplicate refund event must be ignored';

  -- Full refund (cumulative 1000c) -> only 450 pts remain in lot -> claws back 450, shortfall 300 -> needsOwnerReview=true
  ref2 := public.points_reconcile_stripe_refund(
    'evt_refund_full_02',
    'charge.refunded',
    'pi_test_recon_01',
    'cs_test_recon_essentiel_01',
    1000,
    null
  );
  assert (ref2->>'clawbackPoints')::integer = 450, 'Full refund must claw back remaining 450 pts';
  assert (ref2->>'shortfallPoints')::integer = 300, 'Full refund must report 300 pts shortfall';
  assert (ref2->>'needsOwnerReview')::boolean = true, 'Shortfall must flag owner review';
  assert (ref2->>'status') = 'refunded_full', 'Status must be refunded_full';

  select remaining into lot_rem from public.points_lots where id = lot_id;
  assert lot_rem = 0, 'Lot remaining must never go negative';

  -- Dispute event after full refund -> marks disputed without double-clawback
  disp := public.points_reconcile_stripe_refund(
    'evt_dispute_03',
    'charge.dispute.created',
    'pi_test_recon_01',
    'cs_test_recon_essentiel_01',
    1000,
    'dp_test_03'
  );
  assert (disp->>'status') = 'disputed', 'Dispute must set status=disputed';
  assert (disp->>'clawbackPoints')::integer = 0, 'Dispute after full refund must not double-clawback';

  -- Verify accounting ledger entries for clawbacks
  select coalesce(sum(amount), 0) into ledger_clawbacks
  from public.points_ledger
  where user_id = u and kind = 'refund_clawback';
  assert ledger_clawbacks = -1200, 'Ledger must record exact -1200 clawback across partial + full refunds';

  -- 6. Daily reconciliation summary RPC
  summary := public.points_stripe_reconciliation_summary(30);
  assert (summary->>'purchasesTotal')::integer >= 1, 'Summary must count purchase';
  assert (summary->>'lotMismatches')::integer = 0, 'Summary must report 0 lot mismatches';
  assert (summary->>'emailFailedCount')::integer = 0, 'Retried email must not count as failed';
  assert (summary->>'disputedCount')::integer >= 1, 'Summary must count disputed purchase';
end $$;

rollback;
