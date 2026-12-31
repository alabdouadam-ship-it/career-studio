-- Optional public phone and LinkedIn, with no automatic exposure of private contacts.
create or replace function public.directory_write(who uuid, action text, p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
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
  if p->>'externalConsent' is distinct from 'true' or p->>'consent' is distinct from 'true' then raise exception 'CONSENT_REQUIRED';end if;
  if body is null or jsonb_typeof(body)<>'object' or octet_length(body::text)>200000
   or length(trim(body->>'title')) not between 2 and 200 or length(trim(body->>'displayName')) not between 1 and 200
   or jsonb_typeof(body->'sections') is distinct from 'array'
   or exists(select 1 from jsonb_object_keys(body) f where f not in ('title','displayName','location','summary','sections','contactEmail','website','attachment','compensation','contactPhone','linkedin')) then raise exception 'INVALID';end if;
  if body ? 'contactPhone' and (jsonb_typeof(body->'contactPhone') is distinct from 'string' or length(body->>'contactPhone')>40
   or (body->>'contactPhone'<>'' and (body->>'contactPhone' !~ '^[+0-9(). -]+$' or length(regexp_replace(body->>'contactPhone','[^0-9]','','g'))<5))) then raise exception 'INVALID';end if;
  if body ? 'linkedin' and (jsonb_typeof(body->'linkedin') is distinct from 'string' or length(body->>'linkedin')>500
   or (body->>'linkedin'<>'' and body->>'linkedin' !~* '^https://([a-z0-9-]+\.)*linkedin\.com([/?#]|$)')) then raise exception 'INVALID';end if;
  -- Candidate showcases stand alone; CV shares remain independent.
  if k='candidate' then body:=jsonb_set(body,'{attachment}','null'::jsonb);end if;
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
  insert into public.member_directory(id,user_id,kind,job_id,body,active,external_enabled) values(target,who,case k when 'candidate' then 'profile' else 'job' end,job,body,true,true)
   on conflict(id) do update set body=excluded.body,active=true,external_enabled=true,revision=member_directory.revision+1,updated_at=now();
 else raise exception 'INVALID';end if;
 return target;
end $$;
revoke all on function public.directory_write(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.directory_write(uuid,text,jsonb) to service_role;

