import {checkOrigin,pointsDb,pointsSession,PointsError,pointFailure} from "@/lib/points/server";
import {allowanceUpdateSchema} from "@/lib/ai/allowance-config";
export async function GET(){try{
 if(!(await pointsSession()).admin)throw new PointsError("forbidden",403);
 const {data,error}=await pointsDb().from("ai_budget_policy").select("daily_attempts,daily_output_tokens,revision").eq("id",true).single();
 if(error)throw new PointsError("allowance_unavailable");
 return Response.json(data,{headers:{"Cache-Control":"private, no-store"}});
}catch(e){return pointFailure(e);}}
export async function POST(request:Request){try{
 checkOrigin(request);const session=await pointsSession();if(!session.admin)throw new PointsError("forbidden",403);
 const raw=await request.text();if(raw.length>2000)throw new PointsError("invalid_request",400);
 const parsed=allowanceUpdateSchema.safeParse(JSON.parse(raw));if(!parsed.success)throw new PointsError("invalid_request",400);
 const p=parsed.data;
 const {error}=await pointsDb().rpc("admin_ai_allowance_update",{p_actor:session.user.id,p_revision:p.revision,p_attempts:p.daily_attempts,p_tokens:p.daily_output_tokens,p_reason:p.reason});
 if(error)throw new PointsError(error.code==="40001"?"settings_changed":"allowance_unavailable",error.code==="40001"?409:503);
 return Response.json({ok:true},{headers:{"Cache-Control":"no-store"}});
}catch(e){return pointFailure(e instanceof SyntaxError?new PointsError("invalid_request",400):e);}}
