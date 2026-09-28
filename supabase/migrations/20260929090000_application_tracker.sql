-- Tracking is independent of document autosave. Composite FK and RLS enforce ownership.
create table public.application_tracking (
  application_id uuid primary key,
  user_id uuid not null default auth.uid(),
  status text not null default 'preparing' check (status in ('preparing','applied','interview','offer','rejected','withdrawn')),
  notes text not null default '' check (char_length(notes) <= 10000),
  events jsonb not null default '[]' check (jsonb_typeof(events) = 'array'),
  revision integer not null default 0 check (revision >= 0),
  foreign key (application_id,user_id) references public.applications(id,user_id) on delete cascade
);
create index application_tracking_user_idx on public.application_tracking(user_id);
alter table public.application_tracking enable row level security;
revoke all on public.application_tracking from anon;
grant select, insert, update on public.application_tracking to authenticated;
create policy tracking_select on public.application_tracking for select to authenticated using (user_id = (select auth.uid()));
create policy tracking_insert on public.application_tracking for insert to authenticated with check (user_id = (select auth.uid()));
create policy tracking_update on public.application_tracking for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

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
  return to_jsonb(r);
end;
$$;
revoke all on function public.save_application_tracking(jsonb) from public, anon;
grant execute on function public.save_application_tracking(jsonb) to authenticated;
