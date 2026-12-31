import {pointsDb,pointsSession,checkOrigin,PointsError,pointFailure} from "@/lib/points/server";
import {ipCaptureEnabled,trustedShowcaseIp} from "@/lib/showcase-ip";
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex"};
async function ownProfile(){const {user}=await pointsSession();const db=pointsDb();const {data,error}=await db.from("member_directory").select("id").eq("user_id",user.id).eq("kind","profile").maybeSingle();if(error)throw new PointsError("unavailable");return {db,profile:data?.id};}
export async function GET(request:Request){try{
 const {db,profile}=await ownProfile();
 const result=profile?await db.from("showcase_temporary_ips").select("ip,collected_at").eq("profile_id",profile).order("collected_at",{ascending:false}).limit(101):{data:[],error:null};
 if(result.error)throw new PointsError("unavailable");
 return Response.json({enabled:ipCaptureEnabled(process.env),sourceAvailable:!!trustedShowcaseIp(request.headers,process.env),until:process.env.SHOWCASE_IP_CAPTURE_UNTIL??null,configured:!!process.env.SHOWCASE_GEOIP_HEADER&&/^\d+$/.test(process.env.SHOWCASE_GEOIP_INDEX??""),entries:(result.data??[]).slice(0,100),more:(result.data?.length??0)>100},{headers});
 }catch(e){return pointFailure(e);}}
export async function DELETE(request:Request){try{checkOrigin(request);const {db,profile}=await ownProfile();if(profile){const {error}=await db.from("showcase_temporary_ips").delete().eq("profile_id",profile);if(error)throw new PointsError("unavailable");}return Response.json({deleted:true},{headers});}catch(e){return pointFailure(e);}}
