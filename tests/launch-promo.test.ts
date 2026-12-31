import test from "node:test";
import assert from "node:assert/strict";
import { toPublicLaunchPromo } from "../lib/points/launch-promo-shared.ts";

test("launch promo is active while enabled and below custom promo_limit", () => {
  const result = toPublicLaunchPromo({
    welcome: 30,
    validity_days: 90,
    promo_enabled: true,
    promo_welcome: 100,
    promo_limit: 50,
    promo_claimed: 49,
  });
  assert.equal(result.active, true);
  assert.equal(result.promoWelcome, 100);
  assert.equal(result.promoLimit, 50);
  assert.equal(result.standardWelcome, 30);
  // Public object must never expose claimed or remaining counts.
  assert.equal("promo_claimed" in result, false);
  assert.equal("remaining" in result, false);
});

test("launch promo becomes inactive immediately when disabled or cap is reached", () => {
  const disabled = toPublicLaunchPromo({
    welcome: 20,
    validity_days: 90,
    promo_enabled: false,
    promo_welcome: 100,
    promo_limit: 100,
    promo_claimed: 12,
  });
  assert.equal(disabled.active, false);
  assert.equal(disabled.standardWelcome, 20);

  const capped = toPublicLaunchPromo({
    welcome: 30,
    validity_days: 90,
    promo_enabled: true,
    promo_welcome: 100,
    promo_limit: 250,
    promo_claimed: 250,
  });
  assert.equal(capped.active, false);
  assert.equal(capped.promoLimit, 250);
});
