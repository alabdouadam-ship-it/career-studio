-- Interaction records are private to the two participants. Browser clients
-- cannot access tables or service RPCs directly.
create table public.recruitment_exchanges(
 id uuid primary key default gen_random_uuid(),
 recruiter_id uuid not null references auth.users(id) on delete cascade,
 applicant_id uuid not null references auth.users(id) on delete cascade,
 job_id uuid not null references public.recruiter_jobs(id) on delete cascade,
 dossier_id uuid references public.recruiter_candidates(id) on delete set null,
 invitation_id uuid unique references public.calendar_invitations(id) on delete set null,
 job_snapshot jsonb not null, job_token text not null, candidate_name text not null,
 state text not null check(state in ('invited','applied','declined','withdrawn')),
 shared_status text not null default 'received' check(shared_status in ('received','reviewing','interview','closed')),
 revision integer not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(job_id,applicant_id),check(recruiter_id<>applicant_id)
);
create table public.recruitment_exchange_events(
 id uuid primary key default gen_random_uuid(),exchange_id uuid not null references public.recruitment_exchanges(id) on delete cascade,
 actor_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('invited','applied','declined','withdrawn','status','request','reply','cv_update','cv_accepted','cv_declined','calendar','block','unblock')),
 payload jsonb not null default '{}',created_at timestamptz not null default now(),
 check(octet_length(payload::text)<=300000)
);
create table public.recruitment_blocks(
 actor_id uuid not null references auth.users(id) on delete cascade,
 other_id uuid not null references auth.users(id) on delete cascade,
 primary key(actor_id,other_id),check(actor_id<>other_id)
);
create index on public.recruitment_exchanges(applicant_id,updated_at desc,id);
create index on public.recruitment_exchanges(recruiter_id,updated_at desc,id);
create index on public.recruitment_exchange_events(exchange_id,created_at,id);
alter table public.recruitment_exchanges enable row level security;
alter table public.recruitment_exchange_events enable row level security;
alter table public.recruitment_blocks enable row level security;
revoke all on public.recruitment_exchanges,public.recruitment_exchange_events,public.recruitment_blocks from public,anon,authenticated;
grant select on public.recruitment_exchanges,public.recruitment_exchange_events,public.recruitment_blocks to service_role;

create function public.recruitment_actor_active(who uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users where id=who and deleted_at is null and (banned_until is null or banned_until<=now()))
 and not exists(select 1 from public.account_access where user_id=who and mode='account')
 and not exists(select 1 from public.account_deletion_requests where user_id=who and cancelled_at is null);
$$;
revoke all on function public.recruitment_actor_active(uuid) from public,anon,authenticated;

create function public.recruitment_interact(who uuid,action text,p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare e public.recruitment_exchanges; j public.recruiter_job_shares; c public.shared_cvs; other uuid; eid uuid; did uuid; iid uuid; ev public.recruitment_exchange_events; current_cv jsonb; js jsonb; event_payload jsonb:='{}'; event_kind text:=action; document jsonb; old_revision integer; old_data jsonb;
begin
 if not public.recruitment_actor_active(who) then raise insufficient_privilege;end if;
 if action in ('apply','invite') then
  select * into j from public.recruiter_job_shares where token=p->>'job_token' for share;
  js:=public.read_shared_job(p->>'job_token');
  if js is null or not exists(select 1 from public.recruiter_jobs where id=j.job_id and data->>'status'='open') then raise exception 'LINK_UNAVAILABLE';end if;
  if js is distinct from p->'job_snapshot' then raise exception 'PUBLICATION_CHANGED';end if;
  select * into c from public.shared_cvs where token=p->>'cv_token' for share;
  current_cv:=public.read_shared_cv_published(p->>'cv_token')->'snapshot';
  if current_cv is null or coalesce(current_cv->>'documentMode','cv')='letter' then raise exception 'LINK_UNAVAILABLE';end if;
  if current_cv is distinct from p->'cv_snapshot' then raise exception 'PUBLICATION_CHANGED';end if;
  if (action='apply' and (c.user_id<>who or not exists(select 1 from public.account_kinds where user_id=who and kind='candidate'))) or (action='invite' and j.user_id<>who) then raise insufficient_privilege;end if;
  if not exists(select 1 from public.account_kinds where user_id=j.user_id and kind='recruiter') or not exists(select 1 from public.account_kinds where user_id=c.user_id and kind='candidate') then raise insufficient_privilege;end if;
  other:=case when action='apply' then j.user_id else c.user_id end;
  if other=who or not public.recruitment_actor_active(other) then raise insufficient_privilege;end if;
  perform pg_advisory_xact_lock(hashtextextended(least(who::text,other::text)||greatest(who::text,other::text),128));
  if exists(select 1 from public.recruitment_blocks where (actor_id=who and other_id=other) or (actor_id=other and other_id=who)) then raise exception 'BLOCKED';end if;
  select * into e from public.recruitment_exchanges where job_id=j.job_id and applicant_id=c.user_id for update;
  if e.id is not null then
   if action='apply' and e.state='invited' then
    update public.recruitment_exchanges set state='applied',job_token=j.token,job_snapshot=jsonb_build_object('title',js->>'title','company',js->>'company','location',js->>'location','description',js->>'description','criteria',js->>'criteria','published_at',js->>'published_at'),candidate_name=left(coalesce(nullif(current_cv->'profile'->>'name',''),'Candidat'),200),revision=revision+1,updated_at=now() where id=e.id returning * into e;
   else raise exception 'ALREADY_EXISTS';end if;
  else
   insert into public.recruitment_exchanges(recruiter_id,applicant_id,job_id,job_snapshot,job_token,candidate_name,state)
    values(j.user_id,c.user_id,j.job_id,jsonb_build_object('title',js->>'title','company',js->>'company','location',js->>'location','description',js->>'description','criteria',js->>'criteria','published_at',js->>'published_at'),j.token,left(coalesce(nullif(current_cv->'profile'->>'name',''),'Candidat'),200),case action when 'apply' then 'applied' else 'invited' end) returning * into e;
  end if;
  event_kind:=case action when 'apply' then 'applied' else 'invited' end;
  if action='apply' then
   if p->>'consent' is distinct from 'true' then raise exception 'CONSENT_REQUIRED';end if;
   if char_length(p->>'cv_text') not between 30 and 40000 then raise exception 'INVALID';end if;
   did:=gen_random_uuid();
   document:=jsonb_build_object('id',did,'revision',1,'job_id',e.job_id,'name',e.candidate_name,'email',case when coalesce(current_cv->'profile'->>'email','') ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then current_cv->'profile'->>'email' else '' end,'cv_text',p->>'cv_text','notes','','next_action','','reminder_at',null,'reminder_done',false,'status','new','authorized',true,'interview_start',null,'interview_end',null,'report',null);
   perform public.recruiter_write(e.recruiter_id,'candidate',did,0,document);
   update public.recruitment_exchanges set dossier_id=did where id=e.id;
   event_payload:=jsonb_build_object('text',p->>'cv_text','letter',case when p->>'include_letter'='true' and current_cv->>'documentMode'='both' then coalesce(current_cv->>'letter','') else '' end,'published_at',c.published_at);
  end if;
 elsif action is not null then
  select * into e from public.recruitment_exchanges where id=(p->>'id')::uuid;
  if e.id is null or who not in (e.applicant_id,e.recruiter_id) then raise insufficient_privilege;end if;
  other:=case when who=e.applicant_id then e.recruiter_id else e.applicant_id end;
  perform pg_advisory_xact_lock(hashtextextended(least(who::text,other::text)||greatest(who::text,other::text),128));
  select * into e from public.recruitment_exchanges where id=e.id for update;
  if e.id is null or e.revision is distinct from (p->>'revision')::integer then raise exception 'STALE';end if;
  if action='block' then
   insert into public.recruitment_blocks values(who,other) on conflict do nothing;
   update public.calendar_invitations set active=false,revision=revision+1 where id in (select invitation_id from public.recruitment_exchanges where (applicant_id=who and recruiter_id=other) or (applicant_id=other and recruiter_id=who));
  elsif action='unblock' then delete from public.recruitment_blocks where actor_id=who and other_id=other;
  else
   if action not in ('withdraw','decline') and not public.recruitment_actor_active(other) then raise insufficient_privilege;end if;
   if action not in ('withdraw','decline') and exists(select 1 from public.recruitment_blocks where (actor_id=who and other_id=other) or (actor_id=other and other_id=who)) then raise exception 'BLOCKED';end if;
   if action='decline' and who=e.applicant_id and e.state='invited' then
    event_kind:='declined';update public.recruitment_exchanges set state='declined' where id=e.id;
   elsif action='withdraw' and who=e.applicant_id and e.state='applied' then
    event_kind:='withdrawn';update public.recruitment_exchanges set state='withdrawn' where id=e.id;
    update public.calendar_invitations set active=false,revision=revision+1 where id=e.invitation_id;
   elsif e.state<>'applied' then raise exception 'CLOSED';
   elsif action='status' and who=e.recruiter_id and p->>'status' in ('received','reviewing','interview','closed') then
    update public.recruitment_exchanges set shared_status=p->>'status' where id=e.id;event_payload:=jsonb_build_object('status',p->>'status');
    if p->>'status'='closed' then update public.calendar_invitations set active=false,revision=revision+1 where id=e.invitation_id;end if;
   elsif action='request' and who=e.recruiter_id and e.shared_status<>'closed' then
    if char_length(btrim(p->>'text')) not between 1 and 2000 then raise exception 'INVALID';end if;
    if (select count(*) from public.recruitment_exchange_events where exchange_id=e.id and kind='request' and not exists(select 1 from public.recruitment_exchange_events r where r.exchange_id=e.id and r.kind='reply' and r.payload->>'request'=recruitment_exchange_events.id::text))>=3 then raise exception 'TOO_MANY_REQUESTS';end if;
    event_payload:=jsonb_build_object('text',p->>'text');
   elsif action='reply' and who=e.applicant_id then
    if char_length(btrim(p->>'text')) not between 1 and 4000 then raise exception 'INVALID';end if;
    if not exists(select 1 from public.recruitment_exchange_events where id=(p->>'request')::uuid and exchange_id=e.id and kind='request') or exists(select 1 from public.recruitment_exchange_events where exchange_id=e.id and kind='reply' and payload->>'request'=p->>'request') then raise exception 'STALE';end if;
    event_payload:=jsonb_build_object('text',p->>'text','request',p->>'request');
   elsif action='cv_update' and who=e.applicant_id and e.shared_status<>'closed' then
    select * into c from public.shared_cvs where token=p->>'cv_token' and user_id=who for share;
    current_cv:=public.read_shared_cv_published(p->>'cv_token')->'snapshot';
    if c.id is null or current_cv is null or coalesce(current_cv->>'documentMode','cv')='letter' then raise exception 'LINK_UNAVAILABLE';end if;
    if current_cv is distinct from p->'cv_snapshot' then raise exception 'PUBLICATION_CHANGED';end if;
    if p->>'consent' is distinct from 'true' or char_length(p->>'cv_text') not between 30 and 40000 then raise exception 'INVALID';end if;
    if exists(select 1 from public.recruitment_exchange_events v where v.exchange_id=e.id and v.kind='cv_update' and not exists(select 1 from public.recruitment_exchange_events a where a.exchange_id=e.id and a.kind in ('cv_accepted','cv_declined') and a.payload->>'version'=v.id::text)) then raise exception 'UPDATE_PENDING';end if;
    event_payload:=jsonb_build_object('text',p->>'cv_text','published_at',c.published_at);
   elsif action='cv_decline' and who=e.recruiter_id then
    if not exists(select 1 from public.recruitment_exchange_events where id=(p->>'version')::uuid and exchange_id=e.id and kind='cv_update') or exists(select 1 from public.recruitment_exchange_events where exchange_id=e.id and kind in ('cv_accepted','cv_declined') and payload->>'version'=p->>'version') then raise exception 'STALE';end if;
    event_kind:='cv_declined';event_payload:=jsonb_build_object('version',p->>'version');
   elsif action='cv_accept' and who=e.recruiter_id then
    select * into ev from public.recruitment_exchange_events where id=(p->>'version')::uuid and exchange_id=e.id and kind='cv_update';
    if ev.id is null or exists(select 1 from public.recruitment_exchange_events where exchange_id=e.id and kind in ('cv_accepted','cv_declined') and payload->>'version'=ev.id::text) then raise exception 'STALE';end if;
    select revision,data into old_revision,old_data from public.recruiter_candidates where id=e.dossier_id and user_id=who for update;
    if old_revision is null or old_revision is distinct from (p->>'dossier_revision')::integer then raise exception 'STALE';end if;
    perform public.recruiter_write(who,'candidate',e.dossier_id,old_revision,old_data||jsonb_build_object('cv_text',ev.payload->>'text'));
    event_kind:='cv_accepted';event_payload:=jsonb_build_object('version',ev.id,'previous_text',old_data->>'cv_text');
   elsif action='calendar' and who=e.recruiter_id and e.shared_status<>'closed' then
    if e.dossier_id is null then raise exception 'MISSING_DOSSIER';end if;
    if e.invitation_id is not null then raise exception 'ALREADY_EXISTS';end if;
    insert into public.calendar_invitations(user_id,label,company,host_name,host_email,total_limit,active_limit,cutoff_hours)
    values(who,e.candidate_name,left(coalesce(e.job_snapshot->>'company',''),200),coalesce((select nullif(data->>'name','') from public.recruiter_profiles where user_id=who),'Recruteur'),coalesce((select data->>'email' from public.recruiter_profiles where user_id=who),''),1,1,4) returning id into iid;
    update public.recruitment_exchanges set invitation_id=iid,shared_status='interview' where id=e.id;
   else raise exception 'INVALID';end if;
  end if;
  update public.recruitment_exchanges set revision=revision+1,updated_at=now() where id=e.id;
 else raise exception 'INVALID';end if;
 insert into public.recruitment_exchange_events(exchange_id,actor_id,kind,payload) values(e.id,who,event_kind,event_payload);
 return e.id;
end $$;
revoke all on function public.recruitment_interact(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.recruitment_interact(uuid,text,jsonb) to service_role;

create function public.link_exchange_booking() returns trigger language plpgsql security definer set search_path='' as $$
declare e public.recruitment_exchanges;
begin
 select * into e from public.recruitment_exchanges where invitation_id=new.invitation_id;
 if e.id is not null and e.dossier_id is not null then
  perform public.recruiter_link_booking(e.recruiter_id,new.id,e.job_id,e.dossier_id,0);
 end if;return new;
end $$;
revoke all on function public.link_exchange_booking() from public,anon,authenticated;
create trigger link_exchange_booking after insert on public.calendar_bookings for each row execute function public.link_exchange_booking();

alter function public.export_my_personal_data() rename to export_my_personal_data_before_exchanges;
revoke all on function public.export_my_personal_data_before_exchanges() from public,anon,authenticated;
create function public.export_my_personal_data() returns jsonb language sql security definer set search_path='' as $$
 select public.export_my_personal_data_before_exchanges()||jsonb_build_object('recruitment_exchanges',coalesce((select jsonb_agg(to_jsonb(e)) from public.recruitment_exchanges e where auth.uid() in (e.applicant_id,e.recruiter_id)),'[]'::jsonb),'recruitment_messages',coalesce((select jsonb_agg(case when auth.uid()=e.applicant_id then to_jsonb(v)||jsonb_build_object('payload',v.payload-'previous_text') else to_jsonb(v) end) from public.recruitment_exchange_events v join public.recruitment_exchanges e on e.id=v.exchange_id where auth.uid() in (e.applicant_id,e.recruiter_id)),'[]'::jsonb));
$$;
revoke all on function public.export_my_personal_data() from public,anon;
grant execute on function public.export_my_personal_data() to authenticated;
notify pgrst,'reload schema';

create function public.recruitment_read(who uuid,target uuid default null,page_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.recruitment_exchanges;result jsonb;
begin
 if not public.recruitment_actor_active(who) then raise insufficient_privilege;end if;
 if page_offset<0 or page_offset>1000000 then raise exception 'INVALID';end if;
 if target is null then
  return jsonb_build_object('total',(select count(*) from public.recruitment_exchanges where who in (applicant_id,recruiter_id)),'items',coalesce((select jsonb_agg(to_jsonb(r)) from (select id,candidate_name,job_snapshot->>'title' as title,job_snapshot->>'company' as company,state,shared_status,updated_at from public.recruitment_exchanges where who in (applicant_id,recruiter_id) order by updated_at desc,id limit 20 offset page_offset)r),'[]'::jsonb));
 end if;
 select * into e from public.recruitment_exchanges where id=target and who in (applicant_id,recruiter_id);
 if e.id is null then raise insufficient_privilege;end if;
 result:=to_jsonb(e)-'recruiter_id'-'applicant_id';
 return result||jsonb_build_object(
  'mine_blocked',exists(select 1 from public.recruitment_blocks where actor_id=who and other_id=case when who=e.applicant_id then e.recruiter_id else e.applicant_id end),
  'blocked',exists(select 1 from public.recruitment_blocks where (actor_id=e.applicant_id and other_id=e.recruiter_id) or (actor_id=e.recruiter_id and other_id=e.applicant_id)),
  'events',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'kind',v.kind,'payload',case when who=e.applicant_id then v.payload-'previous_text' else v.payload end,'created_at',v.created_at) order by v.created_at,v.id) from public.recruitment_exchange_events v where v.exchange_id=e.id),'[]'::jsonb),
  'invitation',case when exists(select 1 from public.recruitment_blocks where (actor_id=e.applicant_id and other_id=e.recruiter_id) or (actor_id=e.recruiter_id and other_id=e.applicant_id)) then null else (select jsonb_build_object('token',i.token,'active',i.active) from public.calendar_invitations i where i.id=e.invitation_id) end,
  'bookings',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'starts_at',b.starts_at,'ends_at',b.ends_at,'status',b.status) order by b.starts_at) from public.calendar_bookings b where b.invitation_id=e.invitation_id),'[]'::jsonb),
  'dossier_revision',case when who=e.recruiter_id then (select revision from public.recruiter_candidates where id=e.dossier_id) else null end,
  'current_cv',case when who=e.recruiter_id then (select data->>'cv_text' from public.recruiter_candidates where id=e.dossier_id) else null end
 );
end $$;
revoke all on function public.recruitment_read(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.recruitment_read(uuid,uuid,integer) to service_role;

alter function public.clear_career_data() rename to clear_career_data_before_exchanges;
revoke all on function public.clear_career_data_before_exchanges() from public,anon,authenticated;
create function public.clear_career_data() returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.clear_career_data_before_exchanges();
 update public.calendar_invitations set active=false,revision=revision+1 where id in (select invitation_id from public.recruitment_exchanges where applicant_id=auth.uid());
 delete from public.recruitment_exchanges where applicant_id=auth.uid();
end $$;
revoke all on function public.clear_career_data() from public,anon;
grant execute on function public.clear_career_data() to authenticated;
notify pgrst,'reload schema';

-- Removing an exchange must also close its otherwise independent invitation.
create function public.close_exchange_invitation() returns trigger language plpgsql security definer set search_path='' as $$
begin update public.calendar_invitations set active=false,revision=revision+1 where id=old.invitation_id;return old;end $$;
revoke all on function public.close_exchange_invitation() from public,anon,authenticated;
create trigger close_exchange_invitation before delete on public.recruitment_exchanges for each row execute function public.close_exchange_invitation();

alter function public.calendar_guest(text,text,jsonb) rename to calendar_guest_before_exchanges;
revoke all on function public.calendar_guest_before_exchanges(text,text,jsonb) from public,anon,authenticated;
create function public.calendar_guest(token_value text,action text default 'read',p jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.recruitment_exchanges;
begin
 if action in ('book','move') then
  select x.* into e from public.recruitment_exchanges x join public.calendar_invitations i on i.id=x.invitation_id where i.token=token_value;
  if e.id is not null and (e.state<>'applied' or e.shared_status='closed' or exists(select 1 from public.recruitment_blocks where (actor_id=e.applicant_id and other_id=e.recruiter_id) or (actor_id=e.recruiter_id and other_id=e.applicant_id))) then raise exception 'INVITATION_INACTIVE';end if;
 end if;
 return public.calendar_guest_before_exchanges(token_value,action,p);
end $$;
revoke all on function public.calendar_guest(text,text,jsonb) from public;
grant execute on function public.calendar_guest(text,text,jsonb) to anon,authenticated;
notify pgrst,'reload schema';
