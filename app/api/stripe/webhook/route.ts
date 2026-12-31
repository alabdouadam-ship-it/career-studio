import { getRuntimeSecret } from "@/lib/runtime-secrets";
import {
  processStripeWebhookEvent,
  verifyStripeSignature,
  type StripeWebhookEvent,
} from "@/lib/stripe-shared";
import { fulfillStripeCheckoutSession } from "@/lib/stripe";
import { notifyAdminEmail } from "@/lib/email";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    if (!rawBody || rawBody.length > 262_144) {
      return Response.json({ error: "invalid_payload" }, { status: 400, headers });
    }

    const webhookSecret = await getRuntimeSecret("STRIPE_WEBHOOK_SECRET");
    if (!webhookSecret) {
      return Response.json({ error: "webhook_not_configured" }, { status: 503, headers });
    }

    const sigHeader = request.headers.get("stripe-signature");
    if (!verifyStripeSignature(rawBody, sigHeader, webhookSecret)) {
      return Response.json({ error: "invalid_signature" }, { status: 400, headers });
    }

    const event = JSON.parse(rawBody) as StripeWebhookEvent;

    await processStripeWebhookEvent(event, {
      fulfill: fulfillStripeCheckoutSession,
      onPaymentFailed: (ev) => {
        console.warn("[stripe-webhook] payment failed/expired:", ev.type, ev.data?.object?.id ?? "unknown");
      },
      onRefundOrDispute: (ev) => {
        console.warn("[stripe-webhook] refund/dispute event:", ev.type, ev.id ?? "unknown");
        void notifyAdminEmail({
          subject: `[Stripe ${ev.type}] Événement à vérifier`,
          body: [
            `Un événement Stripe de type ${ev.type ?? "unknown"} a été reçu.`,
            ev.id ? `Event ID : ${ev.id}` : "",
            `Vérifiez le tableau de bord Stripe et l’administration Career Studio si un ajustement de points est nécessaire.`,
          ]
            .filter(Boolean)
            .join("\n"),
          ctaPath: "/admin",
          ctaLabel: "Ouvrir l’administration",
        });
      },
    });

    return Response.json({ received: true }, { headers });
  } catch (error) {
    console.error("[stripe-webhook] processing failed:", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "webhook_error" }, { status: 500, headers });
  }
}
