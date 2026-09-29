-- Version only editable profile text, experience descriptions and application documents.
-- Captured in the same transaction as the successful save; rejected saves create nothing.
create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entity text not null check (entity in ('career_profiles','experiences','applications')),
  record_id uuid not null,
  label text not null,
  snapshot jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
create index document_versions_lookup on public.document_versions(user_id,entity,record_id,created_at desc);
alter table public.document_versions enable row level security;
revoke all on public.document_versions from anon, authenticated;
grant select, delete on public.document_versions to authenticated;
create policy versions_owner on public.document_versions for select to authenticated using (user_id = (select auth.uid()));
create policy versions_delete_owner on public.document_versions for delete to authenticated using (user_id = (select auth.uid()));

create function public.version_snapshot(entity text, source jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(key,value), '{}'::jsonb)
  from jsonb_each(source) where key = any(case entity
    when 'career_profiles' then array['name','title','email','phone','location','website','linkedin','summary']
    when 'experiences' then array['description']
    when 'applications' then array['tailored_cv','tailored_cv_key','letter_text','letter_generated','letter_key','cv_theme','cv_structure','show_linkedin_qr']
    else array[]::text[] end);
$$;
revoke all on function public.version_snapshot(text,jsonb) from public, anon;
grant execute on function public.version_snapshot(text,jsonb) to authenticated;

create function public.capture_document_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  row_data jsonb;
  previous jsonb;
  next_snapshot jsonb;
  uid uuid;
  rid uuid;
  title text;
begin
  row_data := case when TG_OP = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  uid := (row_data->>'user_id')::uuid;
  rid := coalesce((row_data->>'id')::uuid,uid);
  if TG_OP = 'DELETE' then
    delete from public.document_versions where user_id=uid and entity=TG_TABLE_NAME and record_id=rid;
    return old;
  end if;
  title := case TG_TABLE_NAME when 'career_profiles' then coalesce(row_data->>'name','')
    when 'experiences' then concat_ws(' — ',row_data->>'role',row_data->>'company')
    else coalesce(nullif(row_data->>'name',''),nullif(concat_ws(' — ',row_data->>'job_title',row_data->>'company'),''),'') end;
  next_snapshot := public.version_snapshot(TG_TABLE_NAME,row_data);
  if TG_OP = 'UPDATE' then
    previous := public.version_snapshot(TG_TABLE_NAME,to_jsonb(old));
    if previous = next_snapshot then return new; end if;
    if not exists (select 1 from public.document_versions where user_id=uid and entity=TG_TABLE_NAME and record_id=rid) then
      insert into public.document_versions(user_id,entity,record_id,label,snapshot) values(uid,TG_TABLE_NAME,rid,title,previous);
    end if;
  end if;
  insert into public.document_versions(user_id,entity,record_id,label,snapshot) values(uid,TG_TABLE_NAME,rid,title,next_snapshot);
  -- Bound storage to the latest 50 saved states per item, including the current one.
  delete from public.document_versions where id in (
    select id from public.document_versions where user_id=uid and entity=TG_TABLE_NAME and record_id=rid
    order by created_at desc,id desc offset 50
  );
  return new;
end;
$$;
revoke all on function public.capture_document_version() from public, anon, authenticated;
create trigger capture_versions after insert or update or delete on public.career_profiles for each row execute function public.capture_document_version();
create trigger capture_versions after insert or update or delete on public.experiences for each row execute function public.capture_document_version();
create trigger capture_versions after insert or update or delete on public.applications for each row execute function public.capture_document_version();

-- RLS and explicit owner checks apply to both reading and restoring.
create function public.preview_document_version(version_id uuid) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare v public.document_versions; current_row jsonb; key_column text;
begin
  select * into v from public.document_versions where id=version_id and user_id=auth.uid();
  if not found then raise exception 'Version unavailable' using errcode='42501'; end if;
  key_column := case when v.entity='career_profiles' then 'user_id' else 'id' end;
  execute format('select to_jsonb(r) from public.%I r where %I=$1 and user_id=$2',v.entity,key_column)
    into current_row using v.record_id,auth.uid();
  if current_row is null then raise exception 'Record unavailable' using errcode='P0002'; end if;
  return jsonb_build_object('version',to_jsonb(v),'current',public.version_snapshot(v.entity,current_row),
    'revision',md5(current_row::text));
end;
$$;
create function public.restore_document_version(version_id uuid, expected_revision text) returns void
language plpgsql security invoker set search_path = '' as $$
declare v public.document_versions; current_row jsonb; key_column text; columns_sql text;
begin
  select * into v from public.document_versions where id=version_id and user_id=auth.uid();
  if not found then raise exception 'Version unavailable' using errcode='42501'; end if;
  key_column := case when v.entity='career_profiles' then 'user_id' else 'id' end;
  execute format('select to_jsonb(r) from public.%I r where %I=$1 and user_id=$2 for update',v.entity,key_column)
    into current_row using v.record_id,auth.uid();
  if current_row is null then raise exception 'Record unavailable' using errcode='P0002'; end if;
  if expected_revision is distinct from md5(current_row::text) then raise exception 'Changed since preview' using errcode='40001'; end if;
  -- Only known versioned fields can be written, never ownership, IDs or tracking data.
  select string_agg(format('%I',key),',') into columns_sql from jsonb_object_keys(public.version_snapshot(v.entity,v.snapshot)) as key;
  execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I,$1)) where %I=$2 and user_id=$3',
    v.entity,columns_sql,columns_sql,v.entity,key_column) using v.snapshot,v.record_id,auth.uid();
  if v.entity = 'experiences' then update public.experiences set edited_at = now() where id=v.record_id and user_id=auth.uid(); end if;
end;
$$;
revoke all on function public.preview_document_version(uuid) from public, anon;
revoke all on function public.restore_document_version(uuid,text) from public, anon;
grant execute on function public.preview_document_version(uuid) to authenticated;
grant execute on function public.restore_document_version(uuid,text) to authenticated;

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
  delete from public.document_versions where user_id = uid;
end;
$$;
