import {z} from "zod";
import {createClient} from "@/lib/supabase/server";
import {accountAccess} from "@/lib/account-access";
import {accountKind} from "@/lib/account-kind";
import {pointsDb,checkOrigin,PointsError,pointFailure} from "@/lib/points/server";
import {showcaseDraftSchema} from "@/lib/showcase-draft";
const headers={"Cache-Control":"private, no-store"};
async function owner(){const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new PointsError("unauthorized",401);if(await accountAccess(db)==="account"||await accountKind(db)!=="candidate")throw new PointsError("forbidden",403);return user.id;}
export async function GET(){try{const uid=await owner();const {data,error}=await pointsDb().from("showcase_drafts").select("body,sections,revision,updated_at").eq("user_id",uid).maybeSingle();if(error)throw new PointsError("unavailable",503);return Response.json({draft:data},{headers});}catch(e){return pointFailure(e);}}
export async function POST(request:Request){try{checkOrigin(request);const uid=await owner();const raw=await request.text();if(raw.length>500000)throw new PointsError("too_large",413);const p=showcaseDraftSchema.parse(JSON.parse(raw));const db=pointsDb();const value={body:p.body,sections:p.sections,revision:p.revision+1,updated_at:new Date().toISOString()};const result=p.revision===0?await db.from("showcase_drafts").insert({user_id:uid,...value}).select("revision,updated_at").single():await db.from("showcase_drafts").update(value).eq("user_id",uid).eq("revision",p.revision).select("revision,updated_at").maybeSingle();if(result.error||!result.data)throw new PointsError(result.error?.code==="23505"||!result.error?"record_changed":"save_failed",result.error?.code==="23505"||!result.error?409:503);return Response.json(result.data,{headers});}catch(e){return pointFailure(e instanceof z.ZodError||e instanceof SyntaxError?new PointsError("invalid_request",400):e);}}
