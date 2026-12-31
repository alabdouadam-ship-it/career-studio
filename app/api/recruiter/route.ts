import {z} from "zod";
import {createClient} from "@/lib/supabase/server";
import {accountKind} from "@/lib/account-kind";
import {accountAccess} from "@/lib/account-access";
import {pointsDb,checkOrigin,PointsError,pointFailure} from "@/lib/points/server";
import {jobSchema,dossierSchema,candidateDirectoryQuery,literalCandidateSearch} from "@/lib/recruiter";
const headers={"Cache-Control":"private, no-store"};
async function session(){const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new PointsError("unauthorized",401);if(await accountAccess(db)==="account"||await accountKind(db)!=="recruiter")throw new PointsError("forbidden",403);return {db,user};}
export async function GET(request:Request){try{
 const {db}=await session();const query=new URL(request.url).searchParams;const job=query.get("job");
 if(query.get("overview")==="true"){
 const offset=z.coerce.number().int().min(0).max(1000000).parse(query.get("offset")??0);const now=new Date().toISOString();
 const due=()=>db.from("recruiter_candidates").select("id,job_id,name:data->>name,next_action:data->>next_action,reminder_at:data->>reminder_at",{count:"exact"}).not("data->>reminder_at","is",null).lte("data->>reminder_at",now).or("data->>reminder_done.eq.false,data->>reminder_done.is.null");
 const [all,fresh,open,draft,reminders]=await Promise.all([
 db.from("recruiter_candidates").select("id",{count:"exact",head:true}),
 db.from("recruiter_candidates").select("id",{count:"exact",head:true}).eq("data->>status","new"),
 db.from("recruiter_jobs").select("id",{count:"exact",head:true}).eq("data->>status","open"),
 db.from("recruiter_jobs").select("id",{count:"exact",head:true}).eq("data->>status","draft"),
 due().order("data->>reminder_at").order("id").range(offset,offset+7)
 ]);
 if([all,fresh,open,draft,reminders].some(r=>r.error||r.count===null))throw new PointsError("unavailable");
 return Response.json({total:all.count,newCandidates:fresh.count,openJobs:open.count,draftJobs:draft.count,reminders:reminders.data,reminderTotal:reminders.count,updatedAt:now},{headers});
 }
 const selected=query.get("selected");if(selected){z.string().uuid().parse(selected);const target=query.get("candidate");if(target)z.string().uuid().parse(target);const selectedJob=await db.from("recruiter_jobs").select("id,revision,data").eq("id",selected).single();if(selectedJob.error)throw new PointsError("not_found",404);let candidate=null;if(target){const result=await db.from("recruiter_candidates").select("id,revision,data").eq("id",target).eq("job_id",selected).single();if(result.error)throw new PointsError("not_found",404);candidate={...result.data.data,id:result.data.id,revision:result.data.revision};}return Response.json({job:{...selectedJob.data.data,id:selectedJob.data.id,revision:selectedJob.data.revision},candidate},{headers});}
 const offset=Number(query.get("offset")??0);if(!Number.isSafeInteger(offset)||offset<0)throw new PointsError("invalid_request",400);
 const history=query.get("history");
 if(history){if(!z.string().uuid().safeParse(history).success)throw new PointsError("invalid_request",400);
 const {data,error}=await db.from("recruiter_events").select("id,candidate_id,status,created_at").eq("candidate_id",history).order("id",{ascending:false}).range(offset,offset+99);
 if(error)throw new PointsError("unavailable");return Response.json({events:data},{headers});}
 if(query.get("directory")==="candidates"){
 const filters=candidateDirectoryQuery.parse(Object.fromEntries(["search","status","job","offset"].map(k=>[k,query.get(k)??undefined])));const {search,status,job:jobId}=filters;
 let request=db.from("recruiter_candidates").select("id,job_id,revision,name:data->>name,status:data->>status,reminder_at:data->>reminder_at,reminder_done:data->reminder_done,next_action:data->>next_action,job:recruiter_jobs(title:data->>title,company:data->>company)",{count:"exact"});
 if(search)request=request.ilike("data->>name",literalCandidateSearch(search));
 if(status&&status!=="all")request=request.eq("data->>status",status);
 if(jobId&&jobId!=="all")request=request.eq("job_id",jobId);
 const {data,error,count}=await request.order("created_at",{ascending:false}).order("id").range(offset,offset+49);
 if(error)throw new PointsError("unavailable");return Response.json({candidates:data,total:count},{headers});
 }
 if(query.get("all")==="candidates"){const {data,error,count}=await db.from("recruiter_candidates").select("id,revision,data,job:recruiter_jobs(data)",{count:"exact"}).order("created_at",{ascending:false}).order("id").range(offset,offset+99);if(error)throw new PointsError("unavailable");return Response.json({candidates:data.map(r=>({...r.data,id:r.id,revision:r.revision})),total:count,job_titles:Object.fromEntries(data.map(r=>[r.data.job_id,(r.job as unknown as {data:{title:string}})?.data?.title??""]))},{headers});}
 if(job){if(!z.string().uuid().safeParse(job).success)throw new PointsError("invalid_request",400);
 const {data,error,count}=await db.from("recruiter_candidates").select("id,revision,data",{count:"exact"}).eq("job_id",job).order("created_at",{ascending:false}).order("id").range(offset,offset+99);
 if(error)throw new PointsError("unavailable");return Response.json({candidates:data.map(r=>({...r.data,id:r.id,revision:r.revision})),total:count},{headers});}
 const {data,error,count}=await db.from("recruiter_jobs").select("id,revision,data",{count:"exact"}).order("updated_at",{ascending:false}).order("id").range(offset,offset+99);if(error)throw new PointsError("unavailable");
 return Response.json({jobs:data.map(r=>({...r.data,id:r.id,revision:r.revision})),total:count},{headers});
}catch(e){return pointFailure(e instanceof z.ZodError?new PointsError("invalid_request",400):e);}}
export async function POST(request:Request){try{
 checkOrigin(request);const {user}=await session();const raw=await request.text();if(raw.length>150000)throw new PointsError("too_large",413);
 const input=z.discriminatedUnion("action",[
 z.object({action:z.literal("job"),record:jobSchema}),z.object({action:z.literal("candidate"),record:dossierSchema}),
 z.object({action:z.literal("delete"),kind:z.enum(["job","candidate"]),id:z.string().uuid(),revision:z.number().int().positive()}),
 ]).safeParse(JSON.parse(raw));if(!input.success)throw new PointsError("invalid_request",400);const i=input.data;
 const {error}=await pointsDb().rpc("recruiter_write",{p_user:user.id,p_kind:i.action==="delete"?i.kind:i.action,p_id:i.action==="delete"?i.id:i.record.id,p_revision:i.action==="delete"?i.revision:i.record.revision,p_data:i.action==="delete"?null:i.record,p_delete:i.action==="delete"});
 if(error)throw new PointsError(error.code==="40001"?"record_changed":"save_failed",409);return Response.json({ok:true},{headers});
}catch(e){return pointFailure(e instanceof SyntaxError?new PointsError("invalid_request",400):e);}}
