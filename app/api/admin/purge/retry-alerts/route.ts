import { checkOrigin, pointFailure, pointsDb, pointsSession, PointsError } from "@/lib/points/server";
import { notifyAdminEmail } from "@/lib/email";
import {
  createSupabaseDeletionAlertStore,
  reconcileDeletionAlertsOnly,
  retryPendingDeletionAlerts,
} from "@/lib/privacy/deletion-alert";
import { RETRY_ALERTS_BATCH_LIMIT } from "@/lib/privacy/purge-status";

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const raw = await request.text().catch(() => "");
    if (!raw.trim()) {
      throw new PointsError("invalid", 400);
    }
    let parsed: { mode?: unknown } | null = null;
    try {
      parsed = JSON.parse(raw) as { mode?: unknown };
    } catch {
      throw new PointsError("invalid", 400);
    }
    if (parsed?.mode !== "retry" && parsed?.mode !== "reconcile_only") {
      throw new PointsError("invalid", 400);
    }
    const mode = parsed.mode;
    const store = createSupabaseDeletionAlertStore(pointsDb());
    if (mode === "reconcile_only") {
      const result = await reconcileDeletionAlertsOnly({ store, limit: RETRY_ALERTS_BATCH_LIMIT });
      return Response.json(
        { mode, batchLimit: RETRY_ALERTS_BATCH_LIMIT, ...result },
        { status: result.ok ? 200 : 503, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const result = await retryPendingDeletionAlerts({
      store,
      send: notifyAdminEmail,
      limit: RETRY_ALERTS_BATCH_LIMIT,
      includeReconcile: false,
    });
    return Response.json(
      { mode, batchLimit: RETRY_ALERTS_BATCH_LIMIT, ...result },
      {
        status: result.listFailed || (result.reconcileFailed && result.checked === 0) ? 503 : 200,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (e) {
    return pointFailure(e);
  }
}
