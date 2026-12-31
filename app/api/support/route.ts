import {z} from 'zod';
import {createClient} from '@/lib/supabase/server';
import {checkOrigin,PointsError,pointFailure} from '@/lib/points/server';
import {notifySupportActivity} from '@/lib/email-notifications';
const headers={'Cache-Control':'private, no-store'};
const input=z.discriminatedUnion('action',[
 z.object({action:z.literal('create'),id:z.string().uuid(),subject:z.string().trim().min(3).max(160),details:z.string().trim().min(3).max(4000)}).strict(),
 z.object({action:z.literal('reply'),id:z.string().uuid(),requestId:z.string().uuid(),body:z.string().trim().min(3).max(4000)}).strict(),
]);
export async function GET(request:Request){try{
 const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new PointsError('unauthorized',401);
 const id=new URL(request.url).searchParams.get('id');
 if(id){if(!z.string().uuid().safeParse(id).success)throw new PointsError('invalid_request',400);
  const {data:item,error}=await db.from('privacy_requests').select('id,kind,status,subject,details,created_at,completed_at,revision').eq('id',id).eq('user_id',user.id).maybeSingle();if(error)throw error;if(!item)throw new PointsError('not_found',404);
  const messages=await db.from('privacy_request_messages').select('id,request_id,from_admin,body,created_at,notification_seq').eq('request_id',id).order('created_at',{ascending:false}).limit(1000);if(messages.error)throw messages.error;
  return Response.json({item,messages:messages.data?.reverse()},{headers});
 }
 const {data,error}=await db.from('privacy_requests').select('id,kind,status,subject,created_at').order('created_at',{ascending:false}).limit(100);if(error)throw error;return Response.json({items:data},{headers});
}catch(e){return pointFailure(e);}}
export async function POST(request:Request){try{
 checkOrigin(request);const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new PointsError('unauthorized',401);
 const raw=await request.text();if(raw.length>10000)throw new PointsError('invalid_request',400);const parsed=input.safeParse(JSON.parse(raw));if(!parsed.success)throw new PointsError('invalid_request',400);const i=parsed.data;
 const {error}=i.action==='create'?await db.rpc('submit_support_request',{p_id:i.id,p_subject:i.subject,p_details:i.details}):await db.rpc('reply_support_request',{p_id:i.id,p_request:i.requestId,p_body:i.body});
 if(error)throw new PointsError(error.code==='P0001'?'request_limit':error.code==='22023'?'request_closed_or_changed':'support_unavailable',error.code==='P0001'?429:409);
 void notifySupportActivity({
  kind:i.action==='create'?'created':'user_reply',
  userEmail:user.email??'',
  subject:i.action==='create'?i.subject:undefined,
  snippet:i.action==='create'?i.details:i.body,
 });
 return Response.json({ok:true,id:i.action==='create'?i.id:i.requestId},{headers});
}catch(e){return pointFailure(e instanceof SyntaxError?new PointsError('invalid_request',400):e);}}
