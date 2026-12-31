import { pointsDb, pointsSession, pointFailure, PointsError } from "@/lib/points/server";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function GET(request: Request) {
  try {
    const { user } = await pointsSession();
    const id = new URL(request.url).searchParams.get("id");
    if (!id || !UUID.test(id)) throw new PointsError("invalid_request", 400);
    const { data, error } = await pointsDb().from("points_operations").select("action,result,state").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error || !data) throw new PointsError("not_found", 404);
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) { return pointFailure(e); }
}
