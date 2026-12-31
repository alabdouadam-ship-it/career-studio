-- Private per-participant state; never included in the counterpart's payload.
create table public.recruitment_personal (
 user_id uuid not null references auth.users on delete cascade,
 exchange_id uuid not null references public.recruitment_exchanges on delete cascade,
 archived boolean not null default false,
 seen_at timestamptz,
 notes text not null default '' check(length(notes)<=12000),
 report text not null default '' check(length(report)<=16000),
 preferences text not null default '' check(length(preferences)<=2000),
 revision integer not null default 0,
 primary key(user_id,exchange_id)
);
alter table public.recruitment_personal enable row level security;
revoke all on public.recruitment_personal from public,anon,authenticated;
grant select on public.recruitment_personal to service_role;
alter table public.recruitment_exchange_events drop constraint recruitment_exchange_events_kind_check;
alter table public.recruitment_exchange_events add constraint recruitment_exchange_events_kind_check check(kind in ('invited','applied','declined','withdrawn','status','request','reply','cv_update','cv_accepted','cv_declined','calendar','block','unblock','report','preferences'));

create function public.recruitment_personal_write(who uuid,target uuid,action text,p jsonb) returns void language plpgsql security definer set search_path='' as $$
declare e public.recruitment_exchanges;s public.recruitment_personal;body text;
begin
 if not public.recruitment_actor_active(who) then raise insufficient_privilege;end if;
 select * into e from public.recruitment_exchanges where id=target and who in (applicant_id,recruiter_id) for update;
 if e.id is null then raise insufficient_privilege;end if;
 insert into public.recruitment_personal(user_id,exchange_id) values(who,target) on conflict do nothing;
 select * into s from public.recruitment_personal where user_id=who and exchange_id=target for update;
 if action='seen' then
  -- Mark only the events actually rendered, not newer concurrent arrivals.
  update public.recruitment_personal set seen_at=greatest(seen_at,least((p->>'through')::timestamptz,clock_timestamp())) where user_id=who and exchange_id=target;
 elsif action='archive' then
  update public.recruitment_personal set archived=(p->>'archived')::boolean where user_id=who and exchange_id=target;
 elsif action='notes' then
  if (p->>'revision')::integer is distinct from s.revision then raise exception 'STALE';end if;
  update public.recruitment_personal set notes=p->>'notes',report=p->>'report',preferences=p->>'preferences',revision=revision+1 where user_id=who and exchange_id=target;
 elsif action in ('report','preferences') then
  if (p->>'consent')::boolean is distinct from true then raise exception 'CONSENT_REQUIRED';end if;
  if e.state<>'applied' or e.shared_status='closed' then raise exception 'CLOSED';end if;
  if exists(select 1 from public.recruitment_blocks where (actor_id=e.applicant_id and other_id=e.recruiter_id) or (actor_id=e.recruiter_id and other_id=e.applicant_id)) then raise exception 'BLOCKED';end if;
  if action='preferences' and who<>e.applicant_id then raise insufficient_privilege;end if;
  body:=trim(p->>'text');if body is null or length(body)<1 or length(body)>(case when action='report' then 16000 else 2000 end) then raise exception 'INVALID';end if;
  if exists(select 1 from public.recruitment_exchange_events where exchange_id=target and actor_id=who and kind=action and created_at>now()-interval '1 minute') then raise exception 'TOO_MANY_REQUESTS';end if;
  insert into public.recruitment_exchange_events(exchange_id,actor_id,kind,payload) values(target,who,action,jsonb_build_object('text',body));
  update public.recruitment_exchanges set revision=revision+1,updated_at=clock_timestamp() where id=target;
 else raise exception 'INVALID';end if;
end $$;
revoke all on function public.recruitment_personal_write(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.recruitment_personal_write(uuid,uuid,text,jsonb) to service_role;

create function public.recruitment_inbox(who uuid,search text default '',status text default 'all',archived boolean default false,unread_only boolean default false,page_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not public.recruitment_actor_active(who) then raise insufficient_privilege;end if;
 if length(search)>200 or page_offset<0 or page_offset>1000000 then raise exception 'INVALID';end if;
 with matching as (
 select e.id,e.candidate_name,e.job_snapshot->>'title' as title,e.job_snapshot->>'company' as company,e.state,e.shared_status,e.updated_at,coalesce(s.archived,false) as archived,
 exists(select 1 from public.recruitment_exchange_events v where v.exchange_id=e.id and v.actor_id<>who and v.created_at>coalesce(s.seen_at,'-infinity')) as unread
 from public.recruitment_exchanges e left join public.recruitment_personal s on s.exchange_id=e.id and s.user_id=who
 where who in(e.applicant_id,e.recruiter_id) and coalesce(s.archived,false)=recruitment_inbox.archived
 and (status='all' or e.state=status or e.shared_status=status)
 and (search='' or strpos(lower(concat_ws(' ',e.candidate_name,e.job_snapshot->>'title',e.job_snapshot->>'company')),lower(search))>0)
 ), filtered as (select * from matching where not unread_only or unread)
 select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(r)) from (select * from filtered order by updated_at desc,id limit 20 offset page_offset)r),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function public.recruitment_inbox(uuid,text,text,boolean,boolean,integer) from public,anon,authenticated;
grant execute on function public.recruitment_inbox(uuid,text,text,boolean,boolean,integer) to service_role;

alter function public.export_my_personal_data() rename to export_my_personal_data_before_followup;
revoke all on function public.export_my_personal_data_before_followup() from public,anon,authenticated;
create function public.export_my_personal_data() returns jsonb language sql security definer set search_path='' as $$
 select public.export_my_personal_data_before_followup()||jsonb_build_object('exchange_private_notes',coalesce((select jsonb_agg(to_jsonb(s)) from public.recruitment_personal s where user_id=auth.uid()),'[]'::jsonb));
$$;
revoke all on function public.export_my_personal_data() from public,anon;
grant execute on function public.export_my_personal_data() to authenticated;
insert into public.points_prices(action,points) values('interview_report',5) on conflict do nothing;

-- Expose only whether a valid public job currently accepts applications.
create function public.shared_job_accepting(share_token text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.recruiter_job_shares s join public.recruiter_jobs j on j.id=s.job_id where s.token=share_token and j.data->>'status'='open' and public.read_shared_job(share_token) is not null);
$$;
revoke all on function public.shared_job_accepting(text) from public;
grant execute on function public.shared_job_accepting(text) to anon,authenticated;
