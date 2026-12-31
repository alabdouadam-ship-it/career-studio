import { checkOrigin, pointsDb, pointsSession } from "@/lib/points/server";
import { routingSchema, routingExample, routingReadiness } from "@/lib/ai/routing-config";
import { routingEnabled } from "@/lib/ai/routing-server";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export async function GET(){
  try{
    if(!(await pointsSession()).admin)return json({error:"forbidden"},403);
    const db=pointsDb();
    const [settings,health,attempts]=await Promise.all([
      db.from("ai_routing_config").select("config,updated_at").eq("id",true).single(),
      db.from("ai_route_health").select("*").gt("blocked_until",new Date().toISOString()),
      db.from("ai_route_attempts").select("key_id,target_id,provider,outcome,elapsed_ms,created_at,lease_until,finished_at").gte("created_at",new Date(Date.now()-7*86400000).toISOString()).order("created_at",{ascending:false}).limit(200),
    ]);
    if(settings.error||health.error||attempts.error)return json({error:"unavailable"},503);
    const config=routingSchema.parse(settings.data.config);
    return json({asOf:new Date().toISOString(),config,version:settings.data.updated_at,enabled:routingEnabled(),readiness:routingReadiness(config,process.env),keys:config.keys.map(k=>({id:k.id,configured:Boolean(process.env[k.secretEnv]?.trim())})),health:health.data,attempts:attempts.data,example:routingExample});
  }catch{return json({error:"unavailable"},503);}
}
export async function POST(request:Request){
  try{
    checkOrigin(request);
    const session=await pointsSession();if(!session.admin)return json({error:"forbidden"},403);
    const raw=await request.text();if(raw.length>64000)return json({error:"too_large"},413);
    const body=JSON.parse(raw);
    const db=pointsDb();
    if(typeof body.reset==="string"&&/^(key|group|target|provider):[a-zA-Z0-9_-]{1,60}$/.test(body.reset)){
      const {error}=await db.rpc("admin_update_settings",{p_actor:session.user.id,p_kind:"reset",p_payload:{scope:body.reset}});
      return json(error?{error:"unavailable"}:{ok:true},error?503:200);
    }
    const parsed=routingSchema.safeParse(body.config);
    if(!parsed.success)return json({error:"invalid_configuration",details:parsed.error.issues.map(i=>i.message)},400);
    if(typeof body.version!=="string")return json({error:"conflict"},409);
    const {error}=await db.rpc("admin_update_settings",{p_actor:session.user.id,p_kind:"routing",p_payload:parsed.data,p_version:body.version});
    if(error)return json({error:error.code==="40001"?"conflict":"unavailable"},error.code==="40001"?409:503);
    return json({ok:true});
  }catch{return json({error:"unavailable"},503);}
}
