-- Past unapproved requests stay reviewable but no longer consume quotas.
-- Moving a pending request is not approval; completing requires confirmation.
-- Obsolete invitation slot references can be removed without changing its link.

create or replace function public.calendar_change_booking(uid uuid, inv_id uuid, owner_call boolean, action text, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare inv public.calendar_invitations; old_b public.calendar_bookings; b public.calendar_bookings;
 s public.calendar_entries; a timestamptz; z timestamptz; bid uuid; sid uuid; next_status text; used integer; active_used integer;
begin
 -- Caller holds the per-owner advisory lock; this helper is not executable by API roles.
 bid := coalesce((p->>'id')::uuid,gen_random_uuid());
 if action<>'book' then
  select * into old_b from public.calendar_bookings where id=bid and user_id=uid and (owner_call or invitation_id=inv_id) for update;
  if not found then raise exception 'BOOKING_UNAVAILABLE'; end if;
  if old_b.revision is distinct from (p->>'revision')::integer then raise exception 'STALE'; end if;
  inv_id := old_b.invitation_id;
 elsif exists(select 1 from public.calendar_bookings where id=bid) then
  raise exception 'DUPLICATE';
 end if;
 if inv_id is not null then
  select * into inv from public.calendar_invitations where id=inv_id and user_id=uid;
  if not found then raise exception 'INVITATION_UNAVAILABLE'; end if;
 end if;
 if action in ('cancel','decline','complete') then
  if old_b.status not in ('pending','confirmed') then raise exception 'BOOKING_CLOSED'; end if;
  if not owner_call and (action<>'cancel' or old_b.starts_at<now()+inv.cutoff_hours*interval '1 hour') then raise exception 'DEADLINE'; end if;
  if action='complete' and old_b.status<>'confirmed' then raise exception 'NOT_CONFIRMED'; end if;
  if action='complete' and old_b.ends_at>now() then raise exception 'NOT_FINISHED'; end if;
  next_status := case action when 'cancel' then 'cancelled' when 'decline' then 'declined' else 'completed' end;
  update public.calendar_bookings set status=next_status,revision=revision+1,
   history=history||jsonb_build_array(jsonb_build_object('at',clock_timestamp(),'action',action,'by',case when owner_call then 'owner' else 'recruiter' end,'starts_at',starts_at,'ends_at',ends_at))
   where id=bid returning * into b;
  return to_jsonb(b);
 end if;
 if action not in ('book','move','approve') then raise exception 'INVALID'; end if;
 if action<>'book' and old_b.status not in ('pending','confirmed') then raise exception 'BOOKING_CLOSED'; end if;
 if action='approve' and old_b.starts_at<=now() then raise exception 'REQUEST_PASSED'; end if;
 if action='approve' and (not owner_call or old_b.status<>'pending') then raise exception 'INVALID'; end if;
 if not owner_call then
  if not inv.active or (inv.expires_at is not null and inv.expires_at<=now()) then raise exception 'INVITATION_INACTIVE'; end if;
  if action='move' and old_b.starts_at<now()+inv.cutoff_hours*interval '1 hour' then raise exception 'DEADLINE'; end if;
 end if;
 if action='approve' then a:=old_b.starts_at; z:=old_b.ends_at; sid:=old_b.slot_id;
 else a:=(p->>'starts_at')::timestamptz; z:=(p->>'ends_at')::timestamptz; sid:=(p->>'slot_id')::uuid; end if;
 if a is null or z is null or z<=a or z>a+interval '4 hours' or a<=now() then raise exception 'INVALID_TIME'; end if;
 if not owner_call and a<now()+inv.cutoff_hours*interval '1 hour' then raise exception 'DEADLINE'; end if;
 if not owner_call or sid is not null then
  select * into s from public.calendar_entries where id=sid and user_id=uid and category='availability';
  if not found then raise exception 'SLOT_UNAVAILABLE'; end if;
  if not owner_call and inv.slot_ids is not null and not(sid=any(inv.slot_ids)) then raise exception 'SLOT_UNAVAILABLE'; end if;
  if a<s.starts_at or z>s.ends_at or z<>a+s.duration*interval '1 minute' or (s.mode='fixed' and a<>s.starts_at)
   or mod(extract(epoch from (a-s.starts_at))::numeric,900)<>0 then raise exception 'SLOT_UNAVAILABLE'; end if;
 end if;
 if public.calendar_conflict(uid,a,z,case when action='book' then null else bid end) then raise exception 'CONFLICT'; end if;
 next_status:=case when action='move' and old_b.status='pending' then 'pending' when owner_call or not inv.approval then 'confirmed' else 'pending' end;
 if inv_id is not null and (action='book' or (action='move' and old_b.status='pending' and old_b.starts_at<=now())) then
  select count(*),count(*) filter(where (status='pending' and starts_at>now()) or (status='confirmed' and ends_at>now())) into used,active_used
   from public.calendar_bookings where invitation_id=inv_id and id is distinct from (case when action='move' then bid else null end) and (status in ('confirmed','completed') or (status='pending' and starts_at>now()));
  if used>=inv.total_limit or active_used>=inv.active_limit then raise exception 'QUOTA'; end if;
 end if;
 if action='book' then
  insert into public.calendar_bookings(id,user_id,invitation_id,slot_id,starts_at,ends_at,person,company,email,job_title,offer_url,details,status,history)
   values(bid,uid,inv_id,sid,a,z,btrim(p->>'person'),btrim(p->>'company'),coalesce(p->>'email',''),coalesce(p->>'job_title',''),coalesce(p->>'offer_url',''),coalesce(p->>'details',''),next_status,
   jsonb_build_array(jsonb_build_object('at',clock_timestamp(),'action','book','by',case when owner_call then 'owner' else 'recruiter' end,'starts_at',a,'ends_at',z))) returning * into b;
 else
  update public.calendar_bookings set starts_at=a,ends_at=z,slot_id=sid,status=next_status,revision=revision+1,
   history=history||jsonb_build_array(jsonb_build_object('at',clock_timestamp(),'action',action,'by',case when owner_call then 'owner' else 'recruiter' end,'from_start',old_b.starts_at,'from_end',old_b.ends_at,'starts_at',a,'ends_at',z))
   where id=bid returning * into b;
 end if;
 return to_jsonb(b);
end; $$;
revoke all on function public.calendar_change_booking(uuid,uuid,boolean,text,jsonb) from public,anon,authenticated;

create or replace function public.calendar_owner(action text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); eid uuid; e public.calendar_entries; inv public.calendar_invitations; a timestamptz; z timestamptz; ids uuid[];
begin
 if uid is null then raise exception 'AUTH_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,771));
 if action='read' then
  return jsonb_build_object('entries',coalesce((select jsonb_agg(to_jsonb(x) order by starts_at) from public.calendar_entries x where user_id=uid),'[]'),
   'invitations',coalesce((select jsonb_agg(to_jsonb(x)-'rate_since'-'rate_count' order by label) from public.calendar_invitations x where user_id=uid),'[]'),
   'bookings',coalesce((select jsonb_agg(to_jsonb(x) order by starts_at) from public.calendar_bookings x where user_id=uid),'[]'));
 elsif action='save_entry' then
  eid:=coalesce((p->>'id')::uuid,gen_random_uuid()); a:=(p->>'starts_at')::timestamptz; z:=(p->>'ends_at')::timestamptz;
  select * into e from public.calendar_entries where id=eid and user_id=uid;
  if p ? 'id' and (e.id is null or e.revision is distinct from (p->>'revision')::integer) then raise exception 'STALE'; end if;
  if e.id is not null and exists(select 1 from public.calendar_bookings where slot_id=eid and status in ('pending','confirmed')) then raise exception 'ENTRY_IN_USE'; end if;
  if p->>'category'<>'availability' and public.calendar_conflict(uid,a,z,null,eid) then raise exception 'CONFLICT'; end if;
  insert into public.calendar_entries(id,user_id,category,title,starts_at,ends_at,mode,duration,notes)
   values(eid,uid,p->>'category',btrim(p->>'title'),a,z,p->>'mode',(p->>'duration')::integer,coalesce(p->>'notes',''))
   on conflict(id) do update set category=excluded.category,title=excluded.title,starts_at=excluded.starts_at,ends_at=excluded.ends_at,mode=excluded.mode,duration=excluded.duration,notes=excluded.notes,revision=calendar_entries.revision+1;
 elsif action='delete_entry' then
  if exists(select 1 from public.calendar_bookings where user_id=uid and slot_id=(p->>'id')::uuid and status in ('pending','confirmed')) then raise exception 'ENTRY_IN_USE'; end if;
  delete from public.calendar_entries where id=(p->>'id')::uuid and user_id=uid and revision=(p->>'revision')::integer;
  if not found then raise exception 'STALE'; end if;
 elsif action='save_invitation' then
  eid:=coalesce((p->>'id')::uuid,gen_random_uuid());
  select * into inv from public.calendar_invitations where id=eid and user_id=uid;
  if p ? 'id' and (inv.id is null or inv.revision is distinct from (p->>'revision')::integer) then raise exception 'STALE'; end if;
  if p->'slot_ids' is not null and p->'slot_ids'<>'null'::jsonb then
   select coalesce(array_agg(value::uuid),array[]::uuid[]) into ids from jsonb_array_elements_text(p->'slot_ids');
   if exists(select 1 from unnest(ids) v where not exists(select 1 from public.calendar_entries where id=v and user_id=uid and category='availability') and not(v=any(coalesce(inv.slot_ids,'{}'::uuid[])))) then raise exception 'SLOT_UNAVAILABLE'; end if;
   -- Drop obsolete restrictions, retaining [] (no slots), never broadening to null (all slots).
   select coalesce(array_agg(v),'{}'::uuid[]) into ids from unnest(ids) v where exists(select 1 from public.calendar_entries where id=v and user_id=uid and category='availability');
  end if;
  insert into public.calendar_invitations(id,user_id,label,company,active,expires_at,total_limit,active_limit,approval,cutoff_hours,slot_ids)
   values(eid,uid,btrim(p->>'label'),coalesce(p->>'company',''),(p->>'active')::boolean,(p->>'expires_at')::timestamptz,(p->>'total_limit')::integer,(p->>'active_limit')::integer,(p->>'approval')::boolean,(p->>'cutoff_hours')::integer,ids)
   on conflict(id) do update set label=excluded.label,company=excluded.company,active=excluded.active,expires_at=excluded.expires_at,total_limit=excluded.total_limit,active_limit=excluded.active_limit,approval=excluded.approval,cutoff_hours=excluded.cutoff_hours,slot_ids=excluded.slot_ids,revision=calendar_invitations.revision+1;
 elsif action='rotate' then
  update public.calendar_invitations set token=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),revision=revision+1
   where id=(p->>'id')::uuid and user_id=uid and revision=(p->>'revision')::integer;
  if not found then raise exception 'STALE'; end if;
 elsif action in ('book','move','approve','cancel','decline','complete') then
  perform public.calendar_change_booking(uid,(p->>'invitation_id')::uuid,true,action,p);
 else raise exception 'INVALID'; end if;
 return jsonb_build_object('ok',true);
end; $$;
revoke all on function public.calendar_owner(text,jsonb) from public,anon;
grant execute on function public.calendar_owner(text,jsonb) to authenticated;


create or replace function public.calendar_guest(token_value text, action text default 'read', p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare inv public.calendar_invitations; ex uuid; result jsonb;
begin
 if token_value !~ '^[a-f0-9]{64}$' then raise exception 'INVITATION_UNAVAILABLE'; end if;
 select * into inv from public.calendar_invitations where token=token_value;
 if not found then raise exception 'INVITATION_UNAVAILABLE'; end if;
 perform pg_advisory_xact_lock(hashtextextended(inv.user_id::text,771));
 -- Recheck the capability after waiting for a concurrent rotation/edit.
 select * into inv from public.calendar_invitations where token=token_value;
 if not found then raise exception 'INVITATION_UNAVAILABLE'; end if;
 if action='read' then
  ex:=(p->>'booking_id')::uuid;
  if ex is not null and not exists(select 1 from public.calendar_bookings where id=ex and invitation_id=inv.id) then raise exception 'BOOKING_UNAVAILABLE'; end if;
  return jsonb_build_object('reservation_limit_reached', (select count(*) filter(where status in ('confirmed','completed') or (status='pending' and starts_at>now())) >= inv.total_limit or count(*) filter(where (status='pending' and starts_at>now()) or (status='confirmed' and ends_at>now())) >= inv.active_limit from public.calendar_bookings where invitation_id=inv.id), 'invitation',jsonb_build_object('label',inv.label,'company',inv.company,'active',inv.active,'expires_at',inv.expires_at,'approval',inv.approval,'cutoff_hours',inv.cutoff_hours),
   'slots',public.calendar_available(inv,ex),
   'bookings',coalesce((select jsonb_agg(to_jsonb(b)-'user_id'-'invitation_id'-'application_id' order by starts_at) from public.calendar_bookings b where invitation_id=inv.id),'[]'));
 end if;
 if action not in ('book','move','cancel') then raise exception 'INVALID'; end if;
 if inv.rate_since<now()-interval '10 minutes' then
  update public.calendar_invitations set rate_since=now(),rate_count=1 where id=inv.id;
 elsif inv.rate_count>=20 then return jsonb_build_object('error','RATE_LIMIT');
 else update public.calendar_invitations set rate_count=rate_count+1 where id=inv.id; end if;
 -- Count unsuccessful attempts too, without committing a partially written booking.
 begin
  result:=public.calendar_change_booking(inv.user_id,inv.id,false,action,p);
  return jsonb_build_object('ok',true);
 exception when others then
  return jsonb_build_object('error',case when sqlerrm in ('STALE','QUOTA','CONFLICT','DEADLINE','INVALID_TIME','SLOT_UNAVAILABLE','INVITATION_INACTIVE','BOOKING_CLOSED','DUPLICATE') then sqlerrm else 'INVALID' end);
 end;
end; $$;
revoke all on function public.calendar_guest(text,text,jsonb) from public;
grant execute on function public.calendar_guest(text,text,jsonb) to anon,authenticated;
