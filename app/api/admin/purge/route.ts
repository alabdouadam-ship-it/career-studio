import { pointsDb, pointsSession, PointsError, pointFailure } from "@/lib/points/server";
export async function GET(request: Request) {
  try {
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const page = Number(new URL(request.url).searchParams.get("page") ?? "1");
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new PointsError("invalid", 400);
    const { data, error } = await pointsDb().rpc("admin_purge_preview", { p_page: page });
    if (error) throw new PointsError("purge_unavailable");
    const db = pointsDb();
    const [policy,jobs]=await Promise.all([db.from("purge_policy").select("enabled").eq("id",true).single(),db.from("purge_jobs").select("user_id,state,attempts,started_at,completed_at,expires_at,error_code").order("started_at",{ascending:false}).limit(50)]);
    if(policy.error||jobs.error)throw new PointsError("purge_unavailable");
    return Response.json({...data,enabled:process.env.ACCOUNT_PURGE_ENABLED==="true"&&policy.data.enabled,jobs:jobs.data}, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) { return pointFailure(e); }
}
