-- Career Studio: career profile, granular career records, CV imports, and
-- job applications. Every row belongs to one auth user and is protected by
-- Row Level Security. No anonymous access; no service-role key is required.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Raw text of each imported CV, kept for provenance. Text that could not be
-- attached to any record is kept in unassigned_text.
create table public.cv_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  file_name text not null default '' check (char_length(file_name) <= 300),
  method text not null check (method in ('ai', 'rules')),
  extracted_text text not null check (char_length(extracted_text) <= 500000),
  unassigned_text text not null default '' check (char_length(unassigned_text) <= 100000),
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create index cv_imports_user_created_idx on public.cv_imports (user_id, created_at desc);

create table public.career_profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 200),
  title text not null default '' check (char_length(title) <= 200),
  email text not null default '' check (char_length(email) <= 320),
  phone text not null default '' check (char_length(phone) <= 80),
  location text not null default '' check (char_length(location) <= 200),
  website text not null default '' check (char_length(website) <= 500),
  linkedin text not null default '' check (char_length(linkedin) <= 500),
  summary text not null default '' check (char_length(summary) <= 6000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Each record has "notes": CV text that explains this item but fits no other
-- field. source_import_id links the record to the CV it came from.
create table public.experiences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  role text not null default '' check (char_length(role) <= 200),
  company text not null default '' check (char_length(company) <= 200),
  location text not null default '' check (char_length(location) <= 200),
  start_date text not null default '' check (char_length(start_date) <= 60),
  end_date text not null default '' check (char_length(end_date) <= 60),
  is_current boolean not null default false,
  description text not null default '' check (char_length(description) <= 10000),
  notes text not null default '' check (char_length(notes) <= 10000),
  position integer not null default 0,
  source_import_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (source_import_id, user_id) references public.cv_imports (id, user_id) on delete set null (source_import_id)
);
create index experiences_user_position_idx on public.experiences (user_id, position);

create table public.education (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  qualification text not null default '' check (char_length(qualification) <= 300),
  institution text not null default '' check (char_length(institution) <= 200),
  location text not null default '' check (char_length(location) <= 200),
  start_date text not null default '' check (char_length(start_date) <= 60),
  end_date text not null default '' check (char_length(end_date) <= 60),
  details text not null default '' check (char_length(details) <= 6000),
  notes text not null default '' check (char_length(notes) <= 10000),
  position integer not null default 0,
  source_import_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (source_import_id, user_id) references public.cv_imports (id, user_id) on delete set null (source_import_id)
);
create index education_user_position_idx on public.education (user_id, position);

create table public.skills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  category text not null default '' check (char_length(category) <= 80),
  notes text not null default '' check (char_length(notes) <= 4000),
  position integer not null default 0,
  source_import_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (source_import_id, user_id) references public.cv_imports (id, user_id) on delete set null (source_import_id)
);
create unique index skills_user_name_key on public.skills (user_id, lower(name));
create index skills_user_position_idx on public.skills (user_id, position);

-- Skills used in an experience. Removing a link keeps the profile skill;
-- deleting a profile skill removes its links.
create table public.experience_skills (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  experience_id uuid not null,
  skill_id uuid not null,
  position integer not null default 0,
  primary key (experience_id, skill_id),
  foreign key (experience_id, user_id) references public.experiences (id, user_id) on delete cascade,
  foreign key (skill_id, user_id) references public.skills (id, user_id) on delete cascade
);
create index experience_skills_user_idx on public.experience_skills (user_id);
create index experience_skills_skill_idx on public.experience_skills (skill_id);

create table public.credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 300),
  issuer text not null default '' check (char_length(issuer) <= 200),
  type text not null default '' check (char_length(type) <= 80),
  issue_date text not null default '' check (char_length(issue_date) <= 60),
  expiry_date text not null default '' check (char_length(expiry_date) <= 60),
  credential_id text not null default '' check (char_length(credential_id) <= 120),
  url text not null default '' check (char_length(url) <= 500),
  notes text not null default '' check (char_length(notes) <= 10000),
  position integer not null default 0,
  source_import_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (source_import_id, user_id) references public.cv_imports (id, user_id) on delete set null (source_import_id)
);
create index credentials_user_position_idx on public.credentials (user_id, position);

-- Hobbies, interests, and habits.
create table public.hobbies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null default 'hobby' check (kind in ('interest', 'hobby', 'habit')),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  details text not null default '' check (char_length(details) <= 2000),
  show_on_cv boolean not null default false,
  notes text not null default '' check (char_length(notes) <= 4000),
  position integer not null default 0,
  source_import_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (source_import_id, user_id) references public.cv_imports (id, user_id) on delete set null (source_import_id)
);
create index hobbies_user_position_idx on public.hobbies (user_id, position);

-- One row per job application: target, owner instructions, generated
-- documents, and the AI match report. *_key columns fingerprint the inputs a
-- draft was generated from, so the app can flag outdated drafts.
create table public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  job_title text not null default '' check (char_length(job_title) <= 300),
  company text not null default '' check (char_length(company) <= 300),
  job_offer text not null default '' check (char_length(job_offer) <= 60000),
  cv_instructions text not null default '' check (char_length(cv_instructions) <= 3000),
  letter_instructions text not null default '' check (char_length(letter_instructions) <= 3000),
  include_cv boolean not null default true,
  include_letter boolean not null default true,
  include_imported_text boolean not null default false,
  cv_theme text not null default 'cobalt' check (cv_theme in ('cobalt', 'ocean', 'plum', 'forest', 'mono')),
  cv_structure text not null default 'single' check (cv_structure in ('single', 'sidebar')),
  tailored_cv jsonb check (tailored_cv is null or octet_length(tailored_cv::text) <= 200000),
  tailored_cv_key text not null default '' check (char_length(tailored_cv_key) <= 64),
  letter_text text not null default '' check (char_length(letter_text) <= 30000),
  letter_generated boolean not null default false,
  letter_key text not null default '' check (char_length(letter_key) <= 64),
  match_report jsonb check (match_report is null or octet_length(match_report::text) <= 100000),
  match_key text not null default '' check (char_length(match_key) <= 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index applications_user_updated_idx on public.applications (user_id, updated_at desc);

-- updated_at maintenance
do $$
declare
  t text;
begin
  foreach t in array array['career_profiles', 'experiences', 'education', 'skills', 'credentials', 'hobbies', 'applications'] loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      t || '_set_updated_at', t
    );
  end loop;
end;
$$;

-- Row Level Security: each user can only see and change their own rows.
do $$
declare
  t text;
begin
  foreach t in array array['cv_imports', 'career_profiles', 'experiences', 'education', 'skills', 'experience_skills', 'credentials', 'hobbies', 'applications'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || '_delete_own', t);
  end loop;
end;
$$;

-- Saves several career changes in one transaction: an optional CV import,
-- the profile, upserted records, experience-skill links, and deletions.
-- Runs with the caller's rights, so RLS still applies to every statement.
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

  insert into public.skills as s (id, user_id, name, category, notes, position, source_import_id)
  select r.id, uid, btrim(r.name), coalesce(r.category, ''), coalesce(r.notes, ''), coalesce(r.position, 0), r.source_import_id
  from jsonb_to_recordset(coalesce(payload -> 'skills', '[]'::jsonb))
    as r(id uuid, name text, category text, notes text, position integer, source_import_id uuid)
  on conflict (id) do update set
    name = excluded.name, category = excluded.category, notes = excluded.notes, position = excluded.position
  where s.user_id = uid;

  insert into public.experiences as e (id, user_id, role, company, location, start_date, end_date, is_current, description, notes, position, source_import_id)
  select r.id, uid, coalesce(r.role, ''), coalesce(r.company, ''), coalesce(r.location, ''), coalesce(r.start_date, ''),
    coalesce(r.end_date, ''), coalesce(r.is_current, false), coalesce(r.description, ''), coalesce(r.notes, ''),
    coalesce(r.position, 0), r.source_import_id
  from jsonb_to_recordset(coalesce(payload -> 'experiences', '[]'::jsonb))
    as r(id uuid, role text, company text, location text, start_date text, end_date text, is_current boolean,
      description text, notes text, position integer, source_import_id uuid)
  on conflict (id) do update set
    role = excluded.role, company = excluded.company, location = excluded.location, start_date = excluded.start_date,
    end_date = excluded.end_date, is_current = excluded.is_current, description = excluded.description,
    notes = excluded.notes, position = excluded.position
  where e.user_id = uid;

  insert into public.education as ed (id, user_id, qualification, institution, location, start_date, end_date, details, notes, position, source_import_id)
  select r.id, uid, coalesce(r.qualification, ''), coalesce(r.institution, ''), coalesce(r.location, ''),
    coalesce(r.start_date, ''), coalesce(r.end_date, ''), coalesce(r.details, ''), coalesce(r.notes, ''),
    coalesce(r.position, 0), r.source_import_id
  from jsonb_to_recordset(coalesce(payload -> 'education', '[]'::jsonb))
    as r(id uuid, qualification text, institution text, location text, start_date text, end_date text,
      details text, notes text, position integer, source_import_id uuid)
  on conflict (id) do update set
    qualification = excluded.qualification, institution = excluded.institution, location = excluded.location,
    start_date = excluded.start_date, end_date = excluded.end_date, details = excluded.details,
    notes = excluded.notes, position = excluded.position
  where ed.user_id = uid;

  insert into public.credentials as c (id, user_id, name, issuer, type, issue_date, expiry_date, credential_id, url, notes, position, source_import_id)
  select r.id, uid, coalesce(r.name, ''), coalesce(r.issuer, ''), coalesce(r.type, ''), coalesce(r.issue_date, ''),
    coalesce(r.expiry_date, ''), coalesce(r.credential_id, ''), coalesce(r.url, ''), coalesce(r.notes, ''),
    coalesce(r.position, 0), r.source_import_id
  from jsonb_to_recordset(coalesce(payload -> 'credentials', '[]'::jsonb))
    as r(id uuid, name text, issuer text, type text, issue_date text, expiry_date text, credential_id text,
      url text, notes text, position integer, source_import_id uuid)
  on conflict (id) do update set
    name = excluded.name, issuer = excluded.issuer, type = excluded.type, issue_date = excluded.issue_date,
    expiry_date = excluded.expiry_date, credential_id = excluded.credential_id, url = excluded.url,
    notes = excluded.notes, position = excluded.position
  where c.user_id = uid;

  insert into public.hobbies as h (id, user_id, kind, name, details, show_on_cv, notes, position, source_import_id)
  select r.id, uid, coalesce(r.kind, 'hobby'), btrim(r.name), coalesce(r.details, ''), coalesce(r.show_on_cv, false),
    coalesce(r.notes, ''), coalesce(r.position, 0), r.source_import_id
  from jsonb_to_recordset(coalesce(payload -> 'hobbies', '[]'::jsonb))
    as r(id uuid, kind text, name text, details text, show_on_cv boolean, notes text, position integer, source_import_id uuid)
  on conflict (id) do update set
    kind = excluded.kind, name = excluded.name, details = excluded.details, show_on_cv = excluded.show_on_cv,
    notes = excluded.notes, position = excluded.position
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
end;
$$;

-- Deletes every career record, CV import, and application of the caller and
-- empties the profile. The auth account itself is kept.
create or replace function public.clear_career_data()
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
  delete from public.applications where user_id = uid;
  delete from public.experience_skills where user_id = uid;
  delete from public.experiences where user_id = uid;
  delete from public.education where user_id = uid;
  delete from public.skills where user_id = uid;
  delete from public.credentials where user_id = uid;
  delete from public.hobbies where user_id = uid;
  delete from public.cv_imports where user_id = uid;
  update public.career_profiles set
    name = '', title = '', email = '', phone = '', location = '', website = '', linkedin = '', summary = ''
  where user_id = uid;
end;
$$;

revoke all on function public.save_career_records(jsonb) from public, anon;
revoke all on function public.clear_career_data() from public, anon;
grant execute on function public.save_career_records(jsonb) to authenticated;
grant execute on function public.clear_career_data() to authenticated;
