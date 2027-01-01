import { checkOrigin, pointFailure, pointsDb, pointsSession, PointsError } from "@/lib/points/server";
import { notifyAdminEmail } from "@/lib/email";
import {
  createSupabaseDeletionAlertStore,
  reconcileDeletionAlertsOnly,
  retryPendingDeletionAlerts,
} from "@/lib/privacy/deletion-alert";

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    let mode: "retry" | "reconcile_only" = "retry";
    const raw = await request.text().catch(() => "");
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as { mode?: unknown };
      if (parsed?.mode === "reconcile_only") mode = "reconcile_only";
      else if (parsed?.mode !== undefined && parsed?.mode !== "retry") {
        throw new PointsError("invalid", 400);
      }
    }
    const store = createSupabaseDeletionAlertStore(pointsDb());
    if (mode === "reconcile_only") {
      const result = await reconcileDeletionAlertsOnly({ store, limit: 25 });
      return Response.json(
        { mode, ...result },
        { status: result.ok ? 200 : 503, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const result = await retryPendingDeletionAlerts({
      store,
      send: notifyAdminEmail,
      limit: 25,
      includeReconcile: false,
    });
    return Response.json(
      { mode, ...result },
      {
        status: result.listFailed || (result.reconcileFailed && result.checked === 0) ? 503 : 200,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (e) {
    return pointFailure(e);
  }
}
