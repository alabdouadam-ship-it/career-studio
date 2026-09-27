-- CV re-import support.
-- 1. edited_at marks records the user changed by hand; a null value on an
--    imported record means it is exactly as the CV import created it.
-- 2. save_career_records v2: deletions run first (so a record can be removed
--    and a same-named one added in one call), records can be flagged as edited,
--    and source_import_id follows the latest CV that updated a record.
-- 3. delete_cv_import removes an import and, optionally, its unedited records.

do $$
declare
  t text;
begin
  foreach t in array array['experiences', 'education', 'skills', 'credentials', 'hobbies'] loop
    execute format('alter table public.%I add column edited_at timestamptz', t);
    -- Records changed after creation were edited by hand before this column existed.
    execute format('update public.%I set edited_at = updated_at where updated_at > created_at + interval ''1 second''', t);
  end loop;
end;
$$;

create or replace function public.save_career_records(payload jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Authentication required' using errcode = '42501';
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
    insert into public.cv_imports (id, user_id, file_name, method, extracted_text, unassigned_text)
    select r.id, uid, coalesce(r.file_name, ''), r.method, coalesce(r.extracted_text, ''), coalesce(r.unassigned_text, '')
    from jsonb_to_record(payload -> 'cv_import')
      as r(id uuid, file_name text, method text, extracted_text text, unassigned_text text);
  end if;

  if payload ? 'profile' then
    insert into public.career_profiles as p (user_id, name, title, email, phone, location, website, linkedin, summary)
    select uid, coalesce(r.name, ''), coalesce(r.title, ''), coalesce(r.email, ''), coalesce(r.phone, ''),
      coalesce(r.location, ''), coalesce(r.website, ''), coalesce(r.linkedin, ''), coalesce(r.summary, '')
    from jsonb_to_record(payload -> 'profile')
      as r(name text, title text, email text, phone text, location text, website text, linkedin text, summary text)
    on conflict (user_id) do update set
      name = excluded.name, title = excluded.title, email = excluded.email, phone = excluded.phone,
      location = excluded.location, website = excluded.website, linkedin = excluded.linkedin, summary = excluded.summary;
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

  insert into public.experiences as e (id, user_id, role, company, location, start_date, end_date, is_current, description, notes, position, source_import_id, edited_at)
  select r.id, uid, coalesce(r.role, ''), coalesce(r.company, ''), coalesce(r.location, ''), coalesce(r.start_date, ''),
    coalesce(r.end_date, ''), coalesce(r.is_current, false), coalesce(r.description, ''), coalesce(r.notes, ''),
    coalesce(r.position, 0), r.source_import_id, case when coalesce(r.edited, false) then now() end
  from jsonb_to_recordset(coalesce(payload -> 'experiences', '[]'::jsonb))
    as r(id uuid, role text, company text, location text, start_date text, end_date text, is_current boolean,
      description text, notes text, position integer, source_import_id uuid, edited boolean)
  on conflict (id) do update set
    role = excluded.role, company = excluded.company, location = excluded.location, start_date = excluded.start_date,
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

-- Deletes one CV import. With remove_unedited, the records it created that the
-- user never edited are deleted too; other records keep their data and lose
-- their link to the import.
create or replace function public.delete_cv_import(import_id uuid, remove_unedited boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if remove_unedited then
    delete from public.experiences where user_id = uid and source_import_id = import_id and edited_at is null;
    delete from public.education where user_id = uid and source_import_id = import_id and edited_at is null;
    delete from public.skills where user_id = uid and source_import_id = import_id and edited_at is null;
    delete from public.credentials where user_id = uid and source_import_id = import_id and edited_at is null;
    delete from public.hobbies where user_id = uid and source_import_id = import_id and edited_at is null;
  end if;
  delete from public.cv_imports where user_id = uid and id = import_id;
end;
$$;

revoke all on function public.delete_cv_import(uuid, boolean) from public, anon;
grant execute on function public.delete_cv_import(uuid, boolean) to authenticated;
