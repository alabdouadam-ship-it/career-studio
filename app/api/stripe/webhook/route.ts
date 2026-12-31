import { getRuntimeSecret } from "@/lib/runtime-secrets";
import { verifyStripeSignature } from "@/lib/stripe-shared";
import { fulfillStripeCheckoutSession, type StripeSessionObject } from "@/lib/stripe";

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

    const event = JSON.parse(rawBody) as {
      type?: string;
      data?: { object?: StripeSessionObject };
    };

    if (
      (event.type === "checkout.session.completed" ||
        event.type === "checkout.session.async_payment_succeeded") &&
      event.data?.object
    ) {
      await fulfillStripeCheckoutSession(event.data.object);
    }

    return Response.json({ received: true }, { headers });
  } catch (error) {
    console.error("[stripe-webhook] processing failed:", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "webhook_error" }, { status: 500, headers });
  }
}
