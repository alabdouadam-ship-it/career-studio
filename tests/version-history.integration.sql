-- Disposable local database only. Apply all migrations first. Everything rolls back.
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('11111111-1111-4111-8111-111111111111','vh-one@example.test',now()),
 ('22222222-2222-4222-8222-222222222222','vh-two@example.test',now());
insert into public.private_signup_invitations(email) values
 ('vh-one@example.test'),('vh-two@example.test')
 on conflict do nothing;
select public.enroll_account_kind('11111111-1111-4111-8111-111111111111','candidate');
select public.enroll_account_kind('22222222-2222-4222-8222-222222222222','candidate');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
insert into public.career_profiles(user_id,name) values(auth.uid(),'Original name');
insert into public.experiences(id,role,description) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Developer','Original description');
insert into public.applications(id,job_title,letter_text) values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Engineer','Original letter');

do $$
declare vid uuid; before_count integer; p jsonb; n integer;
begin
  select count(*) into before_count from public.document_versions;
  if before_count <> 3 then raise exception 'Initial snapshots missing'; end if;
  update public.experiences set company='Company change' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if (select count(*) from public.document_versions) <> before_count then raise exception 'Unrelated fields generated history'; end if;
  begin
    update public.experiences set description=repeat('x',10001) where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    raise exception 'Invalid write unexpectedly succeeded';
  exception when check_violation then null;
  end;
  if (select count(*) from public.document_versions) <> before_count then raise exception 'Rejected writes leaked snapshots'; end if;
  select id into vid from public.document_versions where entity='experiences';
  update public.experiences set description='Second description' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  p := public.preview_document_version(vid);
  update public.experiences set description='Third description' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  begin
    perform public.restore_document_version(vid,p->>'revision');
    raise exception 'Stale restoration succeeded';
  exception when serialization_failure then null;
  end;
  p := public.preview_document_version(vid);
  perform public.restore_document_version(vid,p->>'revision');
  if (select description from public.experiences where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 'Original description' then raise exception 'Restoration failed'; end if;
  if (select company from public.experiences where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 'Company change' then raise exception 'Unrelated data overwritten'; end if;
  if (select edited_at from public.experiences where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') is null then raise exception 'Restoration not protected from reimport'; end if;
  if not exists(select 1 from public.document_versions where snapshot->>'description'='Third description') then raise exception 'Undo restoration lost'; end if;

  -- Cross-owner reads and restore attempts fail even with a known valid version ID.
  perform set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
  if exists(select 1 from public.document_versions) then raise exception 'RLS data leak'; end if;
  begin
    perform public.restore_document_version(vid,p->>'revision');
    raise exception 'Cross-user restore succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.preview_document_version(vid);
    raise exception 'Cross-user preview succeeded';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
  begin
    update public.document_versions set snapshot='{}' where id=vid;
    raise exception 'Immutable snapshot edited';
  exception when insufficient_privilege then null;
  end;

  -- Restore application documents without changing the offer or tracking.
  select id into vid from public.document_versions where entity='applications';
  insert into public.application_tracking(application_id,user_id,status) values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',auth.uid(),'interview');
  update public.applications set job_title='New job',letter_text='New letter',cv_theme='forest' where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  p := public.preview_document_version(vid);
  perform public.restore_document_version(vid,p->>'revision');
  if (select letter_text from public.applications where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 'Original letter' then raise exception 'Letter restore failed'; end if;
  if (select job_title from public.applications where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 'New job' then raise exception 'Job overwritten'; end if;
  if (select status from public.application_tracking where application_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 'interview' then raise exception 'Tracking overwritten'; end if;
  if (select cv_theme from public.applications where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 'cobalt' then raise exception 'Layout not restored'; end if;

  select id into vid from public.document_versions where entity='career_profiles';
  update public.career_profiles set name='Edited name' where user_id=auth.uid();
  p := public.preview_document_version(vid);
  perform public.restore_document_version(vid,p->>'revision');
  if (select name from public.career_profiles where user_id=auth.uid()) <> 'Original name' then raise exception 'Profile restore failed'; end if;

  for n in 1..60 loop
    update public.experiences set description='Version ' || n where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  end loop;
  if (select count(*) from public.document_versions where entity='experiences') <> 50 then raise exception 'Retention bound failed'; end if;
  delete from public.experiences where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if exists(select 1 from public.document_versions where entity='experiences') then raise exception 'Deleted record history retained'; end if;
  perform public.clear_career_data();
  if exists(select 1 from public.document_versions) then raise exception 'Clear-all retained private versions'; end if;
end;
$$;
set local role anon;
do $$ begin
  begin
    perform count(*) from public.document_versions;
    raise exception 'Anonymous read succeeded';
  exception when insufficient_privilege then null;
  end;
end; $$;
rollback;
\echo 'Version history integration tests passed.'
