import {z} from "zod";
import {createClient} from "@/lib/supabase/server";
import {pointsDb,pointsSession,checkOrigin,pointFailure,PointsError} from "@/lib/points/server";
import {analyticsEvent,buildAudienceResponse,ignoreAudience,type AudienceRow} from "@/lib/showcase-analytics";
import {issueAudienceTicket,readAudienceTicket} from "@/lib/showcase-analytics-ticket";
import {ipCaptureEnabled,trustedShowcaseIp} from "@/lib/showcase-ip";
import {showcaseGeo} from "@/lib/showcase-geo";
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex"};
const disabled=()=>process.env.SHOWCASE_ANALYTICS_ENABLED!=="true";
const empty=()=>new Response(null,{status:204,headers});
export async function POST(request:Request){
 try{
  checkOrigin(request);if(disabled()||ignoreAudience(request.headers))return empty();
  const text=await request.text();if(text.length>1500)return empty();const input=JSON.parse(text);const key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!key)return empty();
  const db=pointsDb();const session=await createClient();const {data:{user},error:authError}=await session.auth.getUser();
  if(authError&&authError.name!=="AuthSessionMissingError")return empty();
  if(typeof input.token==="string"){
   const token=z.string().regex(/^[a-f0-9]{64}$/).parse(input.token);
   const {data,error}=await db.from("member_directory").select("id,user_id").eq("share_token",token).eq("kind","profile").eq("active",true).eq("external_enabled",true).maybeSingle();
   if(error||!data||data.user_id===user?.id)return empty();
   return Response.json({tickets:Object.fromEntries(analyticsEvent.options.map(event=>[event,issueAudienceTicket(data.id,event,key)]))},{headers});
  }
  if(typeof input.ticket!=="string")return empty();const ticket=readAudienceTicket(input.ticket,key);if(!ticket)return empty();
  const {data}=await db.from("member_directory").select("user_id").eq("id",ticket.profile).maybeSingle();if(!data||data.user_id===user?.id)return empty();
  const geo=ticket.event==="view"?await showcaseGeo(request.headers):{country:"",region:"",city:""};
  await db.rpc("record_showcase_audience",{p_profile:ticket.profile,p_receipt:ticket.id,p_expires:new Date(ticket.expires).toISOString(),p_event:ticket.event,p_country:geo.country,p_region:geo.region,p_city:geo.city});
  // Optional diagnostics are isolated from the aggregate counters and base actions.
  if(ticket.event==="view"&&ipCaptureEnabled(process.env)){
   const ip=trustedShowcaseIp(request.headers,process.env);
   if(ip){const {error}=await db.rpc("record_showcase_temporary_ip",{p_profile:ticket.profile,p_receipt:ticket.id,p_ip:ip});if(error)console.error("[showcase-ip] storage failed",{code:error.code});}
  }
  return empty();
 }catch{return empty();} // Measurement never blocks the public profile or its actions.
}
export async function GET(request:Request){try{
 const {user}=await pointsSession();const raw=new URL(request.url).searchParams.get("days")??"30";const days=z.enum(["7","30","90"]).parse(raw);
 const db=pointsDb();const {data:profile,error}=await db.from("member_directory").select("id").eq("user_id",user.id).eq("kind","profile").maybeSingle();if(error)throw new PointsError("unavailable");
 const since=new Date(Date.now()-(Number(days)-1)*86400000).toLocaleDateString("en-CA",{timeZone:"Europe/Paris"});
 const rows:AudienceRow[]=[];
 if(profile){for(let offset=0;;offset+=1000){const result=await db.from("showcase_audience_daily").select("day,event,country,region,city,count").eq("profile_id",profile.id).gte("day",since).order("day").order("event").order("country").order("region").order("city").range(offset,offset+999);if(result.error)throw new PointsError("unavailable");rows.push(...result.data as AudienceRow[]);if(result.data.length<1000)break;}}
 return Response.json(buildAudienceResponse(rows,{enabled:!disabled(),geoConfigured:!!process.env.SHOWCASE_GEOIP_PATH&&!!process.env.SHOWCASE_GEOIP_HEADER,periodDays:Number(days)}),{headers});
 }catch(e){return pointFailure(e instanceof z.ZodError?new PointsError("invalid",400):e);}}
