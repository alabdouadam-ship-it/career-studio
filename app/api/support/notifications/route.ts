import {z} from "zod";
import {createClient} from "@/lib/supabase/server";
import {pointsDb,checkOrigin,PointsError,pointFailure} from "@/lib/points/server";
const headers={"Cache-Control":"private, no-store"};
async function user(){const {data,error}=await (await createClient()).auth.getUser();if(error||!data.user)throw new PointsError("unauthorized",401);return data.user;}
export async function GET(){try{
 const current=await user();const {data,error}=await pointsDb().rpc("support_notification_summary",{p_user:current.id});
 if(error)throw new PointsError("support_unavailable");return Response.json(data,{headers});
}catch(e){return pointFailure(e);}}
export async function POST(request:Request){try{
 checkOrigin(request);const current=await user();const raw=await request.text();if(raw.length>1000)throw new PointsError("invalid_request",400);
 const input=z.object({requestId:z.string().uuid(),through:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)}).strict().safeParse(JSON.parse(raw));
 if(!input.success)throw new PointsError("invalid_request",400);
 const {error}=await pointsDb().rpc("support_mark_read",{p_user:current.id,p_request:input.data.requestId,p_through:input.data.through});
 if(error)throw new PointsError("support_unavailable");return Response.json({ok:true},{headers});
}catch(e){return pointFailure(e instanceof SyntaxError?new PointsError("invalid_request",400):e);}}
