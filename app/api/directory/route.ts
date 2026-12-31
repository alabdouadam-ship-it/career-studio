import {DIRECTORY_DISCOVERY_ENABLED} from "@/lib/discovery";
import {z} from "zod";
import {createClient} from "@/lib/supabase/server";
import {pointsDb,checkOrigin,PointsError,pointFailure} from "@/lib/points/server";
import {accountAccess} from "@/lib/account-access";
import {directoryMutation} from "@/lib/directory";
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow"};
async function userId(){const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new PointsError("unauthorized",401);if(await accountAccess(db)==="account")throw new PointsError("forbidden",403);return user.id;}
export async function GET(request:Request){try{
 const who=await userId();const q=new URL(request.url).searchParams;
 if(q.get("links")==="true"){
 const db=pointsDb();const offset=z.coerce.number().int().min(0).max(1000000).parse(q.get("offset")??0);
 const cv=await db.from("shared_cvs").select("token,label,snapshot",{count:"exact"}).eq("user_id",who).eq("active",true).order("id").range(offset,offset+49);
 const job=await db.from("recruiter_job_shares").select("token,job_id,snapshot,expires_at",{count:"exact"}).eq("user_id",who).eq("active",true).order("id").range(offset,offset+49);
 if(cv.error||job.error)throw new PointsError("unavailable");
 return Response.json({links:[...(cv.data??[]).filter(r=>r.snapshot.documentMode!=="letter").map(r=>({kind:"cv",token:r.token,label:r.label,jobId:null})),...(job.data??[]).filter(r=>!r.expires_at||Date.parse(r.expires_at)>Date.now()).map(r=>({kind:"job",token:r.token,label:r.snapshot.title,jobId:r.job_id}))],more:Math.max(cv.count??0,job.count??0)>offset+50},{headers});
 }
 const params=z.object({own:z.enum(["true","false"]).default("false"),search:z.string().max(200).default(""),location:z.string().max(200).default(""),offset:z.coerce.number().int().min(0).max(1000000).default(0),id:z.string().uuid().optional()}).parse(Object.fromEntries(q));
 if(!DIRECTORY_DISCOVERY_ENABLED&&params.own!=="true")throw new PointsError("not_found",404);
 const {data,error}=await pointsDb().rpc("directory_read",{who,own:params.own==="true",search:params.search,location_filter:params.location,page_offset:params.offset,target:params.id??null});
 if(error)throw new PointsError("unavailable",503);return Response.json(data,{headers});
}catch(e){return pointFailure(e instanceof z.ZodError?new PointsError("invalid_request",400):e);}}
export async function POST(request:Request){try{
 checkOrigin(request);const who=await userId();const raw=await request.text();if(raw.length>180000)throw new PointsError("too_large",413);
 const p=directoryMutation.parse(JSON.parse(raw));const {data,error}=await pointsDb().rpc("directory_write",{who,action:p.action,p});
 if(error)throw new PointsError(error.code==="23505"?"publication_exists":error.message==="STALE"?"record_changed":error.message==="JOB_CLOSED"?"job_closed":"save_failed",409);
 return Response.json({id:data},{headers});
}catch(e){return pointFailure(e instanceof z.ZodError||e instanceof SyntaxError?new PointsError("invalid_request",400):e);}}
