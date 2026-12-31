import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  classifyStripeWebhookEvent,
  detectStripeMode,
  encodeStripeForm,
  parseStripeFulfillmentInput,
  processStripeWebhookEvent,
  verifyStripeSignature,
  type StripeWebhookSession,
} from "../lib/stripe-shared.ts";

const VALID_USER_ID = "11111111-1111-4111-8111-111111111111";

function paidSession(overrides: Partial<StripeWebhookSession> = {}): StripeWebhookSession {
  return {
    id: "cs_test_a1b2c3d4e5",
    payment_status: "paid",
    payment_intent: "pi_test_123",
    client_reference_id: VALID_USER_ID,
    amount_total: 500,
    currency: "usd",
    livemode: false,
    metadata: {
      user_id: VALID_USER_ID,
      pack_id: "decouverte",
      points: "200",
    },
    ...overrides,
  };
}

test("detectStripeMode identifies live, test, and unconfigured keys", () => {
  assert.equal(detectStripeMode("sk_live_abc123"), "live");
  assert.equal(detectStripeMode("rk_live_abc123"), "live");
  assert.equal(detectStripeMode("sk_test_abc123"), "test");
  assert.equal(detectStripeMode("rk_test_abc123"), "test");
  assert.equal(detectStripeMode(""), "off");
  assert.equal(detectStripeMode("invalid"), "off");
});

test("verifyStripeSignature validates HMAC-SHA256 signature and rejects tampering or replay", () => {
  const secret = "whsec_test_secret_value";
  const body = JSON.stringify({ id: "evt_123", type: "checkout.session.completed" });
  const now = 1798666000;
  const sig = createHmac("sha256", secret).update(`${now}.${body}`, "utf8").digest("hex");

  assert.equal(verifyStripeSignature(body, `t=${now},v1=${sig}`, secret, now + 30), true);
  // Multiple v1 signatures (secret rotation)
  assert.equal(verifyStripeSignature(body, `t=${now},v1=${"0".repeat(64)},v1=${sig}`, secret, now + 10), true);
  // Tampered body
  assert.equal(verifyStripeSignature(body + " ", `t=${now},v1=${sig}`, secret, now + 10), false);
  // Wrong secret
  assert.equal(verifyStripeSignature(body, `t=${now},v1=${sig}`, "whsec_other", now + 10), false);
  // Expired timestamp (> 300s tolerance)
  assert.equal(verifyStripeSignature(body, `t=${now},v1=${sig}`, secret, now + 600), false);
  // Missing or malformed header
  assert.equal(verifyStripeSignature(body, null, secret, now), false);
  assert.equal(verifyStripeSignature(body, "t=abc,v1=xyz", secret, now), false);
});

test("encodeStripeForm serializes nested form keys and omits undefined values", () => {
  const encoded = encodeStripeForm({
    mode: "payment",
    "line_items[0][quantity]": "1",
    customer_email: undefined,
  });
  const params = new URLSearchParams(encoded);
  assert.equal(params.get("mode"), "payment");
  assert.equal(params.get("line_items[0][quantity]"), "1");
  assert.equal(params.has("customer_email"), false);
});

test("parseStripeFulfillmentInput validates paid sessions and rejects unpaid or malformed metadata", () => {
  const valid = parseStripeFulfillmentInput(paidSession());
  assert.equal(valid.status, "valid");
  if (valid.status === "valid") {
    assert.equal(valid.points, 200);
    assert.equal(valid.amountCents, 500);
    assert.equal(valid.userId, VALID_USER_ID);
    assert.equal(valid.packId, "decouverte");
  }

  assert.equal(parseStripeFulfillmentInput(paidSession({ payment_status: "unpaid" })).status, "unpaid");
  assert.equal(parseStripeFulfillmentInput(paidSession({ id: "" })).status, "unpaid");

  assert.equal(
    parseStripeFulfillmentInput(paidSession({ metadata: { user_id: "not-a-uuid", pack_id: "p", points: "100" }, client_reference_id: "" })).status,
    "invalid_metadata",
  );
  assert.equal(
    parseStripeFulfillmentInput(paidSession({ metadata: { user_id: VALID_USER_ID, pack_id: "", points: "100" } })).status,
    "invalid_metadata",
  );
  assert.equal(
    parseStripeFulfillmentInput(paidSession({ metadata: { user_id: VALID_USER_ID, pack_id: "p", points: "0" } })).status,
    "invalid_metadata",
  );
  assert.equal(
    parseStripeFulfillmentInput(paidSession({ metadata: { user_id: VALID_USER_ID, pack_id: "p", points: "12.5" } })).status,
    "invalid_metadata",
  );
  assert.equal(parseStripeFulfillmentInput(paidSession({ amount_total: 0 })).status, "invalid_metadata");
});

test("processStripeWebhookEvent deduplicates repeated deliveries so points are credited only once", async () => {
  const creditedSessions = new Set<string>();
  let totalCreditedPoints = 0;

  const fulfill = async (session: StripeWebhookSession) => {
    const parsed = parseStripeFulfillmentInput(session);
    if (parsed.status !== "valid") {
      return { fulfilled: false, alreadyFulfilled: false, points: 0 };
    }
    if (creditedSessions.has(parsed.sessionId)) {
      return { fulfilled: true, alreadyFulfilled: true, points: parsed.points };
    }
    creditedSessions.add(parsed.sessionId);
    totalCreditedPoints += parsed.points;
    return { fulfilled: true, alreadyFulfilled: false, points: parsed.points };
  };

  const event = { id: "evt_dup_1", type: "checkout.session.completed", data: { object: paidSession() } };
  const first = await processStripeWebhookEvent(event, { fulfill });
  const second = await processStripeWebhookEvent(event, { fulfill });

  assert.deepEqual(first, { action: "fulfilled", points: 200 });
  assert.deepEqual(second, { action: "duplicate", points: 0 });
  assert.equal(totalCreditedPoints, 200);
});

test("processStripeWebhookEvent handles unpaid, failed, expired, refund/dispute, and ignored events safely", async () => {
  let fulfillCalls = 0;
  let failedCalls = 0;
  let refundCalls = 0;

  const handlers = {
    fulfill: async (session: StripeWebhookSession) => {
      fulfillCalls++;
      const parsed = parseStripeFulfillmentInput(session);
      if (parsed.status !== "valid") return { fulfilled: false, alreadyFulfilled: false, points: 0 };
      return { fulfilled: true, alreadyFulfilled: false, points: parsed.points };
    },
    onPaymentFailed: () => { failedCalls++; },
    onRefundOrDispute: () => { refundCalls++; },
  };

  // Unpaid checkout.session.completed does not credit points
  const unpaidRes = await processStripeWebhookEvent(
    { id: "evt_unpaid", type: "checkout.session.completed", data: { object: paidSession({ payment_status: "unpaid" }) } },
    handlers,
  );
  assert.deepEqual(unpaidRes, { action: "unpaid", points: 0 });
  assert.equal(fulfillCalls, 1);

  // Failed & expired checkouts never call fulfill
  const failedRes = await processStripeWebhookEvent(
    { id: "evt_fail", type: "checkout.session.async_payment_failed", data: { object: paidSession({ payment_status: "unpaid" }) } },
    handlers,
  );
  const expiredRes = await processStripeWebhookEvent(
    { id: "evt_exp", type: "checkout.session.expired", data: { object: paidSession({ payment_status: "unpaid" }) } },
    handlers,
  );
  assert.deepEqual(failedRes, { action: "payment_failed", points: 0 });
  assert.deepEqual(expiredRes, { action: "payment_failed", points: 0 });
  assert.equal(failedCalls, 2);
  assert.equal(fulfillCalls, 1);

  // Refund and dispute events trigger alert hook and never call fulfill
  const refundRes = await processStripeWebhookEvent({ id: "evt_ref", type: "charge.refunded" }, handlers);
  const disputeRes = await processStripeWebhookEvent({ id: "evt_disp", type: "charge.dispute.created" }, handlers);
  assert.deepEqual(refundRes, { action: "refund_or_dispute", points: 0 });
  assert.deepEqual(disputeRes, { action: "refund_or_dispute", points: 0 });
  assert.equal(refundCalls, 2);
  assert.equal(fulfillCalls, 1);

  // Unrelated event is ignored
  assert.equal(classifyStripeWebhookEvent({ type: "payment_intent.created" }), "ignore");
  const ignoredRes = await processStripeWebhookEvent({ id: "evt_ign", type: "payment_intent.created" }, handlers);
  assert.deepEqual(ignoredRes, { action: "ignored", points: 0 });
});
