import { pointsDb, pointsSession, PointsError, pointFailure } from "@/lib/points/server";
import { resolveAlertHealthStatus, resolvePurgeStatus } from "@/lib/privacy/purge-status";

export async function GET(request: Request) {
  try {
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const page = Number(new URL(request.url).searchParams.get("page") ?? "1");
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new PointsError("invalid", 400);
    const { data, error } = await pointsDb().rpc("admin_purge_preview", { p_page: page });
    if (error) throw new PointsError("purge_unavailable");
    const db = pointsDb();
    const [policy, jobs, healthRes] = await Promise.all([
      db.from("purge_policy").select("enabled").eq("id", true).single(),
      db.from("purge_jobs").select("user_id,state,attempts,started_at,completed_at,expires_at,error_code").order("started_at", { ascending: false }).limit(50),
      db.rpc("admin_deletion_alerts_health"),
    ]);
    if (policy.error || jobs.error) throw new PointsError("purge_unavailable");
    const status = resolvePurgeStatus(
      process.env.ACCOUNT_PURGE_ENABLED === "true",
      Boolean(policy.data.enabled),
    );
    const alertHealth = resolveAlertHealthStatus({
      data: healthRes.data && typeof healthRes.data === "object" ? (healthRes.data as Record<string, unknown>) : null,
      error: healthRes.error,
    });
    const failedAlerts =
      alertHealth.status === "ok"
        ? ({ status: "ok" as const, count: alertHealth.actionableTotal })
        : ({ status: "unavailable" as const });
    return Response.json(
      {
        ...data,
        ...status,
        jobs: jobs.data,
        alertHealth,
        failedAlerts,
        failedAlertsCount: failedAlerts.status === "ok" ? failedAlerts.count : null,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) { return pointFailure(e); }
}
