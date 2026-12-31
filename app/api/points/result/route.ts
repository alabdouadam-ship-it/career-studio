import { pointsDb, pointsSession, pointFailure, PointsError } from "@/lib/points/server";
export async function GET(request: Request) {
  try {
    const { user } = await pointsSession();
    const id = new URL(request.url).searchParams.get("id");
    const { data, error } = await pointsDb().from("points_operations").select("action,result,state").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error || !data) throw new PointsError("not_found", 404);
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) { return pointFailure(e); }
}
