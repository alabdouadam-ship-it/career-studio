import { z } from "zod";
import { pointsSession, pointsDb, PointsError, pointFailure } from "@/lib/points/server";
const query = z.object({ q: z.string().trim().max(200), page: z.coerce.number().int().min(1).max(100000), user: z.string().uuid().nullable() });
export async function GET(request: Request) {
 try {
  if (!(await pointsSession()).admin) throw new PointsError("forbidden",403);
  const params = new URL(request.url).searchParams;
  const input = query.safeParse({ q: params.get("q") ?? "", page: params.get("page") ?? 1, user: params.get("user") });
  if (!input.success) throw new PointsError("invalid_request",400);
  const { data, error } = await pointsDb().rpc("admin_user_directory", { p_search: input.data.user ? "" : input.data.q, p_page: input.data.user ? 1 : input.data.page, p_user: input.data.user });
  if (error) throw new PointsError("directory_unavailable",503);
  if (!data) throw new PointsError("not_found",404);
  const users = data.user ? [data.user] : data.users;
  if (users.length) {
    const state = await pointsDb().from("account_access").select("user_id,mode").in("user_id",users.map((u:{id:string})=>u.id));
    if (state.error) throw new PointsError("directory_unavailable",503);
    for (const user of users) user.access_mode = state.data.find(row=>row.user_id===user.id)?.mode ?? "active";
  }
  return Response.json(data,{headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
 } catch (e) { return pointFailure(e); }
}
