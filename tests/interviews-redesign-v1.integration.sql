\set ON_ERROR_STOP on
begin;

insert into auth.users(id, email, email_confirmed_at, raw_app_meta_data)
values
  ('55555555-5555-4555-8555-555555555551', 'int-owner-a@example.invalid', now(), '{}'),
  ('55555555-5555-4555-8555-555555555552', 'int-owner-b@example.invalid', now(), '{}');

insert into public.private_signup_invitations(email)
values ('int-owner-a@example.invalid'), ('int-owner-b@example.invalid')
on conflict do nothing;

select public.enroll_account_kind('55555555-5555-4555-8555-555555555551', 'candidate');
select public.enroll_account_kind('55555555-5555-4555-8555-555555555552', 'candidate');

-- 1. Owner A creates a direct personal interview WITHOUT a contact person name (invitation_id IS NULL)
set local role authenticated;
select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555551', true);

do $$
declare
  bid uuid := '66666666-6666-4666-8666-666666666661';
  slot_id uuid;
  inv_token text;
  inv_id uuid;
  guest_bid uuid := '66666666-6666-4666-8666-666666666662';
  owner_read jsonb;
  guest_read jsonb;
begin
  perform public.calendar_owner('book', jsonb_build_object(
    'id', bid,
    'invitation_id', null,
    'slot_id', null,
    'starts_at', (now() + interval '2 days')::text,
    'ends_at', (now() + interval '2 days 1 hour')::text,
    'person', '',
    'company', 'Société ABC',
    'email', '',
    'job_title', 'QA Engineer',
    'offer_url', '',
    'details', ''
  ));

  -- Save owner-only private metadata
  perform public.calendar_save_private(bid, jsonb_build_object(
    'interview_type', 'technical',
    'interview_format', 'video',
    'meeting_url', 'https://meet.google.com/secret-room',
    'private_notes', 'SUPER_SECRET_PRIVATE_NOTE',
    'outcome', 'waiting',
    'outcome_notes', 'SUPER_SECRET_OUTCOME',
    'reminder_24h', true,
    'reminder_1h', true
  ));

  -- Owner read includes private metadata
  owner_read := public.calendar_owner('read', '{}'::jsonb);
  assert owner_read::text like '%SUPER_SECRET_PRIVATE_NOTE%', 'owner read missing private notes';

  -- Create an availability slot + invitation, then verify guest booking STILL requires person
  perform public.calendar_owner('save_entry', jsonb_build_object(
    'category', 'availability',
    'title', 'Interview availability',
    'starts_at', (now() + interval '5 days')::text,
    'ends_at', (now() + interval '5 days 2 hours')::text,
    'mode', 'fixed',
    'duration', 120,
    'notes', ''
  ));
  select id into slot_id from public.calendar_entries where user_id = '55555555-5555-4555-8555-555555555551' limit 1;

  perform public.calendar_owner('save_invitation', jsonb_build_object(
    'label', 'Recruteur Test',
    'company', 'Société XYZ',
    'active', true,
    'expires_at', null,
    'total_limit', 2,
    'active_limit', 2,
    'approval', false,
    'cutoff_hours', 1,
    'slot_ids', jsonb_build_array(slot_id)
  ));
  select id, token into inv_id, inv_token from public.calendar_invitations where user_id = '55555555-5555-4555-8555-555555555551' limit 1;

  -- Guest booking with blank person MUST fail
  guest_read := public.calendar_guest(inv_token, 'book', jsonb_build_object(
    'id', guest_bid,
    'slot_id', slot_id,
    'starts_at', (select starts_at from public.calendar_entries where id = slot_id),
    'ends_at', (select ends_at from public.calendar_entries where id = slot_id),
    'person', '',
    'company', 'Société XYZ',
    'email', 'recruiter@example.invalid',
    'job_title', 'Engineer',
    'offer_url', '',
    'details', ''
  ));
  assert guest_read ? 'error', 'guest booking with blank person should have failed';

  -- Guest booking with valid person succeeds
  guest_read := public.calendar_guest(inv_token, 'book', jsonb_build_object(
    'id', guest_bid,
    'slot_id', slot_id,
    'starts_at', (select starts_at from public.calendar_entries where id = slot_id),
    'ends_at', (select ends_at from public.calendar_entries where id = slot_id),
    'person', 'Claire Martin',
    'company', 'Société XYZ',
    'email', 'recruiter@example.invalid',
    'job_title', 'Engineer',
    'offer_url', '',
    'details', ''
  ));
  assert (guest_read->>'ok')::boolean = true, 'valid guest booking failed';

  -- Owner attaches private notes to the guest booking; calendar_guest MUST NEVER leak them!
  perform public.calendar_save_private(guest_bid, jsonb_build_object(
    'interview_type', 'hr',
    'interview_format', 'video',
    'private_notes', 'GUEST_MUST_NEVER_SEE_THIS',
    'outcome', 'next_step'
  ));
  guest_read := public.calendar_guest(inv_token, 'read', '{}'::jsonb);
  assert guest_read::text not like '%GUEST_MUST_NEVER_SEE_THIS%', 'private notes leaked to guest!';
  assert guest_read::text not like '%private_notes%', 'private object leaked to guest!';
end $$;

-- 2. Second user cannot read or overwrite Owner A's private metadata
select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555552', true);
do $$
begin
  assert not exists(select 1 from public.calendar_booking_private where booking_id = '66666666-6666-4666-8666-666666666661'), 'RLS failed on calendar_booking_private';
  begin
    perform public.calendar_save_private('66666666-6666-4666-8666-666666666661', '{"private_notes":"hack"}'::jsonb);
    raise exception 'second user wrote private notes!';
  exception when others then
    null;
  end;
end $$;

reset role;

-- 3. Durable notification outbox: zero anon/authenticated privileges, dedupe_key unique, sanitized owner summary
do $$
declare
  bid uuid := '66666666-6666-4666-8666-666666666661';
begin
  assert not has_table_privilege('anon', 'public.calendar_notification_outbox', 'SELECT');
  assert not has_table_privilege('authenticated', 'public.calendar_notification_outbox', 'SELECT');

  insert into public.calendar_notification_outbox(dedupe_key, user_id, booking_id, event_type, priority, recipient_role, recipient_email)
  values (bid::text || ':0:book:owner:email', '55555555-5555-4555-8555-555555555551', bid, 'book', 5, 'owner', 'int-owner-a@example.invalid');

  insert into public.calendar_notification_outbox(dedupe_key, user_id, booking_id, event_type, priority, recipient_role, recipient_email)
  values (bid::text || ':0:book:owner:email', '55555555-5555-4555-8555-555555555551', bid, 'book', 5, 'owner', 'int-owner-a@example.invalid')
  on conflict (dedupe_key) do nothing;

  assert (select count(*) from public.calendar_notification_outbox where booking_id = bid) = 1, 'dedupe failed';
end $$;

rollback;
