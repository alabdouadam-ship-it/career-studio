import { z } from "zod";
import { checkOrigin, pointFailure, pointsDb, PointsError, pointsSession } from "@/lib/points/server";

export const runtime = "nodejs";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("toggle"),
    promo_enabled: z.boolean(),
  }),
  z.object({
    action: z.literal("update"),
    promo_enabled: z.boolean(),
    promo_welcome: z.number().int().min(0).max(100000),
    promo_limit: z.number().int().min(1).max(1000000),
    welcome: z.number().int().min(0).max(100000),
  }),
  z.object({
    action: z.literal("reset_counter"),
  }),
]);

const SELECT_COLS = "welcome,validity_days,promo_enabled,promo_welcome,promo_limit,promo_claimed";

export async function GET() {
  try {
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const { data, error } = await pointsDb().from("points_policy").select(SELECT_COLS).eq("id", true).single();
    if (error || !data) throw new PointsError("promo_unavailable", 503);
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return pointFailure(e);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const parsed = actionSchema.safeParse(await request.json());
    if (!parsed.success) throw new PointsError("invalid_request", 400);

    const payload = parsed.data;
    const patch =
      payload.action === "toggle"
        ? { promo_enabled: payload.promo_enabled }
        : payload.action === "reset_counter"
          ? { promo_claimed: 0 }
          : {
              promo_enabled: payload.promo_enabled,
              promo_welcome: payload.promo_welcome,
              promo_limit: payload.promo_limit,
              welcome: payload.welcome,
            };

    const { data, error } = await pointsDb()
      .from("points_policy")
      .update(patch)
      .eq("id", true)
      .select(SELECT_COLS)
      .single();

    if (error || !data) throw new PointsError("promo_unavailable", 503);
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return pointFailure(e);
  }
}
