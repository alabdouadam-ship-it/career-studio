-- A single next action per application; application-only reminders, no email dispatch.
alter table public.application_tracking add column reminder jsonb;
alter table public.application_tracking add constraint valid_application_reminder check (
 reminder is null or (
  jsonb_typeof(reminder) = 'object'
  and jsonb_typeof(reminder->'action') = 'string'
  and char_length(btrim(reminder->>'action')) between 1 and 500
  and jsonb_typeof(reminder->'date') = 'string'
  and (reminder->>'date') ~ '^\d{4}-\d{2}-\d{2}$'
  and to_char((reminder->>'date')::date,'YYYY-MM-DD') = reminder->>'date'
  and jsonb_typeof(reminder->'done') = 'boolean'
 ) is true
);
create or replace function public.save_application_tracking(payload jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  app_id uuid := (payload->>'applicationId')::uuid;
  r public.application_tracking;
  event jsonb := payload->'event';
  event_id uuid;
  event_date date;
  found_index integer;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if not exists (select 1 from public.applications where id = app_id and user_id = auth.uid()) then
    raise exception 'Application not found' using errcode = '42501';
  end if;
  insert into public.application_tracking(application_id,user_id) values (app_id,auth.uid()) on conflict do nothing;
  select * into r from public.application_tracking where application_id = app_id and user_id = auth.uid() for update;
  if r.revision is distinct from (payload->>'revision')::integer then raise exception 'Stale revision' using errcode = '40001'; end if;
  if payload->>'notes' is null or char_length(payload->>'notes') > 10000 then raise exception 'Invalid notes'; end if;
  if event is not null and event <> 'null'::jsonb then
    if coalesce(event->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Invalid date'; end if;
    event_id := (event->>'id')::uuid;
    event_date := (event->>'date')::date;
    if event_id is null or event_date is null or event->>'status' is null or event->>'status' not in ('preparing','applied','interview','offer','rejected','withdrawn')
      or event->>'note' is null or char_length(event->>'note') > 4000 then raise exception 'Invalid event'; end if;
    event := jsonb_build_object('id',event_id,'date',to_char(event_date,'YYYY-MM-DD'),'status',event->>'status','note',event->>'note');
    select (ordinality-1)::integer into found_index from jsonb_array_elements(r.events) with ordinality where value->>'id' = event_id::text;
    if coalesce((payload->>'edit')::boolean,false) then
      if found_index is null then raise exception 'Event not found'; end if;
      -- Corrections change only the date/note, never the historical status.
      event := jsonb_set(event,'{status}',r.events->found_index->'status');
      r.events := jsonb_set(r.events,array[found_index::text],event);
    else
      if found_index is not null then raise exception 'Duplicate event'; end if;
      r.events := r.events || jsonb_build_array(event);
      r.status := event->>'status';
    end if;
  end if;
  update public.application_tracking set status = r.status, notes = payload->>'notes', events = r.events, revision = r.revision+1
    where application_id = app_id and user_id = auth.uid() returning * into r;
  if payload ? 'reminder' then
    update public.application_tracking set reminder = nullif(payload->'reminder','null'::jsonb)
      where application_id = app_id and user_id = auth.uid() returning * into r;
  end if;
  return to_jsonb(r);
end;
$$;
