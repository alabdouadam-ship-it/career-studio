import { pointFailure, pointsDb, PointsError, pointsSession } from "@/lib/points/server";
import { renderDurableReceiptHtml, type PurchaseContractSnapshot } from "@/lib/purchase-contract";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const { user } = await pointsSession();
    const url = new URL(request.url);
    const sessionId = (url.searchParams.get("sessionId") ?? "").trim();
    if (!/^cs_[a-zA-Z0-9_]{8,200}$/.test(sessionId)) {
      throw new PointsError("invalid_request", 400);
    }

    const res = await pointsDb()
      .from("stripe_purchases")
      .select("session_id, purchase_ref, contract_snapshot, status, refunded_cents, created_at")
      .eq("session_id", sessionId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (res.error) throw new PointsError("receipt_unavailable", 503);
    if (!res.data) throw new PointsError("not_found", 404);

    const row = res.data as {
      session_id: string;
      purchase_ref?: string | null;
      contract_snapshot?: PurchaseContractSnapshot | null;
      status?: string | null;
      refunded_cents?: number | null;
      created_at?: string | null;
    };

    const snapshot = row.contract_snapshot;
    if (!snapshot || !snapshot.purchaseRef) {
      throw new PointsError("receipt_unavailable", 404);
    }

    const download = url.searchParams.get("download") === "1";
    if (download) {
      const html = renderDurableReceiptHtml(snapshot);
      const safeRef = snapshot.purchaseRef.replace(/[^A-Z0-9-]/gi, "");
      return new Response(html, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Disposition": `attachment; filename="career-studio-confirmation-${safeRef}.html"`,
          "Cache-Control": "private, no-store",
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return Response.json(
      {
        purchaseRef: snapshot.purchaseRef,
        status: row.status ?? "fulfilled",
        refundedCents: row.refunded_cents ?? 0,
        snapshot,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return pointFailure(e);
  }
}
