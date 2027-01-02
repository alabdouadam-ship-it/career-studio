import { z } from "zod";
import { checkOrigin, pointFailure, pointsDb, PointsError, pointsSession } from "@/lib/points/server";
import { createStripeCheckoutSession } from "@/lib/stripe";
import { effectivePackPrice, effectivePackValidityDays, type PointPack } from "@/lib/points/packs-shared";
import { recordProductEvent } from "@/lib/telemetry";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

const bodySchema = z.object({
  packId: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{1,39}$/),
  locale: z.enum(["fr", "en"]).optional(),
  withdrawalWaiverAccepted: z.literal(true),
}).strict();

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const { user } = await pointsSession();
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) throw new PointsError("invalid_request", 400);

    const siteUrl = process.env.SITE_URL?.trim();
    if (!siteUrl) throw new PointsError("payments_unavailable", 503);

    const db = pointsDb();
    const [packRes, policyRes] = await Promise.all([
      db.from("points_packs").select("*").eq("id", parsed.data.packId).eq("active", true).maybeSingle(),
      db.from("points_policy").select("purchased_validity_days,validity_days").eq("id", true).maybeSingle(),
    ]);

    if (packRes.error) throw new PointsError("payments_unavailable", 503);
    if (!packRes.data) throw new PointsError("pack_unavailable", 404);

    let validityDays = 365;
    if (!policyRes.error && policyRes.data) {
      const row = policyRes.data as { purchased_validity_days?: number; validity_days?: number };
      if (typeof row.purchased_validity_days === "number") {
        validityDays = row.purchased_validity_days;
      } else if (typeof row.validity_days === "number") {
        validityDays = row.validity_days;
      }
    }

    const pack = packRes.data as PointPack;
    const pricing = effectivePackPrice(pack);
    const effectiveValidityDays = effectivePackValidityDays(pack, validityDays);

    const session = await createStripeCheckoutSession({
      userId: user.id,
      userEmail: user.email,
      pack,
      validityDays: effectiveValidityDays,
      locale: parsed.data.locale === "en" ? "en" : "fr",
      siteUrl,
      withdrawalWaiverAcceptedAt: new Date().toISOString(),
    });

    void recordProductEvent(user.id, "checkout_started", { packId: pack.id, points: pricing.totalPoints });
    return Response.json({ url: session.url, sessionId: session.id }, { headers });
  } catch (e) {
    return pointFailure(e);
  }
}
