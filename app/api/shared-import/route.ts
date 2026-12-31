import {z} from "zod";
import {createHash} from "node:crypto";
import {createClient} from "@/lib/supabase/server";
import {createClient as publicClient} from "@supabase/supabase-js";
import {getSupabaseConfig} from "@/lib/supabase/config";
import {accountKind} from "@/lib/account-kind";
import {accountAccess} from "@/lib/account-access";
import {checkOrigin,PointsError,pointFailure} from "@/lib/points/server";
import {sharedToken,importCv,importJob} from "@/lib/shared-import";
export async function POST(request:Request){try{
 checkOrigin(request);const session=await createClient();const {data:{user}}=await session.auth.getUser();if(!user)throw new PointsError("unauthorized",401);if(await accountAccess(session)==="account")throw new PointsError("forbidden",403);
 const raw=await request.text();if(raw.length>2500)throw new PointsError("invalid_link",400);
 const input=z.object({url:z.string().max(1500),kind:z.enum(["cv","job"])}).parse(JSON.parse(raw));
 if(await accountKind(session)!==(input.kind==="cv"?"recruiter":"candidate"))throw new PointsError("forbidden",403);
 let token:string;try{token=sharedToken(input.url,input.kind,process.env.SITE_URL!);}catch{throw new PointsError("invalid_link",400);}
 const config=getSupabaseConfig();if(!config)throw new PointsError("unavailable");
 // Read the same public snapshot as the shared page; never fetch a submitted URL
 // or use service credentials to bypass publication permissions.
 const db=publicClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(url,init)=>fetch(url,{...init,cache:"no-store"})}});
 const result=await db.rpc(input.kind==="cv"?"read_shared_cv_published":"read_shared_job",{share_token:token});
 if(result.error)throw new PointsError("unavailable");if(!result.data)throw new PointsError("unavailable_link",404);
 let preview;try{preview=input.kind==="cv"?{...importCv(result.data.snapshot),publishedAt:result.data.published_at??null}:importJob(result.data);}catch(e){throw new PointsError(e instanceof Error&&e.message==="not_cv"?"not_cv":"unavailable_link",400);}
 if(preview.text.trim().length<30)throw new PointsError("too_short",400);
 if(preview.text.length>(input.kind==="cv"?39000:29000))throw new PointsError("too_long",400);
 const fingerprint=createHash("sha256").update(JSON.stringify(preview)).digest("hex");return Response.json({...preview,fingerprint},{headers:{"Cache-Control":"private, no-store"}});
 }catch(e){return pointFailure(e instanceof z.ZodError||e instanceof SyntaxError?new PointsError("invalid_link",400):e);}}
