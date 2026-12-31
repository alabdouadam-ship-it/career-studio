import { z } from "zod";
import { checkOrigin, pointsSession, pointsDb, PointsError, pointFailure } from "@/lib/points/server";
const base = { id:z.string().uuid(), userId:z.string().uuid(), days:z.number().int().min(1).max(3650), reason:z.string().trim().min(3).max(500) };
const schema=z.discriminatedUnion("kind",[
 z.object({...base,kind:z.literal("grant"),amount:z.number().int().min(1).max(100000)}).strict(),
 z.object({...base,kind:z.literal("refund"),operationId:z.string().uuid()}).strict(),
]);
export async function GET(request:Request){
 try{
  if(!(await pointsSession()).admin)throw new PointsError("forbidden",403);
  const id=new URL(request.url).searchParams.get("user");
  if(!z.string().uuid().safeParse(id).success)throw new PointsError("invalid_request",400);
  const db=pointsDb();
  const [audit,refunds,policy]=await Promise.all([
   db.from("admin_point_actions").select("id,actor_id,kind,operation_id,amount,validity_days,reason,created_at").eq("user_id",id).order("created_at",{ascending:false}).limit(50),
   db.from("admin_point_actions").select("operation_id").eq("user_id",id).eq("kind","refund").limit(1000),
   db.from("points_policy").select("validity_days,welcome").eq("id",true).single(),
  ]);
  if(audit.error||refunds.error||policy.error)throw new PointsError("admin_points_unavailable");
  return Response.json({actions:audit.data,refunded:refunds.data.map(r=>r.operation_id),policy:policy.data},{headers:{"Cache-Control":"private, no-store"}});
 }catch(e){return pointFailure(e);}
}
export async function POST(request:Request){
 try{
  checkOrigin(request);
  const session=await pointsSession();if(!session.admin)throw new PointsError("forbidden",403);
  const raw=await request.text();if(raw.length>4000)throw new PointsError("invalid_request",400);
  const parsed=schema.safeParse(JSON.parse(raw));if(!parsed.success)throw new PointsError("invalid_request",400);
  const i=parsed.data;
  const {data,error}=await pointsDb().rpc("admin_adjust_points",{p_id:i.id,p_actor:session.user.id,p_user:i.userId,p_kind:i.kind,p_amount:i.kind==='grant'?i.amount:null,p_days:i.days,p_reason:i.reason,p_operation:i.kind==='refund'?i.operationId:null});
  if(error)throw new PointsError(error.code==='23505'?'already_refunded':error.code==='22023'?'invalid_request':error.code==='42501'?'forbidden':'admin_points_unavailable',error.code==='23505'?409:error.code==='22023'?400:error.code==='42501'?403:503);
  return Response.json(data,{headers:{"Cache-Control":"no-store"}});
 }catch(e){return pointFailure(e instanceof SyntaxError?new PointsError('invalid_request',400):e);}
}
