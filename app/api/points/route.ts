import { checkOrigin, pointFailure, pointsDb, pointsEnabled, pointsSession, wallet, PointsError } from "@/lib/points/server";
import { getStripeStatus } from "@/lib/stripe";
import { getWithdrawalPolicyMode, TERMS_VERSION } from "@/lib/legal/terms-config";
import type { WalletPurchaseSummary } from "@/lib/points/catalog";

export const runtime = "nodejs";

async function loadUserPurchases(userId: string): Promise<WalletPurchaseSummary[]> {
  try {
    const res = await pointsDb()
      .from("stripe_purchases")
      .select("session_id, purchase_ref, pack_id, points, amount_cents, currency, created_at, status, contract_snapshot")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(20);
    if (res.error || !Array.isArray(res.data)) return [];
    return res.data.map((row) => {
      const r = row as {
        session_id: string;
        purchase_ref?: string | null;
        pack_id: string;
        points: number;
        amount_cents: number;
        currency: string;
        created_at: string;
        status?: string | null;
        contract_snapshot?: Record<string, unknown> | null;
      };
      return {
        sessionId: r.session_id,
        purchaseRef: r.purchase_ref || r.session_id.slice(-10).toUpperCase(),
        packId: r.pack_id,
        points: r.points,
        amountCents: r.amount_cents,
        currency: r.currency,
        createdAt: r.created_at,
        status: r.status || "fulfilled",
        hasContract: Boolean(r.contract_snapshot && Object.keys(r.contract_snapshot).length > 0),
      };
    });
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  try {
    const { user, admin } = await pointsSession();
    const before = Number(new URL(request.url).searchParams.get("before")) || undefined;
    const [data, stripe, purchases] = await Promise.all([
      wallet(user.id, before),
      getStripeStatus(),
      loadUserPurchases(user.id),
    ]);
    return Response.json(
      {
        ...data,
        userId: user.id,
        enabled: pointsEnabled(),
        admin,
        paymentsEnabled: stripe.enabled,
        paymentsMode: stripe.mode,
        termsVersion: TERMS_VERSION,
        withdrawalPolicyMode: getWithdrawalPolicyMode(process.env),
        purchases,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return pointFailure(e);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const { user } = await pointsSession();
    const { error } = await pointsDb().from("points_accounts").update({ welcome_seen: true }).eq("user_id", user.id);
    if (error) throw new PointsError("points_unavailable");
    return Response.json({ ok: true });
  } catch (e) {
    return pointFailure(e);
  }
}
