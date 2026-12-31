\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,raw_app_meta_data) values
 ('11111111-1111-4111-8111-111111111111','candidate@example.invalid','{}'),
 ('22222222-2222-4222-8222-222222222222','recruiter@example.invalid','{}'),
 ('33333333-3333-4333-8333-333333333333','another@example.invalid','{}');
set local role service_role;
select public.enroll_account_kind('11111111-1111-4111-8111-111111111111','candidate');
select public.enroll_account_kind('22222222-2222-4222-8222-222222222222','recruiter');
select public.enroll_account_kind('33333333-3333-4333-8333-333333333333','recruiter');
do $$ declare candidate_user uuid:='11111111-1111-4111-8111-111111111111'; recruiter uuid:='22222222-2222-4222-8222-222222222222'; other_user uuid:='33333333-3333-4333-8333-333333333333'; job uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; dossier uuid:='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; begin
 assert public.enroll_account_kind(candidate_user,'recruiter')='candidate';
 assert public.enroll_account_kind(recruiter,'candidate')='recruiter';
 begin perform public.recruiter_write(candidate_user,'job',job,0,'{"title":"No"}');raise exception 'Candidate created recruiter job';exception when insufficient_privilege then null;end;
 perform public.recruiter_write(recruiter,'job',job,0,'{"title":"Engineer","status":"open"}');
 begin perform public.recruiter_write(other_user,'job',job,0,'{"title":"Stolen","status":"open"}');raise exception 'Foreign overwrite';exception when insufficient_privilege then null;end;
 begin perform public.recruiter_write(recruiter,'job',job,0,'{"title":"Stale"}');raise exception 'Stale update';exception when serialization_failure then null;end;
 perform public.recruiter_write(recruiter,'candidate',dossier,0,jsonb_build_object('job_id',job,'status','new'));
 assert (select count(*)=1 from public.recruiter_events where candidate_id=dossier);
 perform public.recruiter_write(recruiter,'candidate',dossier,1,jsonb_build_object('job_id',job,'status','interview'));
 assert (select count(*)=2 from public.recruiter_events where candidate_id=dossier);
 begin perform public.recruiter_write(other_user,'candidate',gen_random_uuid(),0,jsonb_build_object('job_id',job,'status','new'));raise exception 'Foreign job used';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$ begin
 assert public.my_account_kind()='recruiter';
 assert (select count(*)=1 from public.recruiter_jobs);
 assert jsonb_array_length(public.export_my_personal_data()->'recruiter_candidates')=1;
 perform set_config('request.path','/rpc/save_career_records',true);
 begin perform public.enforce_account_access();raise exception 'Recruiter called candidate RPC';exception when insufficient_privilege then null;end;
 perform set_config('request.path','/recruiter_jobs',true);perform public.enforce_account_access();
 begin perform public.enroll_account_kind(auth.uid(),'candidate');raise exception 'Changed account type';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$ begin assert (select count(*)=0 from public.recruiter_jobs);assert (select count(*)=0 from public.recruiter_candidates);end $$;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
do $$ begin assert (select count(*)=0 from public.recruiter_jobs);end $$;
reset role;
-- Changing email cannot merge two account types.
do $$ begin
 begin update auth.users set email='RECRUITER@example.invalid' where id='11111111-1111-4111-8111-111111111111';raise exception 'Email collision permitted';exception when unique_violation then null;end;
end $$;
set local role service_role;
select public.recruiter_write('22222222-2222-4222-8222-222222222222','job','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1,null,true);
do $$ begin assert (select count(*)=0 from public.recruiter_candidates);assert (select count(*)=0 from public.recruiter_events);end $$;
reset role;
rollback;
