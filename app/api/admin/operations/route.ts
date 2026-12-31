import {z} from 'zod';
import {pointsDb,pointsSession,checkOrigin,PointsError,pointFailure,pointsEnabled} from '@/lib/points/server';
import {routingEnabled} from '@/lib/ai/routing-server';
import {routingSchema} from '@/lib/ai/routing-config';
export async function GET(){try{
 if(!(await pointsSession()).admin)throw new PointsError('forbidden',403);const db=pointsDb();
 const [snapshot,settings]=await Promise.all([db.rpc('admin_operations_snapshot'),db.from('ai_routing_config').select('config').eq('id',true).single()]);
 if(snapshot.error||settings.error)throw new PointsError('operations_unavailable');const config=routingSchema.parse(settings.data.config);
 return Response.json({...snapshot.data,routingEnabled:routingEnabled(),pointsEnabled:pointsEnabled(),keys:config.keys.map(k=>({id:k.id,provider:k.provider,enabled:k.enabled,configured:Boolean(process.env[k.secretEnv]?.trim())})),enabledTargets:config.targets.filter(t=>t.enabled).length,readyTargets:config.targets.filter(t=>t.enabled&&t.keyIds.some(id=>config.keys.some(k=>k.id===id&&k.enabled&&Boolean(process.env[k.secretEnv]?.trim())))).length},{headers:{'Cache-Control':'private, no-store'}});
}catch(e){return pointFailure(e);}}
export async function POST(request:Request){try{
 checkOrigin(request);const s=await pointsSession();if(!s.admin)throw new PointsError('forbidden',403);
 const raw=await request.text();if(raw.length>2000)throw new PointsError('invalid_request',400);
 const parsed=z.object({ai_paused:z.boolean(),error_percent:z.number().int().min(1).max(100),capacity_percent:z.number().int().min(1).max(100),version:z.string().datetime({offset:true})}).strict().safeParse(JSON.parse(raw));if(!parsed.success)throw new PointsError('invalid_request',400);
 const {version,...payload}=parsed.data;const {error}=await pointsDb().rpc('admin_update_settings',{p_actor:s.user.id,p_kind:'operations',p_payload:payload,p_version:version});
 if(error)throw new PointsError(error.code==='40001'?'settings_changed':'operations_unavailable',409);return Response.json({ok:true},{headers:{'Cache-Control':'no-store'}});
}catch(e){return pointFailure(e instanceof SyntaxError?new PointsError('invalid_request',400):e);}}
