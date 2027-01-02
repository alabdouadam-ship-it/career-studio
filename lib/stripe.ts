import "server-only";
import { getRuntimeSecret, getRuntimeSecretEntry, getRuntimeSecretMeta } from "./runtime-secrets";
import {
  detectStripeMode,
  encodeStripeForm,
  parseStripeFulfillmentInput,
  type StripeMode,
  type StripeWebhookEvent,
  type StripeWebhookSession,
} from "./stripe-shared";
import { effectivePackPrice, packDisplayName, type PointPack } from "./points/packs-shared";
import { pointsDb, PointsError } from "./points/server";
import { notifyAdminEmail, sendEmail } from "./email";
import { recordProductEvent } from "./telemetry";
import {
  getWithdrawalPolicyMode,
  TERMS_VERSION,
} from "./legal/terms-config";
import {
  buildPurchaseContractSnapshot,
  makePurchaseRef,
  renderPurchaseConfirmationEmail,
  type PurchaseContractSnapshot,
} from "./purchase-contract";
import {
  isCheckoutSettlementDelayed,
  validateStripeSessionAgainstIntent,
  type StoredCheckoutIntent,
} from "./stripe-reconciliation";

export type StripeStatus = {
  enabled: boolean;
  mode: StripeMode;
  version: string | null;
  webhookConfigured: boolean;
  webhookVersion: string | null;
};

export type StripeSessionObject = StripeWebhookSession;

export async function getStripeStatus(): Promise<StripeStatus> {
  const [keyEntry, webhookMeta] = await Promise.all([
    getRuntimeSecretEntry("STRIPE_SECRET_KEY"),
    getRuntimeSecretMeta("STRIPE_WEBHOOK_SECRET"),
  ]);
  const mode = detectStripeMode(keyEntry.value);
  return {
    enabled: mode !== "off",
    mode,
    version: keyEntry.meta.version,
    webhookConfigured: webhookMeta.configured,
    webhookVersion: webhookMeta.version,
  };
}

export async function createStripeCheckoutSession(args: {
  userId: string;
  userEmail?: string;
  pack: PointPack;
  validityDays: number;
  locale: "fr" | "en";
  siteUrl: string;
  termsVersion?: string;
  termsAcceptedAt?: string;
  withdrawalWaiverAccepted?: boolean;
  withdrawalWaiverAcceptedAt?: string | null;
}): Promise<{
  id: string;
  url: string;
  finalCents: number;
  livemode: boolean;
  snapshot: PurchaseContractSnapshot;
}> {
  const secretKey = await getRuntimeSecret("STRIPE_SECRET_KEY");
  const mode = detectStripeMode(secretKey);
  if (mode === "off") {
    throw new PointsError("payments_unavailable", 503);
  }

  const pricing = effectivePackPrice(args.pack);
  const totalPoints = pricing.totalPoints;
  const packName = packDisplayName(args.pack, args.locale);
  const name = pricing.hasBonusPoints
    ? args.locale === "en"
      ? `${packName} — ${totalPoints} points (${pricing.basePoints} + ${pricing.bonusPoints} free)`
      : `${packName} — ${totalPoints} points (${pricing.basePoints} + ${pricing.bonusPoints} offerts)`
    : `${packName} — ${totalPoints} points`;
  const description =
    args.locale === "en"
      ? `Career Studio points (valid ${args.validityDays} days · one-time payment)`
      : `Points Career Studio (valable ${args.validityDays} jours · paiement unique)`;

  const nowIso = new Date().toISOString();
  const termsVersion = args.termsVersion?.trim() || TERMS_VERSION;
  const termsAcceptedAt = args.termsAcceptedAt ?? nowIso;
  const waiverAccepted = Boolean(args.withdrawalWaiverAccepted);
  const waiverAcceptedAt = waiverAccepted ? (args.withdrawalWaiverAcceptedAt ?? nowIso) : null;

  const base = args.siteUrl.replace(/\/$/, "");
  const body = encodeStripeForm({
    mode: "payment",
    client_reference_id: args.userId,
    customer_email: args.userEmail?.trim() || undefined,
    "line_items[0][price_data][currency]": "eur",
    "line_items[0][price_data][unit_amount]": String(pricing.finalCents),
    "line_items[0][price_data][product_data][name]": name.slice(0, 180),
    "line_items[0][price_data][product_data][description]": description.slice(0, 300),
    "line_items[0][quantity]": "1",
    "metadata[user_id]": args.userId,
    "metadata[pack_id]": args.pack.id,
    "metadata[pack_name]": packName.slice(0, 120),
    "metadata[points]": String(totalPoints),
    "metadata[base_points]": String(pricing.basePoints),
    "metadata[bonus_points]": String(pricing.bonusPoints),
    "metadata[base_cents]": String(pricing.baseCents),
    "metadata[final_cents]": String(pricing.finalCents),
    "metadata[validity_days]": String(args.validityDays),
    "metadata[locale]": args.locale,
    "metadata[terms_version]": termsVersion,
    "metadata[terms_accepted_at]": termsAcceptedAt,
    "metadata[withdrawal_waiver_accepted]": waiverAccepted ? "true" : "false",
    "metadata[withdrawal_waiver_accepted_at]": waiverAcceptedAt ?? "",
    "payment_intent_data[statement_descriptor]": "CAREER STUDIO",
    "invoice_creation[enabled]": "true",
    locale: args.locale === "en" ? "en" : "fr",
    success_url: `${base}/?view=points&checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/?view=points&checkout=cancelled`,
  });

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new PointsError("checkout_failed", 502);
  }
  const data = (await res.json()) as StripeSessionObject;
  if (!data?.id || !data?.url) {
    throw new PointsError("checkout_failed", 502);
  }

  const livemode = typeof data.livemode === "boolean" ? data.livemode : mode === "live";
  const snapshot = buildPurchaseContractSnapshot({
    sessionId: data.id,
    purchasedAt: nowIso,
    locale: args.locale,
    livemode,
    termsVersion,
    withdrawalPolicyMode: getWithdrawalPolicyMode(process.env),
    pack: {
      id: args.pack.id,
      name: packName,
      basePoints: pricing.basePoints,
      bonusPoints: pricing.bonusPoints,
      totalPoints,
      baseCents: pricing.baseCents,
      finalCents: pricing.finalCents,
      currency: "eur",
      validityDays: args.validityDays,
      promoSummary: pricing.hasBonusPoints
        ? `+${pricing.bonusPoints} bonus`
        : pricing.hasPriceDiscount
          ? `-${pricing.discountPercent}%`
          : "",
    },
    termsAcceptedAt,
    withdrawalWaiverAccepted: waiverAccepted,
    withdrawalWaiverAcceptedAt: waiverAcceptedAt,
    env: process.env,
  });

  // Persist immutable checkout intent server-side (gracefully ignored if migration not yet applied).
  try {
    const db = pointsDb();
    await db.from("stripe_checkout_sessions").upsert(
      {
        session_id: data.id,
        user_id: args.userId,
        pack_id: args.pack.id,
        expected_points: totalPoints,
        expected_cents: pricing.finalCents,
        currency: "eur",
        livemode,
        locale: args.locale,
        terms_version: termsVersion,
        contract_snapshot: snapshot,
        status: "pending",
      },
      { onConflict: "session_id" },
    );
  } catch {
    // Non-fatal on unmigrated environments
  }

  return { id: data.id, url: data.url, finalCents: pricing.finalCents, livemode, snapshot };
}

export async function retrieveStripeCheckoutSession(
  sessionId: string,
): Promise<StripeSessionObject | null> {
  if (!/^cs_[a-zA-Z0-9_]{8,200}$/.test(sessionId)) return null;
  const secretKey = await getRuntimeSecret("STRIPE_SECRET_KEY");
  if (detectStripeMode(secretKey) === "off") return null;

  const res = await fetch(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
    {
      headers: { Authorization: `Bearer ${secretKey}` },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    },
  );
  if (!res.ok) return null;
  return (await res.json()) as StripeSessionObject;
}

/**
 * Atomically claims and delivers the durable contract confirmation email for a fulfilled purchase.
 * Never throws: failed deliveries are recorded in DB so an admin can safely retry without
 * duplicating points or charges.
 */
export async function deliverPurchaseConfirmationEmail(
  sessionId: string,
): Promise<{ attempted: boolean; sent: boolean; reason?: string }> {
  try {
    const db = pointsDb();
    const claimRes = await db.rpc("points_claim_purchase_email", { p_session_id: sessionId });
    if (claimRes.error || !claimRes.data) {
      return { attempted: false, sent: false, reason: "claim_unavailable" };
    }
    const claim = claimRes.data as {
      claimed?: boolean;
      reason?: string;
      buyerEmail?: string;
      contractSnapshot?: PurchaseContractSnapshot;
    };
    if (!claim.claimed) {
      return { attempted: false, sent: claim.reason === "already_sent", reason: claim.reason };
    }

    const buyerEmail = (claim.buyerEmail ?? "").trim();
    const snapshot = claim.contractSnapshot;
    if (!buyerEmail || !snapshot || !snapshot.purchaseRef) {
      await db.rpc("points_complete_purchase_email", {
        p_session_id: sessionId,
        p_status: "skipped",
        p_email_id: null,
        p_error: !buyerEmail ? "missing_buyer_email" : "missing_contract_snapshot",
      });
      return { attempted: true, sent: false, reason: "skipped" };
    }

    const rendered = renderPurchaseConfirmationEmail(snapshot);
    const sendRes = await sendEmail({
      to: buyerEmail,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      idempotencyKey: `purchase-confirm:${sessionId}`,
    });

    if (sendRes.ok) {
      await db.rpc("points_complete_purchase_email", {
        p_session_id: sessionId,
        p_status: "sent",
        p_email_id: sendRes.id,
        p_error: null,
      });
      return { attempted: true, sent: true };
    }

    await db.rpc("points_complete_purchase_email", {
      p_session_id: sessionId,
      p_status: "failed",
      p_email_id: null,
      p_error: sendRes.reason,
    });
    return { attempted: true, sent: false, reason: sendRes.reason };
  } catch {
    return { attempted: false, sent: false, reason: "unexpected_error" };
  }
}

export async function checkAndAlertDelayedCheckout(
  sessionId: string,
  userId: string,
): Promise<{ delayed: boolean; alerted: boolean }> {
  try {
    const db = pointsDb();
    const res = await db
      .from("stripe_checkout_sessions")
      .select("session_id, user_id, pack_id, expected_points, expected_cents, currency, created_at, status, alerted_at")
      .eq("session_id", sessionId)
      .eq("user_id", userId)
      .maybeSingle();
    if (res.error || !res.data) return { delayed: false, alerted: false };

    const row = res.data as {
      created_at: string;
      status: string;
      alerted_at: string | null;
      pack_id: string;
      expected_points: number;
      expected_cents: number;
      currency: string;
    };
    if (row.status !== "pending") return { delayed: false, alerted: false };
    const delayed = isCheckoutSettlementDelayed(row.created_at);
    if (!delayed) return { delayed: false, alerted: false };
    if (row.alerted_at) return { delayed: true, alerted: false };

    const mark = await db
      .from("stripe_checkout_sessions")
      .update({ alerted_at: new Date().toISOString() })
      .eq("session_id", sessionId)
      .is("alerted_at", null)
      .select("session_id");

    if (!mark.error && Array.isArray(mark.data) && mark.data.length > 0) {
      void notifyAdminEmail({
        subject: `[Alerte Stripe] Paiement non soldé après 5 min (${makePurchaseRef(sessionId)})`,
        body: [
          `Une session Checkout Stripe n’est toujours pas soldée après plus de 5 minutes.`,
          `Référence : ${makePurchaseRef(sessionId)}`,
          `Pack : ${row.pack_id} (${row.expected_points} pts · ${(row.expected_cents / 100).toFixed(2)} ${row.currency.toUpperCase()})`,
          `Créée le : ${row.created_at}`,
          `Vérifiez Stripe Dashboard et /api/admin/purchases.`,
        ].join("\n"),
        ctaPath: "/admin",
        ctaLabel: "Ouvrir l’administration",
        idempotencyKey: `delayed-checkout:${sessionId}`,
      });
      return { delayed: true, alerted: true };
    }
    return { delayed: true, alerted: false };
  } catch {
    return { delayed: false, alerted: false };
  }
}

export async function fulfillStripeCheckoutSession(
  session: StripeSessionObject,
): Promise<{ fulfilled: boolean; alreadyFulfilled: boolean; points: number; expiresAt: string | null }> {
  const parsed = parseStripeFulfillmentInput(session);
  if (parsed.status === "unpaid") {
    return { fulfilled: false, alreadyFulfilled: false, points: 0, expiresAt: null };
  }
  if (parsed.status === "invalid_metadata") {
    throw new PointsError("invalid_stripe_metadata", 400);
  }
  const { sessionId, paymentIntent, userId, packId, points, amountCents, currency, livemode } = parsed;

  const db = pointsDb();

  // Cross-validate against stored checkout intent when available.
  let storedSnapshot: PurchaseContractSnapshot | null = null;
  try {
    const intentRes = await db
      .from("stripe_checkout_sessions")
      .select("session_id, user_id, pack_id, expected_points, expected_cents, currency, livemode, contract_snapshot")
      .eq("session_id", sessionId)
      .maybeSingle();
    if (!intentRes.error && intentRes.data) {
      const intent = intentRes.data as StoredCheckoutIntent & { contract_snapshot?: PurchaseContractSnapshot };
      const check = validateStripeSessionAgainstIntent(session, intent);
      if (!check.ok) {
        void notifyAdminEmail({
          subject: `[Alerte Stripe] Écart de validation sur ${makePurchaseRef(sessionId)}`,
          body: [
            `La session Stripe ne correspond pas à l’intention enregistrée.`,
            `Écarts détectés : ${check.mismatches.join(", ")}`,
            `Référence : ${makePurchaseRef(sessionId)}`,
          ].join("\n"),
          ctaPath: "/admin",
          ctaLabel: "Ouvrir l’administration",
          idempotencyKey: `stripe-mismatch:${sessionId}`,
        });
        throw new PointsError("stripe_intent_mismatch", 409);
      }
      if (intent.contract_snapshot && intent.contract_snapshot.purchaseRef) {
        storedSnapshot = intent.contract_snapshot;
      }
    }
  } catch (err) {
    if (err instanceof PointsError) throw err;
    // Gracefully ignore missing table on unmigrated environments
  }

  const { data, error } = await db.rpc("points_fulfill_stripe_purchase", {
    p_session_id: sessionId,
    p_payment_intent: paymentIntent,
    p_user: userId,
    p_pack_id: packId,
    p_points: points,
    p_amount_cents: amountCents,
    p_currency: currency,
    p_livemode: livemode,
  });

  if (error || !data) {
    throw new PointsError("fulfillment_unavailable", 503);
  }

  const alreadyFulfilled = Boolean((data as { alreadyFulfilled?: unknown }).alreadyFulfilled);
  const rpcExpiresAt = (data as { expiresAt?: unknown }).expiresAt;
  const lotId = (data as { lotId?: unknown }).lotId;
  let expiresAt: string | null =
    typeof rpcExpiresAt === "string" && Number.isFinite(Date.parse(rpcExpiresAt))
      ? rpcExpiresAt
      : null;

  if (!expiresAt && typeof lotId === "string" && lotId.length > 0) {
    try {
      const lotRes = await db
        .from("points_lots")
        .select("expires_at")
        .eq("id", lotId)
        .maybeSingle();
      const lotExpiry = (lotRes.data as { expires_at?: string } | null)?.expires_at;
      if (!lotRes.error && lotExpiry && Number.isFinite(Date.parse(lotExpiry))) {
        expiresAt = lotExpiry;
      }
    } catch {
      // Non-critical display metadata
    }
  }

  const customerEmail =
    session.customer_details?.email?.trim() ||
    session.customer_email?.trim() ||
    (await db.auth.admin.getUserById(userId).then((r) => r.data?.user?.email?.trim() || "").catch(() => ""));

  const meta = session.metadata ?? {};
  const locale: "fr" | "en" = meta.locale === "en" ? "en" : "fr";
  const basePoints = Number(meta.base_points || points) || points;
  const bonusPoints = Math.max(0, Number(meta.bonus_points || 0) || 0);
  const baseCents = Number(meta.base_cents || amountCents) || amountCents;
  const validityDays = Math.max(1, Number(meta.validity_days || 365) || 365);
  const termsVersion = (meta.terms_version || TERMS_VERSION).trim();
  const nowIso = new Date().toISOString();

  const finalSnapshot: PurchaseContractSnapshot = storedSnapshot
    ? {
        ...storedSnapshot,
        purchasedAt: storedSnapshot.purchasedAt || nowIso,
        pack: {
          ...storedSnapshot.pack,
          expiresAt: expiresAt ?? storedSnapshot.pack.expiresAt,
        },
      }
    : buildPurchaseContractSnapshot({
        sessionId,
        purchasedAt: nowIso,
        locale,
        livemode,
        termsVersion,
        withdrawalPolicyMode: getWithdrawalPolicyMode(process.env),
        pack: {
          id: packId,
          name: (meta.pack_name || packId).trim(),
          basePoints,
          bonusPoints,
          totalPoints: points,
          baseCents,
          finalCents: amountCents,
          currency,
          validityDays,
          expiresAt,
        },
        termsAcceptedAt: meta.terms_accepted_at || meta.withdrawal_waiver_accepted_at || nowIso,
        withdrawalWaiverAccepted: meta.withdrawal_waiver_accepted !== "false",
        withdrawalWaiverAcceptedAt: meta.withdrawal_waiver_accepted_at || nowIso,
        env: process.env,
      });

  // Record immutable contract snapshot (no-op if already recorded; graceful on unmigrated env).
  let contractRpcAvailable = false;
  try {
    const recRes = await db.rpc("points_record_purchase_contract", {
      p_session_id: sessionId,
      p_purchase_ref: finalSnapshot.purchaseRef,
      p_locale: finalSnapshot.locale,
      p_terms_version: finalSnapshot.termsVersion,
      p_base_points: finalSnapshot.pack.basePoints,
      p_bonus_points: finalSnapshot.pack.bonusPoints,
      p_base_cents: finalSnapshot.pack.baseCents,
      p_validity_days: finalSnapshot.pack.validityDays,
      p_expires_at: expiresAt,
      p_buyer_email: customerEmail,
      p_contract_snapshot: finalSnapshot,
    });
    contractRpcAvailable = !recRes.error;
  } catch {
    contractRpcAvailable = false;
  }

  // Deliver durable confirmation email atomically (idempotent across confirm + webhook).
  if (contractRpcAvailable) {
    await deliverPurchaseConfirmationEmail(sessionId);
  } else if (!alreadyFulfilled && customerEmail) {
    const rendered = renderPurchaseConfirmationEmail(finalSnapshot);
    void sendEmail({
      to: customerEmail,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      idempotencyKey: `purchase-confirm:${sessionId}`,
    });
  }

  if (!alreadyFulfilled) {
    void recordProductEvent(userId, "checkout_completed", {
      packId,
      points,
      amountCents,
      currency,
    });
    const amountFormatted = (amountCents / 100).toFixed(2);
    const formattedPrice = `${amountFormatted} ${currency.toUpperCase()}`;
    void notifyAdminEmail({
      subject: `[Vente Stripe${livemode ? "" : " TEST"}] +${points} pts — ${formattedPrice}`,
      body: [
        `Nouvel achat confirmé via Stripe (${livemode ? "LIVE" : "SANDBOX / TEST"}).`,
        `Référence : ${finalSnapshot.purchaseRef}`,
        `Pack : ${packId} (${points} points)`,
        `Montant : ${formattedPrice}`,
        `Version CGU : ${finalSnapshot.termsVersion}`,
        customerEmail ? `Client : ${customerEmail}` : `User ID : ${userId}`,
      ].join("\n"),
      ctaPath: "/admin",
      ctaLabel: "Ouvrir l’administration",
      idempotencyKey: `admin-sale:${sessionId}`,
    });
  }

  return { fulfilled: true, alreadyFulfilled, points, expiresAt };
}

export async function recordFailedOrExpiredCheckout(event: StripeWebhookEvent): Promise<void> {
  const obj = event.data?.object;
  const sessionId = obj?.id?.trim() || "";
  const nextStatus = event.type === "checkout.session.expired" ? "expired" : "failed";
  try {
    const db = pointsDb();
    if (sessionId) {
      await db
        .from("stripe_checkout_sessions")
        .update({ status: nextStatus })
        .eq("session_id", sessionId)
        .eq("status", "pending");
    }
    if (event.id) {
      await db.from("stripe_reconciliation_events").upsert(
        {
          event_id: event.id,
          event_type: event.type ?? nextStatus,
          session_id: sessionId || null,
          payment_intent_id: typeof obj?.payment_intent === "string" ? obj.payment_intent : null,
          amount_cents: 0,
          points_delta: 0,
          shortfall_points: 0,
          needs_owner_review: false,
          details: { status: nextStatus },
        },
        { onConflict: "event_id", ignoreDuplicates: true },
      );
    }
  } catch {
    // Non-fatal on unmigrated environments
  }
}

export async function reconcileStripeRefundOrDispute(event: StripeWebhookEvent): Promise<void> {
  const obj = event.data?.object;
  const eventId = event.id?.trim() || "";
  const eventType = event.type?.trim() || "charge.refunded";
  const paymentIntent = typeof obj?.payment_intent === "string" ? obj.payment_intent : "";
  const sessionId = obj?.metadata?.session_id?.trim() || "";
  const isDispute = eventType.includes("dispute");
  const cumulativeRefundedCents = isDispute
    ? Number(obj?.amount || 0) || 0
    : Number(obj?.amount_refunded ?? obj?.amount ?? 0) || 0;
  const disputeId = isDispute ? (obj?.id?.trim() || eventId) : null;

  let summaryLine = "Réconciliation enregistrée.";
  try {
    if (eventId) {
      const db = pointsDb();
      const res = await db.rpc("points_reconcile_stripe_refund", {
        p_event_id: eventId,
        p_event_type: eventType,
        p_payment_intent: paymentIntent || null,
        p_session_id: sessionId || null,
        p_cumulative_refunded_cents: cumulativeRefundedCents,
        p_dispute_id: disputeId,
      });
      if (!res.error && res.data) {
        const d = res.data as {
          duplicate?: boolean;
          status?: string;
          clawbackPoints?: number;
          shortfallPoints?: number;
          needsOwnerReview?: boolean;
        };
        if (d.duplicate) return;
        summaryLine = `Statut : ${d.status ?? "unknown"} · Points repris : ${d.clawbackPoints ?? 0} · Reliquat déjà consommé : ${d.shortfallPoints ?? 0}${d.needsOwnerReview ? " (revue propriétaire requise)" : ""}`;
      }
    }
  } catch {
    // Graceful fallback: still send admin email alert
  }

  void notifyAdminEmail({
    subject: `[Stripe ${eventType}] Événement à vérifier`,
    body: [
      `Un événement Stripe de type ${eventType} a été reçu.`,
      eventId ? `Event ID : ${eventId}` : "",
      paymentIntent ? `PaymentIntent : ${paymentIntent}` : "",
      summaryLine,
      `Vérifiez Stripe Dashboard et /api/admin/purchases pour le suivi comptable.`,
    ]
      .filter(Boolean)
      .join("\n"),
    ctaPath: "/admin",
    ctaLabel: "Ouvrir l’administration",
    idempotencyKey: eventId ? `stripe-refund-alert:${eventId}` : undefined,
  });
}
