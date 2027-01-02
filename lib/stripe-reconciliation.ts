// Pure Stripe checkout cross-validation, refund/dispute reconciliation, and delayed settlement checks.

import type { StripeWebhookSession } from "./stripe-shared.ts";

export type StoredCheckoutIntent = {
  session_id: string;
  user_id: string;
  pack_id: string;
  expected_points: number;
  expected_cents: number;
  currency: string;
  livemode: boolean;
};

export function validateStripeSessionAgainstIntent(
  session: StripeWebhookSession,
  intent: StoredCheckoutIntent,
): { ok: true } | { ok: false; mismatches: string[] } {
  const mismatches: string[] = [];
  if (session.payment_status !== "paid") mismatches.push("payment_status");

  const sessionUserId = session.metadata?.user_id || session.client_reference_id || "";
  if (sessionUserId !== intent.user_id) mismatches.push("user_id");

  const sessionPackId = (session.metadata?.pack_id || "").trim();
  if (sessionPackId !== intent.pack_id) mismatches.push("pack_id");

  const sessionPoints = Number(session.metadata?.points || 0);
  if (sessionPoints !== intent.expected_points) mismatches.push("points");

  const sessionAmount = Number(session.amount_total || 0);
  if (sessionAmount !== intent.expected_cents) mismatches.push("amount_cents");

  const sessionCurrency = (session.currency || "").trim().toLowerCase();
  if (sessionCurrency !== intent.currency.trim().toLowerCase()) mismatches.push("currency");

  if (Boolean(session.livemode) !== Boolean(intent.livemode)) mismatches.push("livemode");

  return mismatches.length === 0 ? { ok: true } : { ok: false, mismatches };
}

export type RefundReconciliationResult = {
  deltaRefundedCents: number;
  cumulativeRefundedCents: number;
  targetClawbackPoints: number;
  clawbackPoints: number;
  shortfallPoints: number;
  needsOwnerReview: boolean;
  nextStatus: "fulfilled" | "refunded_partial" | "refunded_full" | "disputed";
};

/**
 * Pure accounting reconciliation for Stripe partial/full refunds and disputes.
 * Never double-deducts across sequential partial refunds, never drives a lot negative,
 * and flags any consumed-points shortfall for explicit owner review.
 */
export function computeRefundReconciliation(args: {
  totalPoints: number;
  amountCents: number;
  previousRefundedCents: number;
  previousRefundedPoints?: number;
  cumulativeRefundedCents: number;
  lotRemaining: number;
  isDispute?: boolean;
}): RefundReconciliationResult {
  const totalPoints = Math.max(0, Math.trunc(args.totalPoints));
  const amountCents = Math.max(1, Math.trunc(args.amountCents));
  const prevCents = Math.max(0, Math.min(amountCents, Math.trunc(args.previousRefundedCents)));
  const prevPoints = Math.max(0, Math.trunc(args.previousRefundedPoints ?? 0));
  const lotRemaining = Math.max(0, Math.trunc(args.lotRemaining));
  const clampedCumulative = Math.max(prevCents, Math.min(amountCents, Math.trunc(args.cumulativeRefundedCents)));
  const deltaRefundedCents = Math.max(0, clampedCumulative - prevCents);

  let targetClawbackPoints = 0;
  if (clampedCumulative >= amountCents) {
    // Full refund: target all points not yet clawed back from this lot.
    targetClawbackPoints = Math.max(0, totalPoints - prevPoints);
  } else if (deltaRefundedCents > 0) {
    // Partial refund: proportional to cumulative refunded amount minus already clawed back.
    const cumulativeTarget = Math.floor((totalPoints * clampedCumulative) / amountCents);
    targetClawbackPoints = Math.max(0, cumulativeTarget - prevPoints);
  }

  const clawbackPoints = Math.min(lotRemaining, targetClawbackPoints);
  const shortfallPoints = Math.max(0, targetClawbackPoints - clawbackPoints);

  let nextStatus: RefundReconciliationResult["nextStatus"] = "fulfilled";
  if (args.isDispute) {
    nextStatus = "disputed";
  } else if (clampedCumulative >= amountCents) {
    nextStatus = "refunded_full";
  } else if (clampedCumulative > 0) {
    nextStatus = "refunded_partial";
  }

  return {
    deltaRefundedCents,
    cumulativeRefundedCents: clampedCumulative,
    targetClawbackPoints,
    clawbackPoints,
    shortfallPoints,
    needsOwnerReview: shortfallPoints > 0 || Boolean(args.isDispute),
    nextStatus,
  };
}

export function isCheckoutSettlementDelayed(
  createdAtIso: string,
  nowMs = Date.now(),
  thresholdMs = 5 * 60_000,
): boolean {
  const createdMs = Date.parse(createdAtIso);
  if (!Number.isFinite(createdMs)) return false;
  return nowMs - createdMs >= thresholdMs;
}
