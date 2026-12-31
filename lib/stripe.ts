import "server-only";
import { getRuntimeSecret, getRuntimeSecretEntry, getRuntimeSecretMeta } from "./runtime-secrets";
import { detectStripeMode, encodeStripeForm, type StripeMode } from "./stripe-shared";
import { effectivePackPrice, packDisplayName, type PointPack } from "./points/packs-shared";
import { packFreeVoiceMinutes } from "./points/catalog";
import { pointsDb, PointsError } from "./points/server";
import { buildSiteUrl, notifyAdminEmail, sendEmail } from "./email";
import { renderEmailHtml } from "./email-shared";

export type StripeStatus = {
  enabled: boolean;
  mode: StripeMode;
  version: string | null;
  webhookConfigured: boolean;
  webhookVersion: string | null;
};

export type StripeSessionObject = {
  id: string;
  url?: string | null;
  status?: string | null;
  payment_status?: string | null;
  payment_intent?: string | null;
  client_reference_id?: string | null;
  customer_email?: string | null;
  customer_details?: { email?: string | null } | null;
  amount_total?: number | null;
  currency?: string | null;
  livemode?: boolean;
  metadata?: Record<string, string | undefined> | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
}): Promise<{ id: string; url: string; finalCents: number }> {
  const secretKey = await getRuntimeSecret("STRIPE_SECRET_KEY");
  if (detectStripeMode(secretKey) === "off") {
    throw new PointsError("payments_unavailable", 503);
  }

  const pricing = effectivePackPrice(args.pack);
  const voiceMins = packFreeVoiceMinutes(args.pack.points);
  const name = `${packDisplayName(args.pack, args.locale)} — ${args.pack.points} points`;
  const description =
    args.locale === "en"
      ? `Career Studio points (+${voiceMins} free voice min · valid ${args.validityDays} days · one-time payment)`
      : `Points Career Studio (+${voiceMins} min audio offertes · valable ${args.validityDays} jours · paiement unique)`;

  const base = args.siteUrl.replace(/\/$/, "");
  const body = encodeStripeForm({
    mode: "payment",
    client_reference_id: args.userId,
    customer_email: args.userEmail?.trim() || undefined,
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(pricing.finalCents),
    "line_items[0][price_data][product_data][name]": name.slice(0, 180),
    "line_items[0][price_data][product_data][description]": description.slice(0, 300),
    "line_items[0][quantity]": "1",
    "metadata[user_id]": args.userId,
    "metadata[pack_id]": args.pack.id,
    "metadata[points]": String(args.pack.points),
    "metadata[base_cents]": String(pricing.baseCents),
    "metadata[final_cents]": String(pricing.finalCents),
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
  if (!session?.id || session.payment_status !== "paid") {
    return { fulfilled: false, alreadyFulfilled: false, points: 0, expiresAt: null };
  }

  const userId = session.metadata?.user_id || session.client_reference_id || "";
  const packId = session.metadata?.pack_id || "";
  const points = Number(session.metadata?.points || 0);
  const amountCents = Number(session.amount_total || 0);

  if (
    !UUID_RE.test(userId) ||
    !packId ||
    !Number.isInteger(points) ||
    points < 1 ||
    !Number.isInteger(amountCents) ||
    amountCents < 1
  ) {
    throw new PointsError("invalid_stripe_metadata", 400);
  }

  const db = pointsDb();
  const { data, error } = await db.rpc("points_fulfill_stripe_purchase", {
    p_session_id: session.id,
    p_payment_intent: typeof session.payment_intent === "string" ? session.payment_intent : "",
    p_user: userId,
    p_pack_id: packId,
    p_points: points,
    p_amount_cents: amountCents,
    p_currency: session.currency || "usd",
    p_livemode: Boolean(session.livemode),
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
    const voiceMins = packFreeVoiceMinutes(points);
    const amountUsd = (amountCents / 100).toFixed(2);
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
        `• +${voiceMins} minutes audio offertes`,
        ...(expiryDate ? [`• Validité du lot : jusqu’au ${expiryDate}`] : []),
        `• Montant réglé : $${amountUsd} USD${session.livemode ? "" : " (Mode test)"}`,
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
      subject: `[Vente Stripe${session.livemode ? "" : " TEST"}] +${points} pts — $${amountUsd}`,
      body: [
        `Nouvel achat confirmé via Stripe (${session.livemode ? "LIVE" : "SANDBOX / TEST"}).`,
        `Pack : ${packId} (${points} points · +${voiceMins} min audio)`,
        `Montant : $${amountUsd} USD`,
        customerEmail ? `Client : ${customerEmail}` : `User ID : ${userId}`,
      ].join("\n"),
      ctaPath: "/admin",
      ctaLabel: "Ouvrir l’administration",
    });
  }

  return { fulfilled: true, alreadyFulfilled, points, expiresAt };
}
