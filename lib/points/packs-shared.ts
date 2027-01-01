export type PackPromoType = "none" | "percent" | "fixed_price" | "bonus_points";

export type PointPack = {
  id: string;
  points: number;
  usd_cents: number;
  active: boolean;
  name_fr?: string;
  name_en?: string;
  tagline_fr?: string;
  tagline_en?: string;
  sort_order?: number;
  featured?: boolean;
  validity_days?: number | null;
  promo_type?: PackPromoType;
  promo_percent?: number | null;
  promo_usd_cents?: number | null;
  promo_bonus_points?: number | null;
  promo_label_fr?: string;
  promo_label_en?: string;
  promo_ends_at?: string | null;
};

export type PackEffectivePrice = {
  baseCents: number;
  finalCents: number;
  hasPromo: boolean;
  hasPriceDiscount: boolean;
  hasBonusPoints: boolean;
  basePoints: number;
  bonusPoints: number;
  totalPoints: number;
  bonusPercent: number;
  discountPercent: number;
  savingsCents: number;
};

export function isPackPromoActive(pack: PointPack, nowMs = Date.now()): boolean {
  const type = pack.promo_type ?? "none";
  if (type === "none") return false;
  if (pack.promo_ends_at) {
    const endMs = Date.parse(pack.promo_ends_at);
    if (Number.isFinite(endMs) && endMs <= nowMs) return false;
  }
  if (type === "percent") {
    const pct = pack.promo_percent;
    return typeof pct === "number" && Number.isInteger(pct) && pct >= 1 && pct <= 95;
  }
  if (type === "fixed_price") {
    const fixed = pack.promo_usd_cents;
    return typeof fixed === "number" && Number.isInteger(fixed) && fixed >= 1 && fixed < pack.usd_cents;
  }
  if (type === "bonus_points") {
    const bonus = pack.promo_bonus_points;
    return typeof bonus === "number" && Number.isInteger(bonus) && bonus >= 1 && bonus <= 1_000_000;
  }
  return false;
}

export function effectivePackPrice(pack: PointPack, nowMs = Date.now()): PackEffectivePrice {
  const baseCents = Math.max(1, Math.round(pack.usd_cents));
  const basePoints = Math.max(1, Math.round(pack.points));
  if (!isPackPromoActive(pack, nowMs)) {
    return {
      baseCents,
      finalCents: baseCents,
      hasPromo: false,
      hasPriceDiscount: false,
      hasBonusPoints: false,
      basePoints,
      bonusPoints: 0,
      totalPoints: basePoints,
      bonusPercent: 0,
      discountPercent: 0,
      savingsCents: 0,
    };
  }
  if (pack.promo_type === "bonus_points") {
    const bonusPoints = pack.promo_bonus_points!;
    return {
      baseCents,
      finalCents: baseCents,
      hasPromo: true,
      hasPriceDiscount: false,
      hasBonusPoints: true,
      basePoints,
      bonusPoints,
      totalPoints: basePoints + bonusPoints,
      bonusPercent: Math.max(0.1, Math.round((bonusPoints / basePoints) * 1000) / 10),
      discountPercent: 0,
      savingsCents: 0,
    };
  }
  if (pack.promo_type === "percent") {
    const pct = pack.promo_percent!;
    const finalCents = Math.max(1, Math.round((baseCents * (100 - pct)) / 100));
    const hasDiscount = finalCents < baseCents;
    return {
      baseCents,
      finalCents,
      hasPromo: hasDiscount,
      hasPriceDiscount: hasDiscount,
      hasBonusPoints: false,
      basePoints,
      bonusPoints: 0,
      totalPoints: basePoints,
      bonusPercent: 0,
      discountPercent: hasDiscount ? pct : 0,
      savingsCents: Math.max(0, baseCents - finalCents),
    };
  }
  const finalCents = pack.promo_usd_cents!;
  const discountPercent = Math.max(1, Math.min(99, Math.round((1 - finalCents / baseCents) * 100)));
  return {
    baseCents,
    finalCents,
    hasPromo: true,
    hasPriceDiscount: true,
    hasBonusPoints: false,
    basePoints,
    bonusPoints: 0,
    totalPoints: basePoints,
    bonusPercent: 0,
    discountPercent,
    savingsCents: Math.max(0, baseCents - finalCents),
  };
}

export function packPromoBadgeText(
  pricing: PackEffectivePrice,
  promoLabel: string,
  locale: string,
): string {
  const suffix = promoLabel ? ` · ${promoLabel}` : "";
  if (pricing.hasBonusPoints) {
    return locale === "en"
      ? `+${pricing.bonusPoints} free pts${suffix}`
      : `+${pricing.bonusPoints} pts offerts${suffix}`;
  }
  if (pricing.hasPriceDiscount) {
    return `-${pricing.discountPercent}%${suffix}`;
  }
  return "";
}

export function packDisplayName(pack: PointPack, locale: string): string {
  const fr = (pack.name_fr ?? "").trim();
  const en = (pack.name_en ?? "").trim();
  if (locale === "en") return en || fr || `${pack.points} points`;
  return fr || en || `${pack.points} points`;
}

export function packTagline(pack: PointPack, locale: string): string {
  const fr = (pack.tagline_fr ?? "").trim();
  const en = (pack.tagline_en ?? "").trim();
  return locale === "en" ? en || fr : fr || en;
}

export function packPromoLabel(pack: PointPack, locale: string): string {
  const fr = (pack.promo_label_fr ?? "").trim();
  const en = (pack.promo_label_en ?? "").trim();
  return locale === "en" ? en || fr : fr || en;
}

export function formatUsdCents(cents: number, locale: string): string {
  return new Intl.NumberFormat(locale === "en" ? "en-IE" : "fr-FR", {
    style: "currency",
    currency: "EUR",
    currencyDisplay: "narrowSymbol",
  }).format(cents / 100);
}

export const formatPackCents = formatUsdCents;

export function dollarsToCents(raw: string | number): number | null {
  const cleaned = String(raw).trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 10_000_000) return null;
  return cents;
}

export function effectivePackValidityDays(
  pack: Pick<PointPack, "validity_days">,
  defaultPurchasedDays = 365,
): number {
  const v = pack.validity_days;
  if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 3650) {
    return v;
  }
  return Number.isInteger(defaultPurchasedDays) && defaultPurchasedDays >= 1
    ? defaultPurchasedDays
    : 365;
}

export function slugifyPackId(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 40);
}
