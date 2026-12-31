alter table public.calendar_entries add column availability_group text not null default '' check(length(availability_group)<=80);
alter table public.calendar_invitations add column profile_group text;
alter table public.profile_contact_settings add column booking_scope text not null default 'legacy' check(booking_scope in ('none','all','group','legacy')),add column booking_group text not null default '' check(length(booking_group)<=80),add column cutoff_hours integer not null default 4 check(cutoff_hours between 0 and 720);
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
  insert into public.calendar_entries(id,user_id,category,title,starts_at,ends_at,mode,duration,notes,availability_group)
   values(eid,uid,p->>'category',btrim(p->>'title'),a,z,p->>'mode',(p->>'duration')::integer,coalesce(p->>'notes',''),case when p->>'category'='availability' then coalesce(nullif(trim(p->>'availability_group'),''),'') else '' end)
   on conflict(id) do update set category=excluded.category,title=excluded.title,starts_at=excluded.starts_at,ends_at=excluded.ends_at,mode=excluded.mode,duration=excluded.duration,notes=excluded.notes,availability_group=excluded.availability_group,revision=calendar_entries.revision+1;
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
  insert into public.calendar_invitations(id,user_id,label,company,active,expires_at,total_limit,active_limit,approval,cutoff_hours,slot_ids,host_name,host_email)
   values(eid,uid,btrim(p->>'label'),coalesce(p->>'company',''),(p->>'active')::boolean,(p->>'expires_at')::timestamptz,(p->>'total_limit')::integer,(p->>'active_limit')::integer,(p->>'approval')::boolean,(p->>'cutoff_hours')::integer,ids,btrim(coalesce(p->>'host_name',inv.host_name,'')),btrim(coalesce(p->>'host_email',inv.host_email,'')))
   on conflict(id) do update set label=excluded.label,company=excluded.company,active=excluded.active,expires_at=excluded.expires_at,total_limit=excluded.total_limit,active_limit=excluded.active_limit,approval=excluded.approval,cutoff_hours=excluded.cutoff_hours,slot_ids=excluded.slot_ids,host_name=excluded.host_name,host_email=excluded.host_email,revision=calendar_invitations.revision+1;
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



-- Keep category-scoped guest links aligned when availability is added or reclassified.
create function public.sync_profile_group_slots() returns trigger language plpgsql security definer set search_path='' as $$
declare who uuid:=coalesce(new.user_id,old.user_id);
begin
 update public.calendar_invitations i set slot_ids=coalesce((select array_agg(e.id) from public.calendar_entries e where e.user_id=who and e.category='availability' and e.availability_group=i.profile_group),'{}'::uuid[])
 where i.user_id=who and i.profile_source is not null and i.profile_group is not null;
 return null;
end $$;
revoke all on function public.sync_profile_group_slots() from public,anon,authenticated;
create trigger sync_profile_group_slots after insert or update or delete on public.calendar_entries for each row execute function public.sync_profile_group_slots();

alter function public.profile_contact_owner(uuid,text,jsonb) rename to profile_contact_owner_before_groups;
revoke all on function public.profile_contact_owner_before_groups(uuid,text,jsonb) from public,anon,authenticated,service_role;
create function public.profile_contact_owner(who uuid,action text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;settings public.profile_contact_settings;scope text:=coalesce(p->>'scope','legacy');grp text:=trim(coalesce(p->>'group',''));
begin
 -- Existing function enforces ownership, account state and serializes profile changes.
 result:=public.profile_contact_owner_before_groups(who,action,p);
 if action='save' then
  if scope not in ('none','all','group','legacy') or length(grp)>80 then raise exception 'INVALID';end if;
  if scope='group' and (grp='' or not exists(select 1 from public.calendar_entries where user_id=who and category='availability' and availability_group=grp)) then raise exception 'INVALID_GROUP';end if;
  update public.profile_contact_settings set booking_scope=scope,booking_group=case when scope='group' then grp else '' end,cutoff_hours=coalesce((p->>'cutoff')::integer,4) where profile_id=(p->>'profile')::uuid;
 end if;
 select * into settings from public.profile_contact_settings where profile_id=(p->>'profile')::uuid;
 return result||jsonb_build_object('scope',coalesce(settings.booking_scope,'none'),'group',coalesce(settings.booking_group,''),'cutoff',coalesce(settings.cutoff_hours,4),
 'groups',coalesce((select jsonb_agg(g.availability_group order by g.availability_group) from(select distinct availability_group from public.calendar_entries where user_id=who and category='availability' and availability_group<>'')g),'[]'::jsonb),
 'availabilityCount',(select count(*) from public.calendar_entries where user_id=who and category='availability' and ends_at>now()));
end $$;
revoke all on function public.profile_contact_owner(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.profile_contact_owner(uuid,text,jsonb) to service_role;
create or replace function public.profile_contact_submit(token_value text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.member_directory;s public.profile_contact_settings;i public.calendar_invitations;new_token text;sender_hash text;today date:=(now() at time zone 'UTC')::date;
begin
 select * into d from public.member_directory where share_token=token_value and kind='profile' and active and external_enabled for update;
 if not found or not public.recruitment_actor_active(d.user_id) then raise exception 'UNAVAILABLE';end if;
 select * into s from public.profile_contact_settings where profile_id=d.id;
 if p->>'consent' is distinct from 'true' or p->>'action' not in ('message','booking') or length(trim(coalesce(p->>'name',''))) not between 1 and 200 or length(coalesce(p->>'company',''))>200 or length(coalesce(p->>'message',''))>4000 or length(coalesce(p->>'email',''))>320 or coalesce(p->>'email','') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'INVALID';end if;
 if p->>'action'='message' and (not coalesce(s.enabled,false) or length(trim(coalesce(p->>'message','')))=0) then raise exception 'UNAVAILABLE';end if;
 if p->>'action'='booking' then
  perform pg_advisory_xact_lock(hashtextextended(d.user_id::text,771));
  if length(trim(coalesce(p->>'company','')))=0 then raise exception 'INVALID';end if;
  if s.booking_scope='legacy' then
   select * into i from public.calendar_invitations where id=s.invitation_id and user_id=d.user_id and active and (expires_at is null or expires_at>now());
   if not found then raise exception 'UNAVAILABLE';end if;
  elsif s.booking_scope in ('all','group') then
   i.cutoff_hours:=s.cutoff_hours;i.expires_at:=now()+interval '7 days';i.approval:=false;
   if s.booking_scope='group' then
    select coalesce(array_agg(id),'{}'::uuid[]) into i.slot_ids from public.calendar_entries where user_id=d.user_id and category='availability' and availability_group=s.booking_group;
    if cardinality(i.slot_ids)=0 then raise exception 'UNAVAILABLE';end if;
   end if;
  else raise exception 'UNAVAILABLE';end if;
 end if;
 sender_hash:=encode(extensions.digest(lower(trim(p->>'email')),'sha256'),'hex');
 delete from public.profile_contact_limits where profile_id=d.id and day<today;
 if coalesce((select count from public.profile_contact_limits where profile_id=d.id and day=today and profile_contact_limits.sender=sender_hash),0)>=3 or coalesce((select sum(count) from public.profile_contact_limits where profile_id=d.id and day=today),0)>=50 then raise exception 'RATE_LIMIT';end if;
 insert into public.profile_contact_limits values(d.id,today,sender_hash,1) on conflict(profile_id,day,sender) do update set count=profile_contact_limits.count+1;
 if p->>'action'='booking' then
  insert into public.calendar_invitations(user_id,label,company,expires_at,total_limit,active_limit,approval,cutoff_hours,slot_ids,profile_source,profile_group)
  values(d.user_id,trim(p->>'name'),trim(p->>'company'),least(coalesce(i.expires_at,now()+interval '7 days'),now()+interval '7 days'),1,1,i.approval,i.cutoff_hours,i.slot_ids,d.id,case when s.booking_scope='group' then s.booking_group else null end) returning token into new_token;
 end if;
 insert into public.profile_contact_messages(profile_id,name,company,email,message,kind) values(d.id,trim(p->>'name'),coalesce(p->>'company',''),lower(trim(p->>'email')),coalesce(p->>'message',''),p->>'action');
 return jsonb_build_object('ok',true,'bookingToken',new_token);
end $$;
revoke all on function public.profile_contact_submit(text,jsonb) from public,anon,authenticated;
grant execute on function public.profile_contact_submit(text,jsonb) to service_role;


create or replace function public.read_public_publication(share_token text) returns jsonb language sql stable security definer set search_path='' as $$
 select public.read_public_publication_before_contact($1)||jsonb_build_object('contact',jsonb_build_object('enabled',coalesce(s.enabled,false),'booking',case
 when s.booking_scope in ('all','group') then true
 when s.booking_scope='legacy' then exists(select 1 from public.calendar_invitations i where i.id=s.invitation_id and i.user_id=d.user_id and i.active and (i.expires_at is null or i.expires_at>now())) else false end))
 from public.member_directory d left join public.profile_contact_settings s on s.profile_id=d.id where d.share_token=$1;
$$;
