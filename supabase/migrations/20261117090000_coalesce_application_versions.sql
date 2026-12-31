-- Coalesce rapid autosave updates to `applications` within a 5-minute window
-- so typing in the letter editor does not exhaust the 50-version retention cap
-- and erase meaningful AI-generated or earlier restore points.
--
-- Rules:
-- 1. Only applies to `applications` UPDATEs (never `career_profiles` or `experiences`).
-- 2. Never coalesces during `restore_document_version()` (undo snapshot preserved).
-- 3. Never coalesces when `tailored_cv_key` or `letter_key` changes (new AI generation).
-- 4. Never overwrites the very first baseline snapshot (requires >= 2 existing versions).

create or replace function public.capture_document_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  row_data jsonb;
  previous jsonb;
  next_snapshot jsonb;
  uid uuid;
  rid uuid;
  title text;
  latest_id uuid;
  latest_created timestamptz;
  latest_snapshot jsonb;
  existing_count integer;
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

    if TG_TABLE_NAME = 'applications' and coalesce(current_setting('app.version_restore', true), '') <> 'on' then
      select count(*) into existing_count
      from public.document_versions
      where user_id = uid and entity = 'applications' and record_id = rid;

      if existing_count >= 2 then
        select id, created_at, snapshot
        into latest_id, latest_created, latest_snapshot
        from public.document_versions
        where user_id = uid and entity = 'applications' and record_id = rid
        order by created_at desc, id desc
        limit 1;

        if latest_id is not null
          and latest_created >= clock_timestamp() - interval '5 minutes'
          and (next_snapshot->>'tailored_cv_key') is not distinct from (latest_snapshot->>'tailored_cv_key')
          and (next_snapshot->>'letter_key') is not distinct from (latest_snapshot->>'letter_key')
        then
          update public.document_versions
          set label = title,
              snapshot = next_snapshot,
              created_at = clock_timestamp()
          where id = latest_id;
          return new;
        end if;
      end if;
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

create or replace function public.restore_document_version(version_id uuid, expected_revision text) returns void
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
  -- Mark this transaction as an explicit restore so capture_document_version() never coalesces away the undo snapshot.
  perform set_config('app.version_restore', 'on', true);
  -- Only known versioned fields can be written, never ownership, IDs or tracking data.
  select string_agg(format('%I',key),',') into columns_sql from jsonb_object_keys(public.version_snapshot(v.entity,v.snapshot)) as key;
  execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I,$1)) where %I=$2 and user_id=$3',
    v.entity,columns_sql,columns_sql,v.entity,key_column) using v.snapshot,v.record_id,auth.uid();
  if v.entity = 'experiences' then update public.experiences set edited_at = now() where id=v.record_id and user_id=auth.uid(); end if;
end;
$$;
revoke all on function public.restore_document_version(uuid,text) from public, anon;
grant execute on function public.restore_document_version(uuid,text) to authenticated;
