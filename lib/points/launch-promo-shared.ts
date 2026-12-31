export type LaunchPromoRow = {
  welcome: number;
  validity_days: number;
  purchased_validity_days?: number;
  promo_enabled: boolean;
  promo_welcome: number;
  promo_limit: number;
  promo_claimed: number;
};

/** Public-safe launch offer summary — deliberately omits promo_claimed and remaining spots. */
export type PublicLaunchPromo = {
  active: boolean;
  promoWelcome: number;
  promoLimit: number;
  standardWelcome: number;
  validityDays: number;
  purchasedValidityDays: number;
};

export const DEFAULT_PUBLIC_LAUNCH_PROMO: PublicLaunchPromo = {
  active: true,
  promoWelcome: 100,
  promoLimit: 100,
  standardWelcome: 30,
  validityDays: 90,
  purchasedValidityDays: 365,
};

export function toPublicLaunchPromo(row: Partial<LaunchPromoRow> | null | undefined): PublicLaunchPromo {
  if (!row) return DEFAULT_PUBLIC_LAUNCH_PROMO;
  const promoEnabled = Boolean(row.promo_enabled);
  const promoWelcome = Number.isInteger(row.promo_welcome) ? Math.max(0, row.promo_welcome!) : 100;
  const promoLimit = Number.isInteger(row.promo_limit) ? Math.max(1, row.promo_limit!) : 100;
  const promoClaimed = Number.isInteger(row.promo_claimed) ? Math.max(0, row.promo_claimed!) : 0;
  const standardWelcome = Number.isInteger(row.welcome) ? Math.max(0, row.welcome!) : 30;
  const validityDays = Number.isInteger(row.validity_days) ? Math.max(1, row.validity_days!) : 90;
  const purchasedValidityDays = Number.isInteger(row.purchased_validity_days)
    ? Math.max(1, row.purchased_validity_days!)
    : 365;

  return {
    active: promoEnabled && promoClaimed < promoLimit && promoWelcome > 0,
    promoWelcome,
    promoLimit,
    standardWelcome,
    validityDays,
    purchasedValidityDays,
  };
}
