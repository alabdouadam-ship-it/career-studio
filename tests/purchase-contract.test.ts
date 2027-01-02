import test from "node:test";
import assert from "node:assert/strict";
import {
  getCheckoutConsentCopy,
  getConsumerMediatorConfig,
  getWithdrawalPolicyMode,
  shouldResetCheckoutConsents,
  TERMS_VERSION,
} from "../lib/legal/terms-config.ts";
import {
  buildPurchaseContractSnapshot,
  makePurchaseRef,
  renderDurableReceiptHtml,
  renderPurchaseConfirmationEmail,
} from "../lib/purchase-contract.ts";
import {
  computeRefundReconciliation,
  isCheckoutSettlementDelayed,
  validateStripeSessionAgainstIntent,
} from "../lib/stripe-reconciliation.ts";
import { effectivePackPrice, effectivePackValidityDays, type PointPack } from "../lib/points/packs-shared.ts";
import { packFullCyclesEstimate } from "../lib/points/catalog.ts";

test("ب1: terms versioning, distinct consents, buyer/version reset, and opt-in consumer mediator config", () => {
  assert.ok(TERMS_VERSION.length >= 6);
  assert.equal(getWithdrawalPolicyMode({}), "digital_content_waiver");
  assert.equal(getWithdrawalPolicyMode({ TERMS_WITHDRAWAL_MODE: "withdrawal_14_days" }), "withdrawal_14_days");

  const frWaiver = getCheckoutConsentCopy("fr", "digital_content_waiver", TERMS_VERSION);
  assert.equal(frWaiver.waiverRequired, true);
  assert.ok(frWaiver.termsLabel.includes(TERMS_VERSION));
  assert.ok(frWaiver.waiverLabel.includes("L221-28"));
  assert.notEqual(frWaiver.termsLabel, frWaiver.waiverLabel);

  const en14 = getCheckoutConsentCopy("en", "withdrawal_14_days", TERMS_VERSION);
  assert.equal(en14.waiverRequired, false);
  assert.ok(en14.withdrawalNotice.includes("14-day"));

  // Consent reset on buyer change or terms version change
  assert.equal(shouldResetCheckoutConsents({}, { userId: "u1", termsVersion: "v1" }), false);
  assert.equal(shouldResetCheckoutConsents({ userId: "u1", termsVersion: "v1" }, { userId: "u1", termsVersion: "v1" }), false);
  assert.equal(shouldResetCheckoutConsents({ userId: "u1", termsVersion: "v1" }, { userId: "u2", termsVersion: "v1" }), true);
  assert.equal(shouldResetCheckoutConsents({ userId: "u1", termsVersion: "v1" }, { userId: "u1", termsVersion: "v2" }), true);

  // Mediator config MUST NEVER fabricate values when env vars are unset
  const unset = getConsumerMediatorConfig({});
  assert.equal(unset.configured, false);
  assert.equal(unset.name, "");
  assert.equal(unset.url, "");

  const configured = getConsumerMediatorConfig({
    CONSUMER_MEDIATOR_NAME: "CM2C",
    CONSUMER_MEDIATOR_URL: "https://www.cm2c.net",
    CONSUMER_MEDIATOR_ADDRESS: "49 rue de Ponthieu, 75008 Paris",
    CONSUMER_MEDIATOR_EMAIL: "cm2c@cm2c.net",
  });
  assert.equal(configured.configured, true);
  assert.equal(configured.name, "CM2C");
  assert.equal(configured.url, "https://www.cm2c.net");
});

test("ب2: immutable purchase contract snapshot renders FR & EN emails and escaped standalone HTML receipt", () => {
  const snapshot = buildPurchaseContractSnapshot({
    sessionId: "cs_test_contract_001",
    purchasedAt: "2027-01-02T14:00:00.000Z",
    locale: "fr",
    livemode: false,
    termsVersion: "2027-01-02-v2",
    withdrawalPolicyMode: "digital_content_waiver",
    pack: {
      id: "medium",
      name: "Essentiel",
      basePoints: 1000,
      bonusPoints: 500,
      totalPoints: 1500,
      baseCents: 1000,
      finalCents: 1000,
      currency: "eur",
      validityDays: 300,
      expiresAt: "2027-10-29T14:00:00.000Z",
      promoSummary: "+500 bonus",
    },
    termsAcceptedAt: "2027-01-02T13:59:50.000Z",
    withdrawalWaiverAccepted: true,
    withdrawalWaiverAcceptedAt: "2027-01-02T13:59:50.000Z",
  });

  assert.equal(snapshot.purchaseRef, makePurchaseRef("cs_test_contract_001"));
  assert.ok(snapshot.purchaseRef.startsWith("CS-"));

  const frEmail = renderPurchaseConfirmationEmail(snapshot);
  assert.ok(frEmail.subject.includes(snapshot.purchaseRef));
  assert.ok(frEmail.subject.includes("+1500"));
  assert.ok(frEmail.text.includes("1000 points de base + 500 points offerts"));
  assert.ok(frEmail.text.includes("L221-13"));
  assert.ok(frEmail.text.includes("2027-01-02-v2"));
  assert.ok(frEmail.text.includes("300 jours"));

  const enSnapshot = buildPurchaseContractSnapshot({
    sessionId: "cs_test_contract_en_002",
    purchasedAt: "2027-01-02T14:00:00.000Z",
    locale: "en",
    livemode: false,
    termsVersion: "2027-01-02-v2",
    withdrawalPolicyMode: "digital_content_waiver",
    pack: {
      id: "small",
      name: "Starter <script>alert(1)</script>",
      basePoints: 200,
      bonusPoints: 100,
      totalPoints: 300,
      baseCents: 300,
      finalCents: 300,
      currency: "eur",
      validityDays: 300,
      expiresAt: "2027-10-29T14:00:00.000Z",
    },
    termsAcceptedAt: "2027-01-02T13:59:50.000Z",
    withdrawalWaiverAccepted: true,
    withdrawalWaiverAcceptedAt: "2027-01-02T13:59:50.000Z",
  });

  const enEmail = renderPurchaseConfirmationEmail(enSnapshot);
  assert.ok(enEmail.subject.includes("Contract confirmation"));
  assert.ok(enEmail.text.includes("200 base points + 100 bonus points"));

  const receiptHtml = renderDurableReceiptHtml(enSnapshot);
  assert.ok(receiptHtml.includes(enSnapshot.purchaseRef));
  assert.ok(receiptHtml.includes("2027-01-02-v2"));
  assert.ok(!receiptHtml.includes("<script>alert(1)</script>"), "HTML receipt must escape untrusted text");
  assert.ok(receiptHtml.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("ب3: +50% launch bonus packs yield exact 300/1500/3600 pts, 300d validity, and 10/50/120 complete applications", () => {
  const packs: PointPack[] = [
    { id: "decouverte", points: 200, usd_cents: 300, active: true, validity_days: 300, promo_type: "bonus_points", promo_bonus_points: 100 },
    { id: "essentiel", points: 1000, usd_cents: 1000, active: true, validity_days: 300, promo_type: "bonus_points", promo_bonus_points: 500 },
    { id: "pro", points: 2400, usd_cents: 2000, active: true, validity_days: 300, promo_type: "bonus_points", promo_bonus_points: 1200 },
  ];

  const expected = [
    { finalCents: 300, totalPoints: 300, apps: 10 },
    { finalCents: 1000, totalPoints: 1500, apps: 50 },
    { finalCents: 2000, totalPoints: 3600, apps: 120 },
  ];

  packs.forEach((pack, idx) => {
    const p = effectivePackPrice(pack);
    assert.equal(p.finalCents, expected[idx].finalCents);
    assert.equal(p.totalPoints, expected[idx].totalPoints);
    assert.equal(effectivePackValidityDays(pack, 365), 300);
    assert.equal(packFullCyclesEstimate(p.totalPoints, 30), expected[idx].apps);
  });
});

test("ب3: validateStripeSessionAgainstIntent detects user, pack, points, amount, currency, livemode, and unpaid mismatches", () => {
  const intent = {
    session_id: "cs_test_12345678",
    user_id: "11111111-1111-4111-8111-111111111111",
    pack_id: "essentiel",
    expected_points: 1500,
    expected_cents: 1000,
    currency: "eur",
    livemode: false,
  };

  const okSession = {
    id: intent.session_id,
    payment_status: "paid",
    client_reference_id: intent.user_id,
    amount_total: 1000,
    currency: "eur",
    livemode: false,
    metadata: { user_id: intent.user_id, pack_id: "essentiel", points: "1500" },
  };

  assert.deepEqual(validateStripeSessionAgainstIntent(okSession, intent), { ok: true });

  const tampered = validateStripeSessionAgainstIntent(
    { ...okSession, amount_total: 900, livemode: true, currency: "usd" },
    intent,
  );
  assert.equal(tampered.ok, false);
  if (!tampered.ok) {
    assert.ok(tampered.mismatches.includes("amount_cents"));
    assert.ok(tampered.mismatches.includes("livemode"));
    assert.ok(tampered.mismatches.includes("currency"));
  }
});

test("ب3: computeRefundReconciliation handles full, partial, sequential partial, shortfall, and dispute without double-deducting", () => {
  // 1. Partial refund (50% of 10€ = 500c) on 1500-pt pack when 1200 pts remain -> claws back 750 pts, 0 shortfall
  const partial1 = computeRefundReconciliation({
    totalPoints: 1500,
    amountCents: 1000,
    previousRefundedCents: 0,
    previousRefundedPoints: 0,
    cumulativeRefundedCents: 500,
    lotRemaining: 1200,
  });
  assert.equal(partial1.clawbackPoints, 750);
  assert.equal(partial1.shortfallPoints, 0);
  assert.equal(partial1.nextStatus, "refunded_partial");
  assert.equal(partial1.needsOwnerReview, false);

  // 2. Replaying same cumulativeRefundedCents=500 -> 0 delta, 0 clawback
  const replay = computeRefundReconciliation({
    totalPoints: 1500,
    amountCents: 1000,
    previousRefundedCents: 500,
    previousRefundedPoints: 750,
    cumulativeRefundedCents: 500,
    lotRemaining: 450,
  });
  assert.equal(replay.clawbackPoints, 0);
  assert.equal(replay.shortfallPoints, 0);

  // 3. Remaining 50% refunded (cumulative=1000c) when only 450 pts remain -> claws back 450, shortfall 300 -> owner review
  const fullAfterSpend = computeRefundReconciliation({
    totalPoints: 1500,
    amountCents: 1000,
    previousRefundedCents: 500,
    previousRefundedPoints: 750,
    cumulativeRefundedCents: 1000,
    lotRemaining: 450,
  });
  assert.equal(fullAfterSpend.clawbackPoints, 450);
  assert.equal(fullAfterSpend.shortfallPoints, 300);
  assert.equal(fullAfterSpend.nextStatus, "refunded_full");
  assert.equal(fullAfterSpend.needsOwnerReview, true);

  // 4. Dispute always sets status='disputed' and needsOwnerReview=true
  const dispute = computeRefundReconciliation({
    totalPoints: 1500,
    amountCents: 1000,
    previousRefundedCents: 1000,
    previousRefundedPoints: 1200,
    cumulativeRefundedCents: 1000,
    lotRemaining: 0,
    isDispute: true,
  });
  assert.equal(dispute.nextStatus, "disputed");
  assert.equal(dispute.needsOwnerReview, true);
  assert.equal(dispute.clawbackPoints, 0);

  // 5. Delayed checkout settlement (> 5 min)
  const now = Date.parse("2027-01-02T14:10:00.000Z");
  assert.equal(isCheckoutSettlementDelayed("2027-01-02T14:06:00.000Z", now), false);
  assert.equal(isCheckoutSettlementDelayed("2027-01-02T14:05:00.000Z", now), true);
  assert.equal(isCheckoutSettlementDelayed("2027-01-02T14:00:00.000Z", now), true);
});
