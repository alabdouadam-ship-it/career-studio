import { z } from "zod";
import { checkOrigin, pointFailure, PointsError, pointsSession } from "@/lib/points/server";
import {
  checkAndAlertDelayedCheckout,
  fulfillStripeCheckoutSession,
  retrieveStripeCheckoutSession,
} from "@/lib/stripe";
import { makePurchaseRef } from "@/lib/purchase-contract";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

const bodySchema = z.object({
  sessionId: z.string().trim().regex(/^cs_[a-zA-Z0-9_]{8,200}$/),
}).strict();

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const { user } = await pointsSession();
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) throw new PointsError("invalid_request", 400);

    const session = await retrieveStripeCheckoutSession(parsed.data.sessionId);
    if (!session) throw new PointsError("session_not_found", 404);

    const ownerId = session.metadata?.user_id || session.client_reference_id || "";
    if (ownerId !== user.id) throw new PointsError("forbidden", 403);

    const result = await fulfillStripeCheckoutSession(session);
    if (!result.fulfilled) {
      const delay = await checkAndAlertDelayedCheckout(session.id, user.id);
      return Response.json(
        {
          ok: true,
          fulfilled: false,
          processing: true,
          delayed: delay.delayed,
          points: 0,
          expiresAt: null,
        },
        { headers },
      );
    }

    return Response.json(
      {
        ok: true,
        ...result,
        sessionId: session.id,
        purchaseRef: makePurchaseRef(session.id),
      },
      { headers },
    );
  } catch (e) {
    return pointFailure(e);
  }
}
