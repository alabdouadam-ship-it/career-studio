import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  detectStripeMode,
  encodeStripeForm,
  verifyStripeSignature,
} from "../lib/stripe-shared.ts";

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
