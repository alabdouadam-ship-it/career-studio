import {createClient} from "@/lib/supabase/server";
import {accountAccess} from "@/lib/account-access";
import {checkOrigin,pointsDb,PointsError,pointFailure} from "@/lib/points/server";
import {personalInput} from "@/lib/exchange-personal";
export async function POST(request:Request){try{
 checkOrigin(request);const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new PointsError("unauthorized",401);if(await accountAccess(db)==="account")throw new PointsError("forbidden",403);
 const raw=await request.text();if(raw.length>35000)throw new PointsError("invalid_request",400);const parsed=personalInput.safeParse(JSON.parse(raw));if(!parsed.success)throw new PointsError("invalid_request",400);
 const i=parsed.data;const {error}=await pointsDb().rpc("recruitment_personal_write",{who:user.id,target:i.id,action:i.action,p:i});if(error)throw new PointsError(["STALE","CLOSED","BLOCKED"].includes(error.message)?error.message:"UNAVAILABLE",409);
 return Response.json({ok:true},{headers:{"Cache-Control":"private, no-store"}});
}catch(e){return pointFailure(e instanceof SyntaxError?new PointsError("invalid_request",400):e);}}
