import { pointsDb, pointsSession, PointsError, pointFailure } from "@/lib/points/server";
import { resolveFailedAlertsStatus, resolvePurgeStatus } from "@/lib/privacy/purge-status";

export async function GET(request: Request) {
  try {
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const page = Number(new URL(request.url).searchParams.get("page") ?? "1");
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new PointsError("invalid", 400);
    const { data, error } = await pointsDb().rpc("admin_purge_preview", { p_page: page });
    if (error) throw new PointsError("purge_unavailable");
    const db = pointsDb();
    const [policy, jobs, pendingAlerts] = await Promise.all([
      db.from("purge_policy").select("enabled").eq("id", true).single(),
      db.from("purge_jobs").select("user_id,state,attempts,started_at,completed_at,expires_at,error_code").order("started_at", { ascending: false }).limit(50),
      db.from("deletion_admin_alerts").select("id", { count: "exact", head: true }).in("status", ["pending", "failed"]),
    ]);
    if (policy.error || jobs.error) throw new PointsError("purge_unavailable");
    const status = resolvePurgeStatus(
      process.env.ACCOUNT_PURGE_ENABLED === "true",
      Boolean(policy.data.enabled),
    );
    const failedAlerts = resolveFailedAlertsStatus(pendingAlerts);
    return Response.json(
      {
        ...data,
        ...status,
        jobs: jobs.data,
        failedAlerts,
        failedAlertsCount: failedAlerts.status === "ok" ? failedAlerts.count : null,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) { return pointFailure(e); }
}
