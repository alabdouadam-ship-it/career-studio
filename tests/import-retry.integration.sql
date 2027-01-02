-- Disposable local database only. Repeated import must not overwrite later edits.
begin;
insert into auth.users(id, email, email_confirmed_at)
values
  ('11111111-1111-4111-8111-111111111111', 'import-a@example.invalid', now()),
  ('22222222-2222-4222-8222-222222222222', 'import-b@example.invalid', now());
insert into public.private_signup_invitations(email)
values ('import-a@example.invalid'), ('import-b@example.invalid')
on conflict do nothing;
select public.enroll_account_kind('11111111-1111-4111-8111-111111111111', 'candidate');
select public.enroll_account_kind('22222222-2222-4222-8222-222222222222', 'candidate');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$ declare p jsonb := '{"cv_import":{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","file_name":"cv.txt","method":"rules","extracted_text":"Profile"},"profile":{"name":"Imported name"}}'; n integer;
begin
 perform public.save_career_records(p);
 update public.career_profiles set name='Later manual edit' where user_id=auth.uid();
 select count(*) into n from public.document_versions;
 perform public.save_career_records(p);
 if (select name from public.career_profiles where user_id=auth.uid()) <> 'Later manual edit' then raise exception 'Retry overwrote later edit'; end if;
 if (select count(*) from public.cv_imports) <> 1 then raise exception 'Duplicate import'; end if;
 if (select count(*) from public.document_versions) <> n then raise exception 'Retry wrote a version'; end if;
 begin
  perform public.save_career_records(jsonb_set(p,'{profile,name}','"Different payload"'));
  raise exception 'Changed payload accepted';
 exception when invalid_parameter_value then null; end;
 perform set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
 begin
  perform public.save_career_records(p);
  raise exception 'Other owner accepted';
 exception when unique_violation then null; end;
end $$;
rollback;
