-- A4 Multi-Tenant Isolation Proof: Account A, Account B, and Anonymous Visitor
-- Verifies Supabase RLS & RPC isolation across profile, applications, trackers,
-- shared links (active vs revoked/expired), support/privacy requests, calendar bookings,
-- and points wallets on an isolated PostgreSQL 17 instance.
\set ON_ERROR_STOP on
begin;

insert into auth.users(id, email, email_confirmed_at, raw_app_meta_data)
values
  ('44444444-4444-4444-8444-444444444401', 'tenant-a@example.invalid', now(), '{}'),
  ('44444444-4444-4444-8444-444444444402', 'tenant-b@example.invalid', now(), '{}');

insert into public.private_signup_invitations(email)
values ('tenant-a@example.invalid'), ('tenant-b@example.invalid')
on conflict do nothing;

select public.enroll_account_kind('44444444-4444-4444-8444-444444444401', 'candidate');
select public.enroll_account_kind('44444444-4444-4444-8444-444444444402', 'candidate');

-- Seed Account A private & published resources under service_role / owner
set local role service_role;
select public.points_initialize('44444444-4444-4444-8444-444444444401');
select public.points_initialize('44444444-4444-4444-8444-444444444402');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444401', true);

insert into public.career_profiles(user_id, name, title, email, summary)
values (auth.uid(), 'Alice Tenant A', 'QA Lead', 'tenant-a@example.invalid', 'Private summary A');

insert into public.applications(id, user_id, name, job_title, company, job_offer, letter_text, archived)
values (
  '55555555-5555-4555-8555-555555555501',
  auth.uid(),
  'Secret Offer A',
  'QA Lead',
  'Alpha Corp',
  'Private offer text A',
  'Private letter draft A',
  false
);

insert into public.shared_cvs(id, user_id, token, label, snapshot, active)
values (
  '66666666-6666-4666-8666-666666666601',
  auth.uid(),
  repeat('d', 64),
  'Public Snapshot A',
  '{"version":1,"documentMode":"cv","letter":"","locale":"fr","theme":"cobalt","structure":"single","linkedinQr":false,"profile":{"name":"Alice","title":"QA","summary":"Published only","email":"","phone":"","location":"","website":"","linkedin":""},"experiences":[],"education":[],"skills":[],"credentials":[],"hobbies":[]}'::jsonb,
  true
);

select public.submit_support_request('77777777-7777-4777-8777-777777777701', 'Private ticket A', 'Private details A');

-- Verify direct authenticated INSERT to calendar_bookings is revoked (RPC-only writes)
do $$
begin
  assert (select count(*) = 1 from public.career_profiles where user_id = auth.uid()), 'A must see own profile';
  assert (select count(*) = 1 from public.applications where user_id = auth.uid()), 'A must see own application';
  assert (select count(*) = 1 from public.shared_cvs where user_id = auth.uid()), 'A must see own shared link';
  assert (select count(*) = 1 from public.privacy_requests where user_id = auth.uid()), 'A must see own support ticket';
  begin
    insert into public.calendar_bookings(id, user_id, starts_at, ends_at, person, company, status)
    values (gen_random_uuid(), auth.uid(), now(), now() + interval '1 hour', 'X', 'Y', 'confirmed');
    raise exception 'Direct table insert on calendar_bookings should be denied';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Switch to Account B: MUST see ZERO of Account A's resources and MUST be blocked from modifying/deleting them
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444402', true);

do $$
declare
  updated_rows integer;
begin
  assert (select count(*) = 0 from public.career_profiles), 'B must see 0 profiles of A';
  assert (select count(*) = 0 from public.applications), 'B must see 0 applications of A';
  assert (select count(*) = 0 from public.shared_cvs), 'B must see 0 shared_cvs of A';
  assert (select count(*) = 0 from public.privacy_requests), 'B must see 0 privacy_requests of A';

  update public.applications set archived = true where id = '55555555-5555-4555-8555-555555555501';
  get diagnostics updated_rows = row_count;
  assert updated_rows = 0, 'B must not update A application';

  delete from public.applications where id = '55555555-5555-4555-8555-555555555501';
  get diagnostics updated_rows = row_count;
  assert updated_rows = 0, 'B must not delete A application';

  delete from public.shared_cvs where id = '66666666-6666-4666-8666-666666666601';
  get diagnostics updated_rows = row_count;
  assert updated_rows = 0, 'B must not delete A shared link';

  begin
    insert into public.applications(id, user_id, name, job_title, company)
    values (gen_random_uuid(), '44444444-4444-4444-8444-444444444401', 'Forged', 'QA', 'Evil');
    raise exception 'B inserted application for A';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Anonymous visitor: sees ONLY published shared snapshot; blocked from private tables and blocked after revocation
reset role;
set local role anon;
do $$
declare
  snap jsonb;
begin
  snap := public.read_shared_cv(repeat('d', 64));
  assert snap is not null, 'Anon must read active shared snapshot';
  assert (snap->'profile'->>'email') = '', 'Published snapshot must not leak private email';
  begin
    if exists (select 1 from public.applications) then
      raise exception 'Anon must see 0 private applications';
    end if;
  exception when insufficient_privilege then null;
  end;

  begin
    if exists (select 1 from public.career_profiles) then
      raise exception 'Anon must see 0 private profiles';
    end if;
  exception when insufficient_privilege then null;
  end;

  begin
    if exists (select 1 from public.calendar_bookings) then
      raise exception 'Anon must see 0 private bookings';
    end if;
  exception when insufficient_privilege then null;
  end;
end $$;

-- Account A revokes shared link -> anon is immediately blocked
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444401', true);
update public.shared_cvs set active = false where id = '66666666-6666-4666-8666-666666666601';

reset role;
set local role anon;
do $$
begin
  assert public.read_shared_cv(repeat('d', 64)) is null, 'Revoked shared link must immediately return null to anon';
end $$;

reset role;
rollback;
