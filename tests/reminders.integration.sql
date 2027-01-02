-- Disposable local database, all migrations applied. Rolls back all test data.
begin;
insert into auth.users(id, email, email_confirmed_at)
values
  ('11111111-1111-4111-8111-111111111111', 'rem-a@example.invalid', now()),
  ('22222222-2222-4222-8222-222222222222', 'rem-b@example.invalid', now());
insert into public.private_signup_invitations(email)
values ('rem-a@example.invalid'), ('rem-b@example.invalid')
on conflict do nothing;
select public.enroll_account_kind('11111111-1111-4111-8111-111111111111', 'candidate');
select public.enroll_account_kind('22222222-2222-4222-8222-222222222222', 'candidate');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
insert into public.applications(id) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
do $$
declare payload jsonb := '{"applicationId":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","revision":0,"notes":"","event":null,"edit":false,"reminder":{"action":"Call recruiter","date":"2026-10-01","done":false}}'; r jsonb;
begin
  r := public.save_application_tracking(payload);
  if r->'reminder'->>'action' <> 'Call recruiter' then raise exception 'Reminder not saved'; end if;
  begin
    perform public.save_application_tracking(payload);
    raise exception 'Stale write succeeded';
  exception when serialization_failure then null;
  end;
  payload := jsonb_set(payload,'{revision}','1');
  -- Old clients that omit reminder must not erase it.
  r := public.save_application_tracking(payload - 'reminder');
  if r->'reminder'->>'action' <> 'Call recruiter' then raise exception 'Legacy save lost reminder'; end if;
  payload := jsonb_set(payload,'{revision}','2');
  begin
    perform public.save_application_tracking(jsonb_set(payload,'{reminder,date}','"2026-02-30"'));
    raise exception 'Impossible date saved';
  exception when datetime_field_overflow or check_violation then null;
  end;
  if (select revision from public.application_tracking where application_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 2 then raise exception 'Failed reminder save changed revision'; end if;
  begin
    perform public.save_application_tracking(jsonb_set(payload,'{reminder}','{}'));
    raise exception 'Incomplete reminder saved';
  exception when check_violation then null;
  end;
  r := public.save_application_tracking(jsonb_set(payload,'{reminder,done}','true'));
  if r->'reminder'->>'done' <> 'true' then raise exception 'Completion failed'; end if;
  perform set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
  if exists(select 1 from public.application_tracking) then raise exception 'Cross-user read'; end if;
  begin
    perform public.save_application_tracking(payload);
    raise exception 'Cross-user write';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
  payload := jsonb_set(payload,'{revision}','3');
  r := public.save_application_tracking(jsonb_set(payload,'{reminder}','null'));
  if r->'reminder' <> 'null'::jsonb then raise exception 'Removal failed'; end if;
  delete from public.applications where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if exists(select 1 from public.application_tracking) then raise exception 'Orphaned reminder'; end if;
end; $$;
rollback;
\echo 'Reminder integration tests passed.'
