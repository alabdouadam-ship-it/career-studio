import "server-only";
import { getRuntimeSecret, getRuntimeSecretEntry, getRuntimeSecretMeta } from "./runtime-secrets";
import {
  detectStripeMode,
  encodeStripeForm,
  parseStripeFulfillmentInput,
  type StripeMode,
  type StripeWebhookSession,
} from "./stripe-shared";
import { effectivePackPrice, packDisplayName, type PointPack } from "./points/packs-shared";
import { pointsDb, PointsError } from "./points/server";
import { buildSiteUrl, notifyAdminEmail, sendEmail } from "./email";
import { renderEmailHtml } from "./email-shared";
import { recordProductEvent } from "./telemetry";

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
  withdrawalWaiverAcceptedAt?: string;
}): Promise<{ id: string; url: string; finalCents: number }> {
  const secretKey = await getRuntimeSecret("STRIPE_SECRET_KEY");
  if (detectStripeMode(secretKey) === "off") {
    throw new PointsError("payments_unavailable", 503);
  }

  const pricing = effectivePackPrice(args.pack);
  const totalPoints = pricing.totalPoints;
  const name = pricing.hasBonusPoints
    ? args.locale === "en"
      ? `${packDisplayName(args.pack, args.locale)} — ${totalPoints} points (${pricing.basePoints} + ${pricing.bonusPoints} free)`
      : `${packDisplayName(args.pack, args.locale)} — ${totalPoints} points (${pricing.basePoints} + ${pricing.bonusPoints} offerts)`
    : `${packDisplayName(args.pack, args.locale)} — ${totalPoints} points`;
  const description =
    args.locale === "en"
      ? `Career Studio points (valid ${args.validityDays} days · one-time payment)`
      : `Points Career Studio (valable ${args.validityDays} jours · paiement unique)`;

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
    "metadata[points]": String(totalPoints),
    "metadata[base_cents]": String(pricing.baseCents),
    "metadata[final_cents]": String(pricing.finalCents),
    "metadata[withdrawal_waiver_accepted]": "true",
    "metadata[withdrawal_waiver_accepted_at]": args.withdrawalWaiverAcceptedAt ?? new Date().toISOString(),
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
  return { id: data.id, url: data.url, finalCents: pricing.finalCents };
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

  if (!alreadyFulfilled) {
    void recordProductEvent(userId, "checkout_completed", {
      packId,
      points,
      amountCents,
      currency,
    });
    const amountFormatted = (amountCents / 100).toFixed(2);
    const isEur = currency.toLowerCase() === "eur";
    const formattedPrice = isEur ? `${amountFormatted} € EUR` : `$${amountFormatted} USD`;
    const expiryDate = expiresAt
      ? new Date(expiresAt).toLocaleDateString("fr-FR", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      : null;
    const customerEmail =
      session.customer_details?.email?.trim() ||
      session.customer_email?.trim() ||
      (await db.auth.admin.getUserById(userId).then((r) => r.data?.user?.email?.trim() || "").catch(() => ""));

    if (customerEmail) {
      const ctaUrl = buildSiteUrl("/?view=points");
      const body = [
        `Merci pour votre achat sur Career Studio !`,
        "",
        `Crédits ajoutés à votre compte :`,
        `• +${points} points IA`,
        ...(expiryDate ? [`• Validité du lot : jusqu’au ${expiryDate}`] : []),
        `• Montant réglé : ${formattedPrice}${session.livemode ? "" : " (Mode test)"}`,
      ].join("\n");
      void sendEmail({
        to: customerEmail,
        subject: `Confirmation d’achat — +${points} points Career Studio`,
        text: ctaUrl ? `${body}\n\n${ctaUrl}` : body,
        html: renderEmailHtml({
          title: `+${points} points ajoutés à votre compte`,
          body,
          ctaUrl,
          ctaLabel: "Accéder à mes points",
        }),
      });
    }

    void notifyAdminEmail({
      subject: `[Vente Stripe${session.livemode ? "" : " TEST"}] +${points} pts — ${formattedPrice}`,
      body: [
        `Nouvel achat confirmé via Stripe (${session.livemode ? "LIVE" : "SANDBOX / TEST"}).`,
        `Pack : ${packId} (${points} points)`,
        `Montant : ${formattedPrice}`,
        customerEmail ? `Client : ${customerEmail}` : `User ID : ${userId}`,
      ].join("\n"),
      ctaPath: "/admin",
      ctaLabel: "Ouvrir l’administration",
    });
  }

  return { fulfilled: true, alreadyFulfilled, points, expiresAt };
}
