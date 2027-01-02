\set ON_ERROR_STOP on
begin;

insert into auth.users(id, email, email_confirmed_at, raw_app_meta_data)
values
  ('33333333-3333-4333-8333-333333333331', 'pv-owner-a@example.invalid', now(), '{}'),
  ('33333333-3333-4333-8333-333333333332', 'pv-owner-b@example.invalid', now(), '{}');

insert into public.private_signup_invitations(email)
values ('pv-owner-a@example.invalid'), ('pv-owner-b@example.invalid')
on conflict do nothing;

select public.enroll_account_kind('33333333-3333-4333-8333-333333333331', 'candidate');
select public.enroll_account_kind('33333333-3333-4333-8333-333333333332', 'candidate');

do $$
declare
  owner_a uuid := '33333333-3333-4333-8333-333333333331';
  owner_b uuid := '33333333-3333-4333-8333-333333333332';
  share_legacy uuid := gen_random_uuid();
  share_expired uuid := gen_random_uuid();
  share_locked uuid := gen_random_uuid();
  tok_legacy text := repeat('a', 64);
  tok_expired text := repeat('b', 64);
  tok_locked text := repeat('c', 64);
  snap jsonb := '{"version":1,"documentMode":"cv","letter":"","locale":"fr","theme":"cobalt","structure":"single","linkedinQr":false,"profile":{"name":"Alice","title":"QA","summary":"","email":"","phone":"","location":"","website":"","linkedin":""},"experiences":[],"education":[],"skills":[],"credentials":[],"hobbies":[]}'::jsonb;
  pub_res jsonb;
  receipt_1 uuid := gen_random_uuid();
  pid uuid := gen_random_uuid();
  showcase_tok text;
begin
  -- 1. Legacy link without expiry or passcode remains readable
  insert into public.shared_cvs(id, user_id, token, label, snapshot, active)
  values (share_legacy, owner_a, tok_legacy, 'Legacy CV', snap, true);
  assert public.read_shared_cv(tok_legacy) is not null, 'legacy read_shared_cv failed';
  pub_res := public.read_shared_cv_published(tok_legacy);
  assert (pub_res->>'locked')::boolean = false and pub_res ? 'snapshot', 'legacy read_shared_cv_published failed';

  -- 2. Expired link is blocked in read_shared_cv, read_shared_cv_published, and read_shared_cv_unlocked
  insert into public.shared_cvs(id, user_id, token, label, snapshot, active, expires_at)
  values (share_expired, owner_a, tok_expired, 'Expired CV', snap, true, now() - interval '1 minute');
  assert public.read_shared_cv(tok_expired) is null, 'expired link leaked via read_shared_cv';
  assert public.read_shared_cv_published(tok_expired) is null, 'expired link leaked via read_shared_cv_published';
  assert public.read_shared_cv_unlocked(tok_expired) is null, 'expired link leaked via read_shared_cv_unlocked';

  -- 3. Passcode-protected link NEVER exposes snapshot in read_shared_cv or read_shared_cv_published
  insert into public.shared_cvs(id, user_id, token, label, snapshot, active, passcode_hash, passcode_version)
  values (share_locked, owner_a, tok_locked, 'Locked CV', snap, true, 'scrypt$salt$hash', 1);
  assert public.read_shared_cv(tok_locked) is null, 'passcode link bypassed via read_shared_cv';
  pub_res := public.read_shared_cv_published(tok_locked);
  assert (pub_res->>'locked')::boolean = true and not (pub_res ? 'snapshot'), 'passcode link leaked snapshot';
  assert public.read_shared_cv_unlocked(tok_locked) ? 'snapshot', 'service_role unlock reader failed';

  -- Disabling overrides passcode immediately
  update public.shared_cvs set active = false where id = share_locked;
  assert public.read_shared_cv_published(tok_locked) is null, 'disabled locked link still readable';
  assert public.read_shared_cv_unlocked(tok_locked) is null, 'disabled locked link still unlocked';

  -- 4. Isolated shared document analytics: replay dedup, expired/disabled ignored, zero anon/authenticated privileges
  assert not has_table_privilege('anon', 'public.shared_cv_audience_daily', 'SELECT');
  assert not has_table_privilege('authenticated', 'public.shared_cv_audience_daily', 'SELECT');
  assert not has_function_privilege('anon', 'public.record_shared_cv_audience(uuid,uuid,timestamptz,text)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.record_shared_cv_audience(uuid,uuid,timestamptz,text)', 'EXECUTE');

  perform public.record_shared_cv_audience(share_legacy, receipt_1, now() + interval '10 minutes', 'view');
  perform public.record_shared_cv_audience(share_legacy, receipt_1, now() + interval '10 minutes', 'view');
  assert (select sum(count) from public.shared_cv_audience_daily where share_id = share_legacy) = 1, 'replay counted twice';

  perform public.record_shared_cv_audience(share_expired, gen_random_uuid(), now() + interval '10 minutes', 'view');
  assert not exists(select 1 from public.shared_cv_audience_daily where share_id = share_expired), 'expired link counted';

  delete from public.shared_cvs where id = share_legacy;
  assert not exists(select 1 from public.shared_cv_audience_daily where share_id = share_legacy), 'analytics not cascaded on delete';

  -- 5. Showcase appearance & neutralSocialPreview in directory_write + /v/[alias] lifecycle
  perform public.directory_write(
    owner_a,
    'publish',
    jsonb_build_object(
      'id', pid,
      'revision', 0,
      'jobId', null,
      'body', jsonb_build_object(
        'title', 'QA Lead',
        'displayName', 'Alice',
        'location', 'Paris',
        'summary', 'Hello',
        'sections', '[]'::jsonb,
        'contactEmail', '',
        'website', '',
        'attachment', null,
        'appearance', jsonb_build_object('template', 'modern', 'accent', 'cobalt'),
        'neutralSocialPreview', true
      ),
      'consent', true,
      'externalConsent', true
    )
  );
  select share_token into showcase_tok from public.member_directory where id = pid;
  assert public.read_public_publication_server(showcase_tok) ? 'id', 'server publication reader missing id';

  insert into public.showcase_aliases(alias, profile_id, user_id, active)
  values ('alice-qa-2027', pid, owner_a, true);
  assert public.read_public_publication_by_alias('alice-qa-2027')->>'share_token' = showcase_tok, 'alias lookup failed';

  -- Disabling showcase blocks /v/[alias] immediately
  update public.member_directory set active = false where id = pid;
  assert public.read_public_publication_by_alias('alice-qa-2027') is null, 'disabled showcase still accessible via alias';

  -- Re-enabling showcase restores alias; deleting user retires alias permanently with zero PII
  update public.member_directory set active = true where id = pid;
  delete from auth.users where id = owner_a;
  assert exists(
    select 1 from public.showcase_aliases
    where alias = 'alice-qa-2027' and active = false and user_id is null and profile_id is null and retired_at is not null
  ), 'retired alias not preserved cleanly on user delete';

  -- Another user cannot claim the retired alias (PK violation)
  begin
    insert into public.showcase_aliases(alias, profile_id, user_id, active)
    values ('alice-qa-2027', null, owner_b, true);
    raise exception 'retired alias was reassigned!';
  exception when unique_violation then
    null;
  end;
end $$;

rollback;
