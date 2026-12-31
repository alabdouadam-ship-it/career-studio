import {z} from 'zod';
import {calendarSchema} from '@/lib/calendar/types';
import {createClient} from '@/lib/supabase/server';
import {accountKind} from '@/lib/account-kind';
import {accountAccess} from '@/lib/account-access';
import {pointsDb,checkOrigin,PointsError,pointFailure} from '@/lib/points/server';
async function owner(){const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)throw new PointsError('unauthorized',401);if(await accountKind(db)!=='recruiter'||await accountAccess(db)==='account')throw new PointsError('forbidden',403);return {user:user.id,session:db};}
export async function GET(request:Request){try{
 const {user,session}=await owner();const query=new URL(request.url).searchParams;const db=pointsDb();
 const candidate=query.get('candidate');const booking=query.get('booking');
 const id=z.string().uuid().parse(candidate??booking);
 const offset=z.coerce.number().int().min(0).max(1000000).parse(query.get('offset')??0);
 // Use the same owner-scoped RPC as the calendar. service_role deliberately
 // has no direct SELECT privilege on calendar_bookings in this schema.
 const calendar=await session.rpc('calendar_owner',{action:'read',p:{}});
 if(calendar.error)throw new PointsError('unavailable');
 const bookings=calendarSchema.parse(calendar.data).bookings;
 if(candidate){
  const owned=await db.from('recruiter_candidates').select('id').eq('id',id).eq('user_id',user).maybeSingle();
  if(owned.error)throw new PointsError('unavailable');if(!owned.data)throw new PointsError('not_found',404);
  const {data,error,count}=await db.from('recruiter_calendar_links').select('booking_id',{count:'exact'}).eq('user_id',user).eq('candidate_id',id).order('booking_id').range(offset,offset+49);
  if(error)throw new PointsError('unavailable');
  const ids=new Set(data.map(row=>row.booking_id));
  return Response.json({bookings:bookings.filter(b=>ids.has(b.id)).map(({id,starts_at,ends_at,status,revision})=>({id,starts_at,ends_at,status,revision})),total:count},{headers:{'Cache-Control':'private, no-store'}});
 }
 if(!bookings.some(b=>b.id===id))throw new PointsError('not_found',404);
 const {data,error}=await db.from('recruiter_calendar_links').select('job_id,candidate_id,revision').eq('booking_id',id).eq('user_id',user).maybeSingle();
 if(error)throw new PointsError('unavailable');return Response.json(data??{job_id:null,candidate_id:null,revision:0},{headers:{'Cache-Control':'private, no-store'}});
}catch(e){return pointFailure(e instanceof z.ZodError?new PointsError('invalid_request',400):e);}}
export async function POST(request:Request){try{checkOrigin(request);const {user}=await owner();const raw=await request.text();if(raw.length>1000)throw new PointsError('too_large',413);const p=z.object({booking:z.string().uuid(),job:z.string().uuid().nullable(),candidate:z.string().uuid().nullable(),revision:z.number().int().nonnegative()}).parse(JSON.parse(raw));const {error}=await pointsDb().rpc('recruiter_link_booking',{p_user:user,p_booking:p.booking,p_job:p.job,p_candidate:p.candidate,p_revision:p.revision});if(error)throw new PointsError('record_changed',409);return Response.json({ok:true});}catch(e){return pointFailure(e instanceof z.ZodError||e instanceof SyntaxError?new PointsError('invalid_request',400):e);}}
