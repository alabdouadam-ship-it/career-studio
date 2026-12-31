import { pointsSession, pointsDb, PointsError, pointFailure } from "@/lib/points/server";
import { z } from "zod";

export async function GET(request: Request) {
  try {
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const params = new URL(request.url).searchParams;
    const input = z.object({ ids: z.array(z.string().uuid()).max(50), emails: z.array(z.string().trim().toLowerCase().email().max(254)).max(50) }).safeParse({ ids: params.getAll("id"), emails: params.getAll("email") });
    if (!input.success) throw new PointsError("invalid_request", 400);
    const { ids, emails } = input.data;
    const { data, error } = ids.length || emails.length
      ? await pointsDb().rpc("admin_presence_members", { p_ids: ids, p_emails: emails })
      : await pointsDb().rpc("admin_presence_count");
    if (error) throw new PointsError("presence_unavailable", 503);
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return pointFailure(error); }
}
