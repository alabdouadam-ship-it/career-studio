import {createHash} from "node:crypto";
import {z} from "zod";
import {createClient} from "@/lib/supabase/server";
import {createClient as publicClient} from "@supabase/supabase-js";
import {getSupabaseConfig} from "@/lib/supabase/config";
import {accountKind} from "@/lib/account-kind";
import {accountAccess} from "@/lib/account-access";
import {pointsDb,checkOrigin,PointsError,pointFailure} from "@/lib/points/server";
import {interactionInput,interactionErrors} from "@/lib/recruitment-interactions";
import {sharedCvSchema} from "@/lib/career/sharing";
import {importCv,importJob} from "@/lib/shared-import";
import {notifyExchangeActivity} from "@/lib/email-notifications";
const headers={"Cache-Control":"private, no-store"};
async function actor(){const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new PointsError("unauthorized",401);if(await accountAccess(db)==="account")throw new PointsError("forbidden",403);return {db,user,kind:await accountKind(db)};}
export async function GET(request:Request){try{
 const {db,user,kind}=await actor();const q=new URL(request.url).searchParams;
 if(q.get("choices")==="true"){
 const offset=z.coerce.number().int().min(0).max(1000000).parse(q.get("offset")??0);
 const result=kind==="candidate"?await db.from("shared_cvs").select("token,label,published_at",{count:"exact"}).eq("user_id",user.id).eq("active",true).or("snapshot->>documentMode.is.null,snapshot->>documentMode.neq.letter").order("published_at",{ascending:false}).order("id").range(offset,offset+49):await pointsDb().from("recruiter_job_shares").select("token,title:snapshot->>title,company:snapshot->>company",{count:"exact"}).eq("user_id",user.id).eq("active",true).or("expires_at.is.null,expires_at.gt."+new Date().toISOString()).order("updated_at",{ascending:false}).order("id").range(offset,offset+49);
 if(result.error)throw new PointsError("UNAVAILABLE");return Response.json({items:result.data,total:result.count},{headers});
 }
 if(q.get("dossier")){
 const dossier=z.string().uuid().parse(q.get("dossier"));if(kind!=="recruiter")throw new PointsError("forbidden",403);
 const {data,error}=await pointsDb().from("recruitment_exchanges").select("id").eq("recruiter_id",user.id).eq("dossier_id",dossier).maybeSingle();if(error)throw new PointsError("UNAVAILABLE");return Response.json({id:data?.id??null},{headers});
 }
 const id=q.get("id");if(id)z.string().uuid().parse(id);const offset=z.coerce.number().int().min(0).max(1000000).parse(q.get("offset")??0);
 if(!id){const {data,error}=await pointsDb().rpc("recruitment_inbox",{who:user.id,search:z.string().max(200).parse(q.get("search")??""),status:z.enum(["all","invited","applied","declined","withdrawn","received","reviewing","interview","closed"]).parse(q.get("status")??"all"),archived:q.get("archived")==="true",unread_only:q.get("unread")==="true",page_offset:offset});if(error)throw new PointsError("UNAVAILABLE");return Response.json(data,{headers});}
 const {data,error}=await pointsDb().rpc("recruitment_read",{who:user.id,target:id,page_offset:offset});if(error)throw new PointsError("UNAVAILABLE");
 const personal=await pointsDb().from("recruitment_personal").select("notes,report,preferences,revision,archived").eq("user_id",user.id).eq("exchange_id",id).maybeSingle();if(personal.error)throw new PointsError("UNAVAILABLE");
 return Response.json({...data,personal:personal.data??{notes:"",report:"",preferences:"",revision:0,archived:false}},{headers});
 }catch(e){return pointFailure(e instanceof z.ZodError?new PointsError("invalid_request",400):e);}}
export async function POST(request:Request){try{
 checkOrigin(request);const {user,kind}=await actor();const raw=await request.text();if(raw.length>10000)throw new PointsError("invalid_request",400);const input=interactionInput.parse(JSON.parse(raw));
 const recruiter=["invite","status","request","cv_accept","cv_decline","calendar"].includes(input.action);
 const candidate=["apply","decline","withdraw","reply","cv_update"].includes(input.action);
 if((recruiter&&kind!=="recruiter")||(candidate&&kind!=="candidate"))throw new PointsError("forbidden",403);
 let p:Record<string,unknown>={...input};
 if(["apply","invite","cv_update"].includes(input.action)){
 const cfg=getSupabaseConfig();if(!cfg)throw new PointsError("UNAVAILABLE");const pub=publicClient(cfg.url,cfg.key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(url,init)=>fetch(url,{...init,cache:"no-store"})}});
 const cv=await pub.rpc("read_shared_cv_published",{share_token:input.cv_token});if(cv.error)throw new PointsError("UNAVAILABLE");if(!cv.data)throw new PointsError("LINK_UNAVAILABLE",400);
 let c;let publicCv;try{publicCv=sharedCvSchema.parse(cv.data.snapshot);c=importCv(publicCv);}catch{throw new PointsError("LINK_UNAVAILABLE",400);}if(c.text.length<30||c.text.length>40000)throw new PointsError("INVALID_DOCUMENT",400);
 let job=null;let j=null;if(input.action!=="cv_update"){const r=await pub.rpc("read_shared_job",{share_token:input.job_token});if(r.error)throw new PointsError("UNAVAILABLE");if(!r.data)throw new PointsError("LINK_UNAVAILABLE",400);job=r.data;j=importJob(job);}
 const fingerprint=createHash("sha256").update(JSON.stringify([cv.data,job])).digest("hex");
 if(input.preview)return Response.json({cv:c.text,name:c.name,letter:publicCv.letter,job:j?.text??"",fingerprint,publishedAt:cv.data.published_at},{headers});
 if(input.fingerprint!==fingerprint)throw new PointsError("PUBLICATION_CHANGED",409);
 p={...input,cv_snapshot:cv.data.snapshot,cv_text:c.text,job_snapshot:job};
 }
 const {data,error}=await pointsDb().rpc("recruitment_interact",{who:user.id,action:input.action,p});
 if(error)throw new PointsError(Object.hasOwn(interactionErrors,error.message)?error.message:"UNAVAILABLE",409);
 const exchangeId=typeof data==="string"?data:"exchange_id" in input && typeof input.exchange_id==="string"?input.exchange_id:"";
 if(exchangeId && ["invite","apply","request","reply"].includes(input.action)){
  const preview="message" in input && typeof input.message==="string"?input.message:undefined;
  void notifyExchangeActivity({exchangeId,actorKind:kind==="recruiter"?"recruiter":"candidate",action:input.action,preview});
 }
 return Response.json({id:data},{headers});
 }catch(e){return pointFailure(e instanceof z.ZodError||e instanceof SyntaxError?new PointsError("invalid_request",400):e);}}
