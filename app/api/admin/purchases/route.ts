import { z } from "zod";
import { checkOrigin, pointFailure, pointsDb, PointsError, pointsSession } from "@/lib/points/server";
import { deliverPurchaseConfirmationEmail } from "@/lib/stripe";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

const retrySchema = z.object({
  action: z.literal("retry_email"),
  sessionId: z.string().trim().regex(/^cs_[a-zA-Z0-9_]{8,200}$/),
}).strict();

export async function GET(request: Request) {
  try {
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const url = new URL(request.url);
    const rawDays = Number(url.searchParams.get("days") || 30);
    const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(365, Math.trunc(rawDays))) : 30;
    const db = pointsDb();

    const [summaryRes, purchasesRes, delayedRes] = await Promise.all([
      db.rpc("points_stripe_reconciliation_summary", { p_days: days }),
      db
        .from("stripe_purchases")
        .select(
          "session_id, purchase_ref, user_id, pack_id, points, amount_cents, currency, livemode, status, refunded_cents, refunded_points, dispute_id, terms_version, confirmation_email_status, confirmation_email_attempts, confirmation_email_last_error, confirmation_email_sent_at, created_at",
        )
        .order("created_at", { ascending: false })
        .limit(50),
      db
        .from("stripe_checkout_sessions")
        .select("session_id, user_id, pack_id, expected_points, expected_cents, currency, status, created_at, alerted_at")
        .eq("status", "pending")
        .lte("created_at", new Date(Date.now() - 5 * 60_000).toISOString())
        .order("created_at", { ascending: true })
        .limit(20),
    ]);

    if (summaryRes.error || purchasesRes.error || delayedRes.error) {
      throw new PointsError("reconciliation_unavailable", 503);
    }

    return Response.json(
      {
        summary: summaryRes.data,
        purchases: purchasesRes.data ?? [],
        delayedPendingCheckouts: delayedRes.data ?? [],
      },
      { headers },
    );
  } catch (e) {
    return pointFailure(e);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const parsed = retrySchema.safeParse(await request.json());
    if (!parsed.success) throw new PointsError("invalid_request", 400);

    const delivery = await deliverPurchaseConfirmationEmail(parsed.data.sessionId);
    return Response.json({ ok: true, ...delivery }, { headers });
  } catch (e) {
    return pointFailure(e);
  }
}
