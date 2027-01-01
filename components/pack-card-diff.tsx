import { Gift } from "lucide-react";
import { packFullCyclesEstimate, packValueSummary } from "@/lib/points/catalog";
import {
  formatUsdCents,
  packDisplayName,
  packPromoBadgeText,
  packPromoLabel,
  packTagline,
  type PackEffectivePrice,
  type PointPack,
} from "@/lib/points/packs-shared";

export function packCardClassName(isFeatured: boolean, pricing: PackEffectivePrice): string {
  const classes = ["panel", "points-pack-card"];
  if (isFeatured) classes.push("is-featured");
  if (pricing.hasBonusPoints) classes.push("has-bonus-promo");
  else if (pricing.hasPriceDiscount) classes.push("has-price-promo");
  return classes.join(" ");
}

export function PackCardBody({
  pack,
  pricing,
  locale,
  fullCycleCost,
  isFeatured,
}: {
  pack: PointPack;
  pricing: PackEffectivePrice;
  locale: string;
  fullCycleCost: number;
  isFeatured: boolean;
}) {
  const fr = locale === "fr";
  const fmtNum = (n: number) => n.toLocaleString(fr ? "fr-FR" : "en-US");
  const tagline = packTagline(pack, locale);
  const promoLabel = packPromoLabel(pack, locale);
  const badgeText = packPromoBadgeText(pricing, promoLabel, locale);
  const estimate = packValueSummary(pricing.totalPoints, locale, fullCycleCost);
  const extraApps = pricing.hasBonusPoints
    ? Math.max(
        0,
        packFullCyclesEstimate(pricing.totalPoints, fullCycleCost) -
          packFullCyclesEstimate(pricing.basePoints, fullCycleCost),
      )
    : 0;

  return (
    <>
      <div className="points-pack-head">
        <h3>{packDisplayName(pack, locale)}</h3>
        {(isFeatured || pricing.hasPromo) && (
          <div className="points-pack-badges">
            {isFeatured && (
              <span className="points-pack-featured-badge">
                {fr ? "Recommandé" : "Recommended"}
              </span>
            )}
            {pricing.hasPromo && badgeText && (
              <span
                className={
                  pricing.hasBonusPoints
                    ? "points-pack-bonus-badge"
                    : "points-pack-promo-badge"
                }
              >
                {pricing.hasBonusPoints && <Gift size={13} aria-hidden="true" />}
                {badgeText}
              </span>
            )}
          </div>
        )}
      </div>
      {tagline && <p className="points-pack-tagline">{tagline}</p>}

      {pricing.hasBonusPoints ? (
        <div className="points-pack-points-diff">
          <span className="points-pack-old-points">{fmtNum(pricing.basePoints)}</span>
          <span className="points-pack-diff-arrow" aria-hidden="true">→</span>
          <strong className="points-pack-new-points">{fmtNum(pricing.totalPoints)} points</strong>
          <span className="points-pack-delta-pill">
            +{fmtNum(pricing.bonusPoints)} {fr ? "offerts" : "free"} (+{pricing.bonusPercent}%)
          </span>
        </div>
      ) : (
        <p className="points-pack-points">{fmtNum(pricing.basePoints)} points</p>
      )}

      {estimate && (
        <p className="points-pack-estimate">
          {estimate}
          {extraApps > 0 && (
            <span className="points-pack-estimate-bonus">
              {" "}
              (+{extraApps} {fr ? (extraApps > 1 ? "offertes" : "offerte") : "free"})
            </span>
          )}
        </p>
      )}

      <div className="points-pack-price-row">
        {pricing.hasPriceDiscount ? (
          <>
            <span className="points-pack-old-price">{formatUsdCents(pricing.baseCents, locale)}</span>
            <span className="points-pack-diff-arrow" aria-hidden="true">→</span>
            <strong className="points-pack-price is-discounted">
              {formatUsdCents(pricing.finalCents, locale)}
            </strong>
            <span className="points-pack-savings-pill">
              {fr
                ? `-${formatUsdCents(pricing.savingsCents, locale)}`
                : `Save ${formatUsdCents(pricing.savingsCents, locale)}`}
            </span>
          </>
        ) : (
          <strong className="points-pack-price">{formatUsdCents(pricing.finalCents, locale)}</strong>
        )}
      </div>
    </>
  );
}
