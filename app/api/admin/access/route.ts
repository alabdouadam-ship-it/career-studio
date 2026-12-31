import {z} from 'zod';
import {pointsDb,pointsSession,checkOrigin,PointsError,pointFailure} from '@/lib/points/server';
const schema=z.object({id:z.string().uuid(),userId:z.string().uuid(),mode:z.enum(['active','ai','account']),links:z.boolean(),reason:z.string().trim().min(3).max(500),revision:z.number().int().min(0)}).strict();
export async function GET(request:Request){try{
 if(!(await pointsSession()).admin)throw new PointsError('forbidden',403);
 const id=new URL(request.url).searchParams.get('user');if(!z.string().uuid().safeParse(id).success)throw new PointsError('invalid_request',400);
 const db=pointsDb();const [state,history]=await Promise.all([db.from('account_access').select('mode,links_blocked,revision').eq('user_id',id).maybeSingle(),db.from('admin_access_actions').select('id,actor_id,mode,previous_mode,links_blocked,reason,created_at').eq('user_id',id).order('created_at',{ascending:false}).limit(25)]);
 if(state.error||history.error)throw new PointsError('access_unavailable');
 return Response.json({state:state.data??{mode:'active',links_blocked:false,revision:0},history:history.data},{headers:{'Cache-Control':'no-store'}});
}catch(e){return pointFailure(e);}}
export async function POST(request:Request){try{
 checkOrigin(request);const session=await pointsSession();if(!session.admin)throw new PointsError('forbidden',403);
 const raw=await request.text();if(raw.length>4000)throw new PointsError('invalid_request',400);
 const input=schema.safeParse(JSON.parse(raw));if(!input.success)throw new PointsError('invalid_request',400);const i=input.data;
 const {data,error}=await pointsDb().rpc('admin_set_account_access',{p_id:i.id,p_actor:session.user.id,p_user:i.userId,p_mode:i.mode,p_links:i.links,p_reason:i.reason,p_revision:i.revision});
 if(error)throw new PointsError(error.code==='40001'?'access_changed':error.code==='42501'?'protected_account':'access_unavailable',error.code==='40001'?409:error.code==='42501'?403:503);
 return Response.json(data,{headers:{'Cache-Control':'no-store'}});
}catch(e){return pointFailure(e instanceof SyntaxError?new PointsError('invalid_request',400):e);}}
