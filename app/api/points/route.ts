import { checkOrigin, pointFailure, pointsDb, pointsEnabled, pointsSession, wallet, PointsError } from "@/lib/points/server";
import { getStripeStatus } from "@/lib/stripe";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const { user, admin } = await pointsSession();
    const before = Number(new URL(request.url).searchParams.get("before")) || undefined;
    const [data, stripe] = await Promise.all([wallet(user.id, before), getStripeStatus()]);
    return Response.json({ ...data, userId: user.id, enabled: pointsEnabled(), admin, paymentsEnabled: stripe.enabled, paymentsMode: stripe.mode }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) { return pointFailure(e); }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const { user } = await pointsSession();
    const { error } = await pointsDb().from("points_accounts").update({ welcome_seen: true }).eq("user_id", user.id);
    if (error) throw new PointsError("points_unavailable");
    return Response.json({ ok: true });
  } catch (e) { return pointFailure(e); }
}
