import {z} from 'zod';
import {pointsSession,pointsDb,checkOrigin,PointsError,pointFailure} from '@/lib/points/server';
import {notifySupportAdminReply} from '@/lib/email-notifications';
const headers={'Cache-Control':'private, no-store'};
export async function GET(request:Request){try{
 if(!(await pointsSession()).admin)throw new PointsError('forbidden',403);const db=pointsDb();const p=new URL(request.url).searchParams;const id=p.get('id');
 if(id){if(!z.string().uuid().safeParse(id).success)throw new PointsError('invalid_request',400);
  const {data:item,error}=await db.from('privacy_requests').select('*').eq('id',id).maybeSingle();if(error)throw error;if(!item)throw new PointsError('not_found',404);
  const [messages,history,user]=await Promise.all([db.from('privacy_request_messages').select('id,from_admin,body,created_at').eq('request_id',id).order('created_at',{ascending:false}).limit(1000),db.from('admin_request_actions').select('*').eq('request_id',id).order('created_at',{ascending:false}).limit(50),db.auth.admin.getUserById(item.user_id)]);
  if(messages.error||history.error||user.error)throw new PointsError('support_unavailable');
  return Response.json({item:{...item,email:user.data.user.email},messages:messages.data?.reverse(),history:history.data},{headers});
 }
 const input=z.object({status:z.enum(['open','all','received','processing','completed']),kind:z.enum(['all','privacy','support']),q:z.string().trim().max(200),page:z.coerce.number().int().min(1).max(100000)}).safeParse({status:p.get('status')??'open',kind:p.get('kind')??'all',q:p.get('q')??'',page:p.get('page')??1});if(!input.success)throw new PointsError('invalid_request',400);
 const i=input.data;const {data,error}=await db.rpc('admin_request_queue',{p_status:i.status,p_kind:i.kind,p_search:i.q,p_page:i.page});if(error)throw error;return Response.json(data,{headers});
}catch(e){return pointFailure(e);}}
export async function POST(request:Request){try{
 checkOrigin(request);const s=await pointsSession();if(!s.admin)throw new PointsError('forbidden',403);
 const raw=await request.text();if(raw.length>10000)throw new PointsError('invalid_request',400);
 const parsed=z.object({requestId:z.string().uuid(),revision:z.number().int().min(0),status:z.enum(['received','processing','completed']),assign:z.boolean().nullable(),messageId:z.string().uuid(),body:z.string().trim().max(4000)}).strict().safeParse(JSON.parse(raw));if(!parsed.success)throw new PointsError('invalid_request',400);const i=parsed.data;
 const {error}=await pointsDb().rpc('admin_handle_request',{p_actor:s.user.id,p_request:i.requestId,p_revision:i.revision,p_status:i.status,p_assign:i.assign,p_message:i.messageId,p_body:i.body});
 if(error)throw new PointsError(error.code==='40001'?'request_changed':error.code==='22023'?'response_required':'support_unavailable',409);
 if(i.body.trim()){
  void notifySupportAdminReply({requestId:i.requestId,replyBody:i.body});
 }
 return Response.json({ok:true},{headers});
}catch(e){return pointFailure(e instanceof SyntaxError?new PointsError('invalid_request',400):e);}}
