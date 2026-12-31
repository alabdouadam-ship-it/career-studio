-- Deliberately separate from unlisted bearer-token shares: no anonymous read path.
create table public.member_directory (
 id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('profile','job')),
 job_id uuid references public.recruiter_jobs(id) on delete cascade,
 body jsonb not null check(jsonb_typeof(body)='object' and octet_length(body::text)<=200000),
 active boolean not null default false,
 revision integer not null default 1,
 updated_at timestamptz not null default now(),
 check((kind='profile' and job_id is null) or (kind='job' and job_id is not null))
);
create unique index member_directory_profile on public.member_directory(user_id) where kind='profile';
create unique index member_directory_job on public.member_directory(job_id) where kind='job';
create index member_directory_live on public.member_directory(kind,updated_at desc) where active;
alter table public.member_directory enable row level security;
revoke all on public.member_directory from public,anon,authenticated;
grant select on public.member_directory to service_role;

create function public.directory_write(who uuid, action text, p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare k text; old public.member_directory; target uuid:=(p->>'id')::uuid; job uuid; body jsonb:=p->'body';
begin
 if not public.recruitment_actor_active(who) then raise insufficient_privilege;end if;
 select kind into k from public.account_kinds where user_id=who;
 if k not in ('candidate','recruiter') or k is null then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended(who::text,321));
 select * into old from public.member_directory where id=target for update;
 if old.id is not null and old.user_id<>who then raise insufficient_privilege;end if;
 if coalesce(old.revision,0) is distinct from (p->>'revision')::integer then raise exception 'STALE';end if;
 if action='withdraw' then
  if old.id is null then raise exception 'NOT_FOUND';end if;
  update public.member_directory set active=false,revision=revision+1,updated_at=now() where id=target;
 elsif action='publish' then
  if p->>'consent' is distinct from 'true' then raise exception 'CONSENT_REQUIRED';end if;
  if body is null or jsonb_typeof(body)<>'object' or octet_length(body::text)>200000
   or length(trim(body->>'title')) not between 2 and 200 or length(trim(body->>'displayName')) not between 1 and 200
   or jsonb_typeof(body->'sections') is distinct from 'array'
   or exists(select 1 from jsonb_object_keys(body) f where f not in ('title','displayName','location','summary','sections','contactEmail','website','attachment')) then raise exception 'INVALID';end if;
  if k='recruiter' then
   job:=(p->>'jobId')::uuid;
   perform 1 from public.recruiter_jobs where id=job and user_id=who and data->>'status'='open' for share;
   if not found then raise exception 'JOB_CLOSED';end if;
  elsif p->>'jobId' is not null then raise insufficient_privilege;end if;
  if body->'attachment' is not null and body->'attachment'<>'null'::jsonb then
   if k='candidate' then
    if body->'attachment'->>'kind' is distinct from 'cv' or not exists(select 1 from public.shared_cvs where user_id=who and token=body->'attachment'->>'token' and active and coalesce(snapshot->>'documentMode','cv')<>'letter') then raise exception 'INVALID_ATTACHMENT';end if;
   else
    if body->'attachment'->>'kind' is distinct from 'job' or not exists(select 1 from public.recruiter_job_shares where user_id=who and job_id=job and token=body->'attachment'->>'token' and active and (expires_at is null or expires_at>now())) then raise exception 'INVALID_ATTACHMENT';end if;
   end if;
  end if;
  if old.id is not null and old.job_id is distinct from job then raise exception 'INVALID';end if;
  insert into public.member_directory(id,user_id,kind,job_id,body,active) values(target,who,case k when 'candidate' then 'profile' else 'job' end,job,body,true)
   on conflict(id) do update set body=excluded.body,active=true,revision=member_directory.revision+1,updated_at=now();
 else raise exception 'INVALID';end if;
 return target;
end $$;
revoke all on function public.directory_write(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.directory_write(uuid,text,jsonb) to service_role;

create function public.directory_read(who uuid, own boolean default false, search text default '', location_filter text default '', page_offset integer default 0, target uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare k text;result jsonb;
begin
 if not public.recruitment_actor_active(who) then raise insufficient_privilege;end if;
 select kind into k from public.account_kinds where user_id=who;
 if k is null or length(search)>200 or length(location_filter)>200 or page_offset not between 0 and 1000000 then raise exception 'INVALID';end if;
 with matches as (
 select d.id,d.kind,d.job_id,
 case when not own and d.body->'attachment' is not null and d.body->'attachment'<>'null'::jsonb and
 (case d.body->'attachment'->>'kind' when 'cv' then public.read_shared_cv_published(d.body->'attachment'->>'token') is null else public.read_shared_job(d.body->'attachment'->>'token') is null end)
 then jsonb_set(d.body,'{attachment}','null'::jsonb) else d.body end as body,d.active,d.revision,d.updated_at from public.member_directory d
 where (target is null or d.id=target) and
 (case when own then d.user_id=who else
  d.active and d.kind=case k when 'candidate' then 'job' else 'profile' end
  and public.recruitment_actor_active(d.user_id)
  and not exists(select 1 from public.recruitment_blocks b where (b.actor_id=who and b.other_id=d.user_id) or (b.other_id=who and b.actor_id=d.user_id))
  and (d.job_id is null or exists(select 1 from public.recruiter_jobs j where j.id=d.job_id and j.data->>'status'='open')) end)
 and (search='' or strpos(lower(concat_ws(' ',d.body->>'title',d.body->>'displayName',d.body->>'summary',d.body->'sections')),lower(search))>0)
 and (location_filter='' or strpos(lower(d.body->>'location'),lower(location_filter))>0)
 ) select jsonb_build_object('total',(select count(*) from matches),'items',coalesce((select jsonb_agg(to_jsonb(r)) from(select * from matches order by updated_at desc,id limit 20 offset page_offset)r),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function public.directory_read(uuid,boolean,text,text,integer,uuid) from public,anon,authenticated;
grant execute on function public.directory_read(uuid,boolean,text,text,integer,uuid) to service_role;

-- Closing an offer removes it from the directory. Reopening never republishes silently.
create function public.directory_job_closed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.data->>'status' is distinct from 'open' then
  update public.member_directory set active=false,revision=revision+1,updated_at=now() where job_id=new.id and active;
 end if;return new;
end $$;
create trigger directory_job_closed after update of data on public.recruiter_jobs for each row execute function public.directory_job_closed();
revoke all on function public.directory_job_closed() from public,anon,authenticated;

alter function public.clear_career_data() rename to clear_career_data_before_directory;
revoke all on function public.clear_career_data_before_directory() from public,anon,authenticated;
create function public.clear_career_data() returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.clear_career_data_before_directory();
 delete from public.member_directory where user_id=auth.uid();
end $$;
revoke all on function public.clear_career_data() from public,anon;
grant execute on function public.clear_career_data() to authenticated;
alter function public.export_my_personal_data() rename to export_my_personal_data_before_directory;
revoke all on function public.export_my_personal_data_before_directory() from public,anon,authenticated;
create function public.export_my_personal_data() returns jsonb language sql security definer set search_path='' as $$
 select public.export_my_personal_data_before_directory()||jsonb_build_object('directory_publications',coalesce((select jsonb_agg(to_jsonb(d)) from public.member_directory d where user_id=auth.uid()),'[]'::jsonb));
$$;
revoke all on function public.export_my_personal_data() from public,anon;
grant execute on function public.export_my_personal_data() to authenticated;
