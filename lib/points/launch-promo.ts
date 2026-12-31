import "server-only";
import { pointsDb } from "./server";
import {
  DEFAULT_PUBLIC_LAUNCH_PROMO,
  toPublicLaunchPromo,
  type LaunchPromoRow,
  type PublicLaunchPromo,
} from "./launch-promo-shared";

export type { LaunchPromoRow, PublicLaunchPromo };
export { DEFAULT_PUBLIC_LAUNCH_PROMO, toPublicLaunchPromo };

export async function getPublicLaunchPromo(): Promise<PublicLaunchPromo> {
  try {
    const db = pointsDb();
    const { data, error } = await db
      .from("points_policy")
      .select("welcome,validity_days,purchased_validity_days,promo_enabled,promo_welcome,promo_limit,promo_claimed")
      .eq("id", true)
      .maybeSingle();
    if (!error && data) return toPublicLaunchPromo(data as Partial<LaunchPromoRow>);
    const fallback = await db
      .from("points_policy")
      .select("welcome,validity_days,promo_enabled,promo_welcome,promo_limit,promo_claimed")
      .eq("id", true)
      .maybeSingle();
    if (fallback.error || !fallback.data) return DEFAULT_PUBLIC_LAUNCH_PROMO;
    return toPublicLaunchPromo(fallback.data as Partial<LaunchPromoRow>);
  } catch {
    return DEFAULT_PUBLIC_LAUNCH_PROMO;
  }
}
