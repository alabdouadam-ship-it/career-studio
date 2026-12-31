alter table public.career_profiles add column driving_license text not null default '' check(char_length(driving_license)<=80);

create or replace function public.save_career_records(payload jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  import_key uuid;
  digest text;
  previous_digest text;
begin
  if uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if payload ? 'cv_import' then
    import_key := (payload #>> '{cv_import,id}')::uuid;
    digest := encode(sha256(convert_to(payload::text, 'UTF8')), 'hex');
    perform pg_advisory_xact_lock(hashtextextended(uid::text || ':' || import_key::text, 712));
    select request_digest into previous_digest from public.cv_imports where id = import_key and user_id = uid;
    if found then
      if previous_digest = digest then return; end if;
      raise exception 'Import identifier already used for different data' using errcode = '22023';
    end if;
  end if;

  delete from public.experiences where user_id = uid
    and id = any (array(select jsonb_array_elements_text(coalesce(payload #> '{deletes,experiences}', '[]'::jsonb))::uuid));
  delete from public.education where user_id = uid
    and id = any (array(select jsonb_array_elements_text(coalesce(payload #> '{deletes,education}', '[]'::jsonb))::uuid));
  delete from public.skills where user_id = uid
    and id = any (array(select jsonb_array_elements_text(coalesce(payload #> '{deletes,skills}', '[]'::jsonb))::uuid));
  delete from public.credentials where user_id = uid
    and id = any (array(select jsonb_array_elements_text(coalesce(payload #> '{deletes,credentials}', '[]'::jsonb))::uuid));
  delete from public.hobbies where user_id = uid
    and id = any (array(select jsonb_array_elements_text(coalesce(payload #> '{deletes,hobbies}', '[]'::jsonb))::uuid));

  if payload ? 'cv_import' then
    insert into public.cv_imports (id, user_id, file_name, method, extracted_text, unassigned_text, request_digest)
    select r.id, uid, coalesce(r.file_name, ''), r.method, coalesce(r.extracted_text, ''), coalesce(r.unassigned_text, ''), digest
    from jsonb_to_record(payload -> 'cv_import')
      as r(id uuid, file_name text, method text, extracted_text text, unassigned_text text);
  end if;

  if payload ? 'profile' then
    insert into public.career_profiles as p (user_id, name, title, email, phone, location, website, linkedin, summary, driving_license)
    select uid, coalesce(r.name, ''), coalesce(r.title, ''), coalesce(r.email, ''), coalesce(r.phone, ''),
      coalesce(r.location, ''), coalesce(r.website, ''), coalesce(r.linkedin, ''), coalesce(r.summary, ''), coalesce(r.driving_license, '')
    from jsonb_to_record(payload -> 'profile')
      as r(name text, title text, email text, phone text, location text, website text, linkedin text, summary text, driving_license text)
    on conflict (user_id) do update set
      name = excluded.name, title = excluded.title, email = excluded.email, phone = excluded.phone,
      location = excluded.location, website = excluded.website, linkedin = excluded.linkedin, summary = excluded.summary, driving_license = case when payload->'profile' ? 'driving_license' then excluded.driving_license else p.driving_license end;
  end if;

  -- edited_at: set when the record is flagged as edited, otherwise unchanged.
  insert into public.skills as s (id, user_id, name, category, notes, position, source_import_id, edited_at)
  select r.id, uid, btrim(r.name), coalesce(r.category, ''), coalesce(r.notes, ''), coalesce(r.position, 0), r.source_import_id,
    case when coalesce(r.edited, false) then now() end
  from jsonb_to_recordset(coalesce(payload -> 'skills', '[]'::jsonb))
    as r(id uuid, name text, category text, notes text, position integer, source_import_id uuid, edited boolean)
  on conflict (id) do update set
    name = excluded.name, category = excluded.category, notes = excluded.notes, position = excluded.position,
    source_import_id = excluded.source_import_id, edited_at = coalesce(excluded.edited_at, s.edited_at)
  where s.user_id = uid;

  insert into public.experiences as e (id, user_id, role, company, location, start_date, end_date, is_current, description, notes, position, source_import_id, edited_at, show_on_cv)
  select r.id, uid, coalesce(r.role, ''), coalesce(r.company, ''), coalesce(r.location, ''), coalesce(r.start_date, ''),
    coalesce(r.end_date, ''), coalesce(r.is_current, false), coalesce(r.description, ''), coalesce(r.notes, ''),
    coalesce(r.position, 0), r.source_import_id, case when coalesce(r.edited, false) then now() end, coalesce(r.show_on_cv,(select prior.show_on_cv from public.experiences prior where prior.id=r.id and prior.user_id=uid),true)
  from jsonb_to_recordset(coalesce(payload -> 'experiences', '[]'::jsonb))
    as r(id uuid, role text, company text, location text, start_date text, end_date text, is_current boolean,
      description text, notes text, position integer, source_import_id uuid, edited boolean, show_on_cv boolean)
  on conflict (id) do update set
    show_on_cv = excluded.show_on_cv, role = excluded.role, company = excluded.company, location = excluded.location, start_date = excluded.start_date,
    end_date = excluded.end_date, is_current = excluded.is_current, description = excluded.description,
    notes = excluded.notes, position = excluded.position,
    source_import_id = excluded.source_import_id, edited_at = coalesce(excluded.edited_at, e.edited_at)
  where e.user_id = uid;

  insert into public.education as ed (id, user_id, qualification, institution, location, start_date, end_date, details, notes, position, source_import_id, edited_at)
  select r.id, uid, coalesce(r.qualification, ''), coalesce(r.institution, ''), coalesce(r.location, ''),
    coalesce(r.start_date, ''), coalesce(r.end_date, ''), coalesce(r.details, ''), coalesce(r.notes, ''),
    coalesce(r.position, 0), r.source_import_id, case when coalesce(r.edited, false) then now() end
  from jsonb_to_recordset(coalesce(payload -> 'education', '[]'::jsonb))
    as r(id uuid, qualification text, institution text, location text, start_date text, end_date text,
      details text, notes text, position integer, source_import_id uuid, edited boolean)
  on conflict (id) do update set
    qualification = excluded.qualification, institution = excluded.institution, location = excluded.location,
    start_date = excluded.start_date, end_date = excluded.end_date, details = excluded.details,
    notes = excluded.notes, position = excluded.position,
    source_import_id = excluded.source_import_id, edited_at = coalesce(excluded.edited_at, ed.edited_at)
  where ed.user_id = uid;

  insert into public.credentials as c (id, user_id, name, issuer, type, issue_date, expiry_date, credential_id, url, notes, position, source_import_id, edited_at)
  select r.id, uid, coalesce(r.name, ''), coalesce(r.issuer, ''), coalesce(r.type, ''), coalesce(r.issue_date, ''),
    coalesce(r.expiry_date, ''), coalesce(r.credential_id, ''), coalesce(r.url, ''), coalesce(r.notes, ''),
    coalesce(r.position, 0), r.source_import_id, case when coalesce(r.edited, false) then now() end
  from jsonb_to_recordset(coalesce(payload -> 'credentials', '[]'::jsonb))
    as r(id uuid, name text, issuer text, type text, issue_date text, expiry_date text, credential_id text,
      url text, notes text, position integer, source_import_id uuid, edited boolean)
  on conflict (id) do update set
    name = excluded.name, issuer = excluded.issuer, type = excluded.type, issue_date = excluded.issue_date,
    expiry_date = excluded.expiry_date, credential_id = excluded.credential_id, url = excluded.url,
    notes = excluded.notes, position = excluded.position,
    source_import_id = excluded.source_import_id, edited_at = coalesce(excluded.edited_at, c.edited_at)
  where c.user_id = uid;

  insert into public.hobbies as h (id, user_id, kind, name, details, show_on_cv, notes, position, source_import_id, edited_at)
  select r.id, uid, coalesce(r.kind, 'hobby'), btrim(r.name), coalesce(r.details, ''), coalesce(r.show_on_cv, false),
    coalesce(r.notes, ''), coalesce(r.position, 0), r.source_import_id, case when coalesce(r.edited, false) then now() end
  from jsonb_to_recordset(coalesce(payload -> 'hobbies', '[]'::jsonb))
    as r(id uuid, kind text, name text, details text, show_on_cv boolean, notes text, position integer,
      source_import_id uuid, edited boolean)
  on conflict (id) do update set
    kind = excluded.kind, name = excluded.name, details = excluded.details, show_on_cv = excluded.show_on_cv,
    notes = excluded.notes, position = excluded.position,
    source_import_id = excluded.source_import_id, edited_at = coalesce(excluded.edited_at, h.edited_at)
  where h.user_id = uid;

  -- Replace the skill links of each listed experience.
  delete from public.experience_skills es
  using jsonb_to_recordset(coalesce(payload -> 'experience_skills', '[]'::jsonb)) as r(experience_id uuid, skill_ids uuid[])
  where es.experience_id = r.experience_id and es.user_id = uid;

  insert into public.experience_skills (user_id, experience_id, skill_id, position)
  select uid, r.experience_id, link.skill_id, (link.ordinality - 1)::integer
  from jsonb_to_recordset(coalesce(payload -> 'experience_skills', '[]'::jsonb)) as r(experience_id uuid, skill_ids uuid[])
  cross join lateral unnest(coalesce(r.skill_ids, '{}'::uuid[])) with ordinality as link(skill_id, ordinality)
  on conflict (experience_id, skill_id) do nothing;
end;
$$;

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
   or exists(select 1 from jsonb_object_keys(body) f where f not in ('title','displayName','location','summary','sections','contactEmail','website','attachment','compensation','contactPhone','linkedin','drivingLicense')) then raise exception 'INVALID';end if;
  if body ? 'drivingLicense' and (jsonb_typeof(body->'drivingLicense') is distinct from 'string' or length(body->>'drivingLicense')>80) then raise exception 'INVALID';end if;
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



-- Keep workspace erasure complete without altering the existing deletion flow.
alter function public.clear_career_data() rename to clear_career_data_before_driving_licence;
revoke all on function public.clear_career_data_before_driving_licence() from public,anon,authenticated;
create function public.clear_career_data() returns void language plpgsql security definer set search_path='' as $$
begin
 update public.career_profiles set driving_license='' where user_id=auth.uid();
 perform public.clear_career_data_before_driving_licence();
end $$;
revoke all on function public.clear_career_data() from public,anon;
grant execute on function public.clear_career_data() to authenticated;
notify pgrst,'reload schema';

create or replace function public.version_snapshot(entity text, source jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(key,value), '{}'::jsonb)
  from jsonb_each(case when entity = 'applications' then jsonb_build_object('cv_layout',null) || source else source end) where key = any(case entity
    when 'career_profiles' then array['name','title','email','phone','location','website','linkedin','summary','driving_license']
    when 'experiences' then array['description']
    when 'applications' then array['tailored_cv','tailored_cv_key','letter_text','letter_generated','letter_key','cv_theme','cv_structure','show_linkedin_qr','document_language','cv_layout']
    else array[]::text[] end);
$$;
revoke all on function public.version_snapshot(text,jsonb) from public, anon;
grant execute on function public.version_snapshot(text,jsonb) to authenticated;
