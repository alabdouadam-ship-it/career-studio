import { z } from "zod";
import { ACTIONS } from "@/lib/points/catalog";
import { checkOrigin, pointsDb, pointsSession, pointFailure, PointsError, wallet } from "@/lib/points/server";
const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("policy"), welcome: z.number().int().min(0).max(100000), validity_days: z.number().int().min(1).max(3650) }),
  z.object({ kind: z.literal("price"), action: z.string().refine(v => v in ACTIONS), points: z.number().int().min(0).max(100000) }),
  z.object({ kind: z.literal("pack"), id: z.enum(["small","medium","large"]), points: z.number().int().min(1).max(100000), usd_cents: z.number().int().min(1).max(10000000), active: z.boolean() }),
  z.object({ kind: z.literal("grant"), userId: z.string().uuid(), amount: z.number().int().min(1).max(100000), reason: z.string().trim().min(3).max(500), reference: z.string().uuid() }),
]);
export async function GET(request: Request) {
  try {
    if (!(await pointsSession()).admin) throw new PointsError("forbidden",403);
    const target = new URL(request.url).searchParams.get("user");
    if (target) {
      if (!z.string().uuid().safeParse(target).success) throw new PointsError("invalid_request",400);
      const db = pointsDb();
      // Inspection does not grant a welcome lot to accounts that have not visited.
      const account = await db.from("points_accounts").select("user_id").eq("user_id",target).maybeSingle();
      if (!account.data) throw new PointsError("not_found",404);
      const [snapshot, operations] = await Promise.all([
        wallet(target),
        db.from("points_operations").select("id,action,price,state,created_at").eq("user_id",target).order("created_at",{ascending:false}).limit(50),
      ]);
      if (operations.error) throw operations.error;
      return Response.json({balance:snapshot.balance,reserved:snapshot.reserved,history:snapshot.history,operations:operations.data},{headers:{"Cache-Control":"no-store"}});
    }
    const { data, error } = await pointsDb().from("points_packs").select("*").order("points");
    if (error) throw error;
    return Response.json(data,{ headers: { "Cache-Control":"no-store" } });
  } catch (e) { return pointFailure(e); }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const { admin, user } = await pointsSession();
    if (!admin) throw new PointsError("forbidden",403);
    const text = await request.text();
    if (text.length>4000) throw new PointsError("invalid_request",400);
    const input = schema.parse(JSON.parse(text));
    const db = pointsDb();
    let grantDays = 90;
    if (input.kind === "grant") {
      const policy = await db.from("points_policy").select("validity_days").eq("id",true).single();
      if (policy.error) throw policy.error;
      grantDays = policy.data.validity_days;
    }
    const result = input.kind === "grant"
      ? await db.rpc("admin_adjust_points",{p_id:input.reference,p_actor:user.id,p_user:input.userId,p_kind:"grant",p_amount:input.amount,p_days:grantDays,p_reason:input.reason,p_operation:null})
      : await db.rpc("admin_update_settings",{p_actor:user.id,p_kind:input.kind,p_payload:input});
    if (result.error) throw result.error;
    return Response.json({ok:true});
  } catch (e) { return pointFailure(e instanceof z.ZodError ? new PointsError("invalid_request",400) : e); }
}
