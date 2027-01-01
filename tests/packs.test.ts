import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dollarsToCents,
  effectivePackPrice,
  effectivePackValidityDays,
  formatUsdCents,
  isPackPromoActive,
  packDisplayName,
  slugifyPackId,
  type PointPack,
} from "../lib/points/packs-shared.ts";
import { toPublicLaunchPromo } from "../lib/points/launch-promo-shared.ts";
import { packFullCyclesEstimate, packValueSummary } from "../lib/points/catalog.ts";

test("percentage promotion computes discounted price accurately", () => {
  const pack: PointPack = {
    id: "small",
    points: 200,
    usd_cents: 500,
    active: true,
    promo_type: "percent",
    promo_percent: 50,
  };
  assert.equal(isPackPromoActive(pack), true);
  assert.deepEqual(effectivePackPrice(pack), {
    baseCents: 500,
    finalCents: 250,
    hasPromo: true,
    discountPercent: 50,
    savingsCents: 250,
  });
});

test("fixed promotional price overrides base price and computes savings percentage", () => {
  const pack: PointPack = {
    id: "small",
    points: 200,
    usd_cents: 500,
    active: true,
    promo_type: "fixed_price",
    promo_usd_cents: 200,
  };
  assert.equal(isPackPromoActive(pack), true);
  assert.deepEqual(effectivePackPrice(pack), {
    baseCents: 500,
    finalCents: 200,
    hasPromo: true,
    discountPercent: 60,
    savingsCents: 300,
  });
});

test("invalid fixed promo price or expired promo is safely ignored", () => {
  const tooHigh: PointPack = {
    id: "bad",
    points: 200,
    usd_cents: 500,
    active: true,
    promo_type: "fixed_price",
    promo_usd_cents: 600,
  };
  assert.equal(isPackPromoActive(tooHigh), false);
  assert.equal(effectivePackPrice(tooHigh).finalCents, 500);

  const now = Date.parse("2026-12-30T18:00:00Z");
  const expired: PointPack = {
    id: "exp",
    points: 500,
    usd_cents: 1000,
    active: true,
    promo_type: "percent",
    promo_percent: 30,
    promo_ends_at: "2026-12-30T17:59:59Z",
  };
  assert.equal(isPackPromoActive(expired, now), false);
  assert.equal(effectivePackPrice(expired, now).hasPromo, false);

  const activeFuture: PointPack = { ...expired, promo_ends_at: "2026-12-31T18:00:00Z" };
  assert.equal(isPackPromoActive(activeFuture, now), true);
  assert.equal(effectivePackPrice(activeFuture, now).finalCents, 700);
});

test("dollarsToCents, slugifyPackId, and packDisplayName handle user input cleanly", () => {
  assert.equal(dollarsToCents("5"), 500);
  assert.equal(dollarsToCents("2.50"), 250);
  assert.equal(dollarsToCents("19,99"), 1999);
  assert.equal(dollarsToCents("0"), null);
  assert.equal(dollarsToCents("-5"), null);
  assert.equal(dollarsToCents("abc"), null);

  assert.equal(slugifyPackId("Pack Été 2000!"), "pack-ete-2000");
  assert.equal(packDisplayName({ id: "x", points: 500, usd_cents: 1000, active: true, name_fr: "Essentiel", name_en: "Essential" }, "fr"), "Essentiel");
  assert.equal(packDisplayName({ id: "x", points: 500, usd_cents: 1000, active: true, name_fr: "Essentiel", name_en: "Essential" }, "en"), "Essential");
  assert.equal(packDisplayName({ id: "x", points: 500, usd_cents: 1000, active: true }, "fr"), "500 points");
  assert.match(formatUsdCents(500, "fr"), /5,00\s*€/);
  assert.match(formatUsdCents(500, "en"), /€5\.00/);
});

test("toPublicLaunchPromo separates free validityDays from purchasedValidityDays with safe defaults", () => {
  const split = toPublicLaunchPromo({
    welcome: 30,
    validity_days: 90,
    purchased_validity_days: 365,
    promo_enabled: true,
    promo_welcome: 100,
    promo_limit: 100,
    promo_claimed: 5,
  });
  assert.equal(split.validityDays, 90);
  assert.equal(split.purchasedValidityDays, 365);
  assert.equal(split.active, true);

  const preMigration = toPublicLaunchPromo({
    welcome: 30,
    validity_days: 90,
    promo_enabled: false,
    promo_welcome: 100,
    promo_limit: 100,
    promo_claimed: 0,
  });
  assert.equal(preMigration.validityDays, 90);
  assert.equal(preMigration.purchasedValidityDays, 365);
  assert.equal(preMigration.active, false);
});

test("effectivePackValidityDays honors per-pack override and falls back to global default", () => {
  assert.equal(effectivePackValidityDays({ validity_days: 60 }, 365), 60);
  assert.equal(effectivePackValidityDays({ validity_days: null }, 365), 365);
  assert.equal(effectivePackValidityDays({ validity_days: undefined }, 180), 180);
  assert.equal(effectivePackValidityDays({ validity_days: 0 }, 365), 365);
});

test("packFullCyclesEstimate and packValueSummary translate points into clear application counts (30 pts per complete application)", () => {
  assert.equal(packFullCyclesEstimate(30), 1);
  assert.equal(packFullCyclesEstimate(200), 6);
  assert.equal(packFullCyclesEstimate(500), 16);
  assert.equal(packFullCyclesEstimate(1100), 36);
  assert.equal(packFullCyclesEstimate(0), 0);
  assert.equal(packValueSummary(30, "fr"), "≈ 1 candidature complète (analyse + CV + lettre)");
  assert.equal(packValueSummary(30, "en"), "≈ 1 full application (fit + CV + letter)");
  assert.equal(packValueSummary(200, "fr"), "≈ 6 candidatures complètes");
  assert.equal(packValueSummary(500, "en"), "≈ 16 full applications");
});
