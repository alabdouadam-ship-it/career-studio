-- Career Studio | Entretiens Redesign v1 (INT-01..INT-09)
-- Additive migration preserving all legacy bookings, invitations, recurring availability, and guest isolation.
-- 1) Allow optional `person` on direct owner-created interviews (invitation_id IS NULL) while keeping `person` required for external guest bookings.
-- 2) Dedicated owner-only `public.calendar_booking_private` table so `calendar_guest` can NEVER leak private notes, outcome, reminders, or meeting links.
-- 3) Durable `public.calendar_notification_outbox` with deduplication key and sanitized owner status summary.

-- 1. Relax person check constraint on calendar_bookings; enforce via trigger depending on invitation_id.
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.calendar_bookings'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%person%'
  loop
    execute format('alter table public.calendar_bookings drop constraint %I', c_name);
  end loop;
end $$;

alter table public.calendar_bookings
  add constraint calendar_bookings_person_len check (char_length(person) <= 200);

create or replace function public.calendar_check_booking_contacts()
returns trigger language plpgsql set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' then
    if row(new.person, new.company, new.email, new.invitation_id)
       is not distinct from row(old.person, old.company, old.email, old.invitation_id) then
      return new;
    end if;
  end if;
  if new.company !~ '[^[:space:]]'
     or (new.invitation_id is not null and new.person !~ '[^[:space:]]')
     or (new.email <> '' and new.email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'Invalid booking contact details' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.calendar_check_booking_contacts() from public, anon, authenticated;

create or replace function public.calendar_update_booking(booking uuid, expected_revision integer, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b public.calendar_bookings;
begin
  if uid is null then raise exception 'AUTH_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 771));
  select * into b from public.calendar_bookings where id = booking and user_id = uid for update;
  if not found then raise exception 'BOOKING_UNAVAILABLE'; end if;
  if b.revision is distinct from expected_revision then raise exception 'STALE'; end if;
  if b.status not in ('pending', 'confirmed', 'completed') then raise exception 'BOOKING_CLOSED'; end if;
  if coalesce(btrim(p->>'company'), '') = '' then raise exception 'INVALID'; end if;
  if b.invitation_id is not null and coalesce(btrim(p->>'person'), '') = '' then raise exception 'INVALID'; end if;
  update public.calendar_bookings set
    person = btrim(coalesce(p->>'person', '')),
    company = btrim(p->>'company'),
    email = btrim(coalesce(p->>'email', '')),
    job_title = btrim(coalesce(p->>'job_title', '')),
    offer_url = btrim(coalesce(p->>'offer_url', '')),
    details = coalesce(p->>'details', ''),
    revision = revision + 1,
    history = history || jsonb_build_array(jsonb_build_object('at', clock_timestamp(), 'action', 'edit', 'by', 'owner'))
  where id = booking returning * into b;
  return jsonb_build_object('ok', true, 'revision', b.revision);
end;
$$;
revoke all on function public.calendar_update_booking(uuid, integer, jsonb) from public, anon;
grant execute on function public.calendar_update_booking(uuid, integer, jsonb) to authenticated;

-- 2. Owner-only private interview metadata (strictly isolated from calendar_guest)
create table if not exists public.calendar_booking_private (
  booking_id uuid primary key references public.calendar_bookings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  interview_type text not null default 'other' check (interview_type in ('hr', 'technical', 'manager', 'other')),
  interview_format text not null default 'tbd' check (interview_format in ('video', 'phone', 'onsite', 'tbd')),
  meeting_url text not null default '' check (char_length(meeting_url) <= 1000),
  meeting_phone text not null default '' check (char_length(meeting_phone) <= 60),
  meeting_address text not null default '' check (char_length(meeting_address) <= 500),
  private_notes text not null default '' check (char_length(private_notes) <= 8000),
  outcome text not null default '' check (outcome in ('', 'waiting', 'next_step', 'offer', 'rejected', 'withdrawn')),
  outcome_notes text not null default '' check (char_length(outcome_notes) <= 8000),
  followup_date date,
  reminder_24h boolean not null default true,
  reminder_1h boolean not null default true,
  thank_you_draft text not null default '' check (char_length(thank_you_draft) <= 4000),
  updated_at timestamptz not null default now()
);
create index if not exists calendar_booking_private_user_idx on public.calendar_booking_private(user_id);

alter table public.calendar_booking_private enable row level security;
revoke all on public.calendar_booking_private from public, anon, authenticated;
grant select on public.calendar_booking_private to authenticated;
grant select, insert, update, delete on public.calendar_booking_private to service_role;

drop policy if exists booking_private_owner on public.calendar_booking_private;
create policy booking_private_owner on public.calendar_booking_private
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.calendar_save_private(p_booking uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  b public.calendar_bookings;
  v_type text := coalesce(nullif(btrim(p->>'interview_type'), ''), 'other');
  v_format text := coalesce(nullif(btrim(p->>'interview_format'), ''), 'tbd');
  v_outcome text := coalesce(btrim(p->>'outcome'), '');
  v_followup date := case when coalesce(btrim(p->>'followup_date'), '') = '' then null else (p->>'followup_date')::date end;
begin
  if uid is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into b from public.calendar_bookings where id = p_booking and user_id = uid;
  if not found then raise exception 'BOOKING_UNAVAILABLE'; end if;
  if v_type not in ('hr', 'technical', 'manager', 'other') then raise exception 'INVALID'; end if;
  if v_format not in ('video', 'phone', 'onsite', 'tbd') then raise exception 'INVALID'; end if;
  if v_outcome not in ('', 'waiting', 'next_step', 'offer', 'rejected', 'withdrawn') then raise exception 'INVALID'; end if;

  insert into public.calendar_booking_private (
    booking_id, user_id, interview_type, interview_format,
    meeting_url, meeting_phone, meeting_address,
    private_notes, outcome, outcome_notes, followup_date,
    reminder_24h, reminder_1h, thank_you_draft, updated_at
  ) values (
    p_booking, uid, v_type, v_format,
    btrim(coalesce(p->>'meeting_url', '')),
    btrim(coalesce(p->>'meeting_phone', '')),
    btrim(coalesce(p->>'meeting_address', '')),
    coalesce(p->>'private_notes', ''),
    v_outcome,
    coalesce(p->>'outcome_notes', ''),
    v_followup,
    coalesce((p->>'reminder_24h')::boolean, true),
    coalesce((p->>'reminder_1h')::boolean, true),
    coalesce(p->>'thank_you_draft', ''),
    now()
  )
  on conflict (booking_id) do update set
    interview_type = excluded.interview_type,
    interview_format = excluded.interview_format,
    meeting_url = excluded.meeting_url,
    meeting_phone = excluded.meeting_phone,
    meeting_address = excluded.meeting_address,
    private_notes = excluded.private_notes,
    outcome = excluded.outcome,
    outcome_notes = excluded.outcome_notes,
    followup_date = excluded.followup_date,
    reminder_24h = excluded.reminder_24h,
    reminder_1h = excluded.reminder_1h,
    thank_you_draft = excluded.thank_you_draft,
    updated_at = now();

  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.calendar_save_private(uuid, jsonb) from public, anon;
grant execute on function public.calendar_save_private(uuid, jsonb) to authenticated;

-- Update calendar_owner('read') to attach owner-only private object to each booking while preserving all existing actions.
create or replace function public.calendar_owner(action text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); eid uuid; e public.calendar_entries; inv public.calendar_invitations; a timestamptz; z timestamptz; ids uuid[];
begin
 if uid is null then raise exception 'AUTH_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text, 771));
 if action = 'read' then
  return jsonb_build_object(
   'entries', coalesce((select jsonb_agg(to_jsonb(x) order by starts_at) from public.calendar_entries x where user_id = uid), '[]'),
   'invitations', coalesce((select jsonb_agg(to_jsonb(x) - 'rate_since' - 'rate_count' order by label) from public.calendar_invitations x where user_id = uid), '[]'),
   'bookings', coalesce((
     select jsonb_agg(
       to_jsonb(x) || jsonb_build_object(
         'private',
         case when pr.booking_id is null then null else to_jsonb(pr) - 'booking_id' - 'user_id' end
       )
       order by x.starts_at
     )
     from public.calendar_bookings x
     left join public.calendar_booking_private pr on pr.booking_id = x.id and pr.user_id = uid
     where x.user_id = uid
   ), '[]')
  );
 elsif action = 'save_entry' then
  eid := coalesce((p->>'id')::uuid, gen_random_uuid()); a := (p->>'starts_at')::timestamptz; z := (p->>'ends_at')::timestamptz;
  select * into e from public.calendar_entries where id = eid and user_id = uid;
  if p ? 'id' and (e.id is null or e.revision is distinct from (p->>'revision')::integer) then raise exception 'STALE'; end if;
  if e.id is not null and exists(select 1 from public.calendar_bookings where slot_id = eid and status in ('pending', 'confirmed')) then raise exception 'ENTRY_IN_USE'; end if;
  if p->>'category' <> 'availability' and public.calendar_conflict(uid, a, z, null, eid) then raise exception 'CONFLICT'; end if;
  insert into public.calendar_entries(id, user_id, category, title, starts_at, ends_at, mode, duration, notes, availability_group)
   values(eid, uid, p->>'category', btrim(p->>'title'), a, z, p->>'mode', (p->>'duration')::integer, coalesce(p->>'notes', ''), case when p->>'category' = 'availability' then coalesce(nullif(trim(p->>'availability_group'), ''), '') else '' end)
   on conflict(id) do update set category = excluded.category, title = excluded.title, starts_at = excluded.starts_at, ends_at = excluded.ends_at, mode = excluded.mode, duration = excluded.duration, notes = excluded.notes, availability_group = excluded.availability_group, revision = calendar_entries.revision + 1;
 elsif action = 'delete_entry' then
  if exists(select 1 from public.calendar_bookings where user_id = uid and slot_id = (p->>'id')::uuid and status in ('pending', 'confirmed')) then raise exception 'ENTRY_IN_USE'; end if;
  delete from public.calendar_entries where id = (p->>'id')::uuid and user_id = uid and revision = (p->>'revision')::integer;
  if not found then raise exception 'STALE'; end if;
 elsif action = 'save_invitation' then
  eid := coalesce((p->>'id')::uuid, gen_random_uuid());
  select * into inv from public.calendar_invitations where id = eid and user_id = uid;
  if p ? 'id' and (inv.id is null or inv.revision is distinct from (p->>'revision')::integer) then raise exception 'STALE'; end if;
  if p->'slot_ids' is not null and p->'slot_ids' <> 'null'::jsonb then
   select coalesce(array_agg(value::uuid), array[]::uuid[]) into ids from jsonb_array_elements_text(p->'slot_ids');
   if exists(select 1 from unnest(ids) v where not exists(select 1 from public.calendar_entries where id = v and user_id = uid and category = 'availability') and not(v = any(coalesce(inv.slot_ids, '{}'::uuid[])))) then raise exception 'SLOT_UNAVAILABLE'; end if;
   select coalesce(array_agg(v), '{}'::uuid[]) into ids from unnest(ids) v where exists(select 1 from public.calendar_entries where id = v and user_id = uid and category = 'availability');
  end if;
  insert into public.calendar_invitations(id, user_id, label, company, active, expires_at, total_limit, active_limit, approval, cutoff_hours, slot_ids, host_name, host_email)
   values(eid, uid, btrim(p->>'label'), coalesce(p->>'company', ''), (p->>'active')::boolean, (p->>'expires_at')::timestamptz, (p->>'total_limit')::integer, (p->>'active_limit')::integer, (p->>'approval')::boolean, (p->>'cutoff_hours')::integer, ids, btrim(coalesce(p->>'host_name', inv.host_name, '')), btrim(coalesce(p->>'host_email', inv.host_email, '')))
   on conflict(id) do update set label = excluded.label, company = excluded.company, active = excluded.active, expires_at = excluded.expires_at, total_limit = excluded.total_limit, active_limit = excluded.active_limit, approval = excluded.approval, cutoff_hours = excluded.cutoff_hours, slot_ids = excluded.slot_ids, host_name = excluded.host_name, host_email = excluded.host_email, revision = calendar_invitations.revision + 1;
 elsif action = 'rotate' then
  update public.calendar_invitations set token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), revision = revision + 1
   where id = (p->>'id')::uuid and user_id = uid and revision = (p->>'revision')::integer;
  if not found then raise exception 'STALE'; end if;
 elsif action in ('book', 'move', 'approve', 'cancel', 'decline', 'complete') then
  perform public.calendar_change_booking(uid, (p->>'invitation_id')::uuid, true, action, p);
 else raise exception 'INVALID'; end if;
 return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.calendar_owner(text, jsonb) from public, anon;
grant execute on function public.calendar_owner(text, jsonb) to authenticated;

-- 3. Durable operational notification outbox (service_role only, deduped by booking:revision:event:role:channel)
create table if not exists public.calendar_notification_outbox (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique check (char_length(dedupe_key) between 4 and 240),
  user_id uuid not null references auth.users(id) on delete cascade,
  booking_id uuid references public.calendar_bookings(id) on delete cascade,
  event_type text not null check (event_type in ('book', 'move', 'cancel', 'approve', 'decline', 'reminder_24h', 'reminder_1h')),
  priority integer not null default 10,
  recipient_role text not null check (recipient_role in ('owner', 'guest')),
  recipient_email text not null check (char_length(recipient_email) <= 320),
  locale text not null default 'fr' check (locale in ('fr', 'en')),
  scheduled_for timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'failed', 'cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  last_error text,
  provider_id text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists calendar_notification_outbox_due_idx
  on public.calendar_notification_outbox(status, priority, scheduled_for, next_attempt_at);
create index if not exists calendar_notification_outbox_booking_idx
  on public.calendar_notification_outbox(booking_id);

alter table public.calendar_notification_outbox enable row level security;
revoke all on public.calendar_notification_outbox from public, anon, authenticated;
grant select, insert, update, delete on public.calendar_notification_outbox to service_role;

-- Sanitized per-booking notification status summary for the authenticated owner (no emails, no tokens, no private content)
create or replace function public.calendar_notification_summary(p_booking uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'event_type', o.event_type,
        'recipient_role', o.recipient_role,
        'status', o.status,
        'scheduled_for', o.scheduled_for,
        'sent_at', o.sent_at,
        'attempts', o.attempts
      )
      order by o.created_at desc
    ),
    '[]'::jsonb
  )
  from public.calendar_notification_outbox o
  join public.calendar_bookings b on b.id = o.booking_id
  where o.booking_id = p_booking
    and b.user_id = auth.uid();
$$;
revoke all on function public.calendar_notification_summary(uuid) from public, anon;
grant execute on function public.calendar_notification_summary(uuid) to authenticated;

notify pgrst, 'reload schema';
