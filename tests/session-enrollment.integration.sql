\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values
 ('11111111-1111-4111-8111-111111111111','sessioncandidate@example.invalid',now(),'{}'),
 ('22222222-2222-4222-8222-222222222222','sessionrecruiter@example.invalid',now(),'{}'),
 ('33333333-3333-4333-8333-333333333333','unverified@example.invalid',null,'{}');
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select set_config('request.path','/rpc/enroll_my_account_kind',true);
select public.enforce_account_access();
do $$ begin
 assert public.my_account_kind() is null;
 assert public.enroll_my_account_kind('recruiter')='recruiter';
 assert public.enroll_my_account_kind('candidate')='recruiter';
 begin perform public.enroll_account_kind('11111111-1111-4111-8111-111111111111','recruiter');raise exception 'Foreign enrollment allowed';exception when insufficient_privilege then null;end;
 begin update public.account_kinds set kind='candidate';raise exception 'Direct update allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.path','/rpc/save_career_records',true);
 begin perform public.enforce_account_access();raise exception 'Candidate route allowed';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$ begin
 assert public.my_account_kind() is null;
 assert public.enroll_my_account_kind('candidate')='candidate';
 assert public.enroll_my_account_kind('recruiter')='candidate';
end $$;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
do $$ begin
 begin perform public.enroll_my_account_kind('recruiter');raise exception 'Unverified enrollment allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
update auth.users set banned_until=now()+interval '1 day' where id='22222222-2222-4222-8222-222222222222';
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$ begin
 begin perform public.enroll_my_account_kind('recruiter');raise exception 'Banned enrollment allowed';exception when insufficient_privilege then null;end;
end $$;
set local role anon;
do $$ begin
 begin perform public.enroll_my_account_kind('recruiter');raise exception 'Anonymous enrollment allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
