import { checkOrigin, pointFailure, pointsDb, pointsSession, PointsError } from "@/lib/points/server";
import { notifyAdminEmail } from "@/lib/email";
import { createSupabaseDeletionAlertStore, retryPendingDeletionAlerts } from "@/lib/privacy/deletion-alert";

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const store = createSupabaseDeletionAlertStore(pointsDb());
    const result = await retryPendingDeletionAlerts({
      store,
      send: notifyAdminEmail,
      limit: 25,
    });
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return pointFailure(e);
  }
}
