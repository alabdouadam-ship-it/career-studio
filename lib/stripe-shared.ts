import { createHmac, timingSafeEqual } from "node:crypto";

export type StripeMode = "live" | "test" | "off";

export function detectStripeMode(secretKey: string | null | undefined): StripeMode {
  const key = (secretKey ?? "").trim();
  if (!key) return "off";
  if (key.startsWith("sk_live_") || key.startsWith("rk_live_")) return "live";
  if (key.startsWith("sk_test_") || key.startsWith("rk_test_")) return "test";
  return "off";
}

/** Verifies Stripe's `Stripe-Signature` header (`t=...,v1=...`) using HMAC-SHA256 + constant-time comparison. */
export function verifyStripeSignature(
  rawBody: string,
  header: string | null | undefined,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = 300,
): boolean {
  const cleanSecret = secret.trim();
  if (!header || !cleanSecret) return false;

  let timestamp = NaN;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k === "t" && /^\d+$/.test(v)) timestamp = Number(v);
    else if (k === "v1" && /^[0-9a-fA-F]{64}$/.test(v)) signatures.push(v.toLowerCase());
  }

  if (!Number.isFinite(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSec - timestamp) > toleranceSec) return false;

  const expected = createHmac("sha256", cleanSecret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "hex");

  for (const sig of signatures) {
    const sigBuf = Buffer.from(sig, "hex");
    if (sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

export function encodeStripeForm(params: Record<string, string | undefined>): string {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) form.append(k, v);
  }
  return form.toString();
}

export type StripeWebhookSession = {
  id: string;
  url?: string | null;
  status?: string | null;
  payment_status?: string | null;
  payment_intent?: string | null;
  charge?: string | null;
  reason?: string | null;
  amount?: number | null;
  amount_refunded?: number | null;
  client_reference_id?: string | null;
  customer_email?: string | null;
  customer_details?: { email?: string | null } | null;
  amount_total?: number | null;
  currency?: string | null;
  livemode?: boolean;
  metadata?: Record<string, string | undefined> | null;
};

export type StripeWebhookEvent = {
  id?: string;
  type?: string;
  data?: { object?: StripeWebhookSession };
};

export type StripeFulfillmentInput =
  | { status: "unpaid" }
  | { status: "invalid_metadata" }
  | {
      status: "valid";
      sessionId: string;
      paymentIntent: string;
      userId: string;
      packId: string;
      points: number;
      amountCents: number;
      currency: string;
      livemode: boolean;
    };

const STRIPE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseStripeFulfillmentInput(
  session: StripeWebhookSession | null | undefined,
): StripeFulfillmentInput {
  if (!session?.id || session.payment_status !== "paid") {
    return { status: "unpaid" };
  }
  const userId = session.metadata?.user_id || session.client_reference_id || "";
  const packId = (session.metadata?.pack_id || "").trim();
  const points = Number(session.metadata?.points || 0);
  const amountCents = Number(session.amount_total || 0);

  if (
    !STRIPE_UUID_RE.test(userId) ||
    !packId ||
    !Number.isInteger(points) ||
    points < 1 ||
    !Number.isInteger(amountCents) ||
    amountCents < 1
  ) {
    return { status: "invalid_metadata" };
  }

  return {
    status: "valid",
    sessionId: session.id,
    paymentIntent: typeof session.payment_intent === "string" ? session.payment_intent : "",
    userId,
    packId,
    points,
    amountCents,
    currency: session.currency || "eur",
    livemode: Boolean(session.livemode),
  };
}

export type StripeEventCategory = "fulfill" | "payment_failed" | "refund_or_dispute" | "ignore";

export function classifyStripeWebhookEvent(event: StripeWebhookEvent | null | undefined): StripeEventCategory {
  switch (event?.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return "fulfill";
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired":
      return "payment_failed";
    case "charge.refunded":
    case "charge.dispute.created":
      return "refund_or_dispute";
    default:
      return "ignore";
  }
}

export type StripeWebhookProcessResult = {
  action: "fulfilled" | "duplicate" | "unpaid" | "payment_failed" | "refund_or_dispute" | "ignored";
  points: number;
};

export async function processStripeWebhookEvent(
  event: StripeWebhookEvent,
  handlers: {
    fulfill: (
      session: StripeWebhookSession,
    ) => Promise<{ fulfilled: boolean; alreadyFulfilled: boolean; points: number }>;
    onPaymentFailed?: (event: StripeWebhookEvent) => void | Promise<void>;
    onRefundOrDispute?: (event: StripeWebhookEvent) => void | Promise<void>;
  },
): Promise<StripeWebhookProcessResult> {
  const category = classifyStripeWebhookEvent(event);
  if (category === "fulfill") {
    if (!event.data?.object) {
      return { action: "ignored", points: 0 };
    }
    const res = await handlers.fulfill(event.data.object);
    if (!res.fulfilled) {
      return { action: "unpaid", points: 0 };
    }
    return {
      action: res.alreadyFulfilled ? "duplicate" : "fulfilled",
      points: res.alreadyFulfilled ? 0 : res.points,
    };
  }
  if (category === "payment_failed") {
    await handlers.onPaymentFailed?.(event);
    return { action: "payment_failed", points: 0 };
  }
  if (category === "refund_or_dispute") {
    await handlers.onRefundOrDispute?.(event);
    return { action: "refund_or_dispute", points: 0 };
  }
  return { action: "ignored", points: 0 };
}
