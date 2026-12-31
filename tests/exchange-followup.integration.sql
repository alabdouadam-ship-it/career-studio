\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values
('11111111-1111-4111-8111-111111111111','exchange-recruiter@example.invalid',now(),'{}'),
('22222222-2222-4222-8222-222222222222','exchange-applicant@example.invalid',now(),'{}'),
('33333333-3333-4333-8333-333333333333','exchange-other@example.invalid',now(),'{}');
select public.enroll_account_kind('11111111-1111-4111-8111-111111111111','recruiter');
select public.enroll_account_kind('22222222-2222-4222-8222-222222222222','candidate');
select public.enroll_account_kind('33333333-3333-4333-8333-333333333333','candidate');

do $$
declare r uuid:='11111111-1111-4111-8111-111111111111';c uuid:='22222222-2222-4222-8222-222222222222';outsider uuid:='33333333-3333-4333-8333-333333333333';j uuid:=gen_random_uuid();e uuid;v timestamptz;job jsonb:='{"title":"Developer","company":"Example","description":"Build software","criteria":"Python","status":"open"}';cv jsonb:='{"documentMode":"cv","profile":{"name":"Applicant"}}';
begin
 perform public.recruiter_write(r,'job',j,0,job);
 insert into public.recruiter_job_shares(user_id,job_id,token,snapshot) values(r,j,repeat('a',64),job);
 insert into public.shared_cvs(user_id,token,label,snapshot) values(c,repeat('b',64),'CV',cv);
 e:=public.recruitment_interact(c,'apply',jsonb_build_object('job_token',repeat('a',64),'cv_token',repeat('b',64),'job_snapshot',job,'cv_snapshot',cv,'cv_text',repeat('My published CV ',5),'consent',true));
 assert (public.recruitment_inbox(r,'','all',false,true)->>'total')::int=1;
 assert (public.recruitment_inbox(c,'','all',false,true)->>'total')::int=0;
 assert (public.recruitment_inbox(r,'EXAMPLE')->>'total')::int=1;
 assert (public.recruitment_inbox(r,'missing')->>'total')::int=0;
 assert (public.recruitment_inbox(r,'','withdrawn')->>'total')::int=0;
 select max(created_at) into v from public.recruitment_exchange_events where exchange_id=e;
 perform public.recruitment_personal_write(r,e,'seen',jsonb_build_object('through',v));
 assert (public.recruitment_inbox(r,'','all',false,true)->>'total')::int=0;
 perform public.recruitment_personal_write(r,e,'notes','{"revision":0,"notes":"SECRET_NOTES","report":"SECRET_REPORT","preferences":""}');
 assert public.recruitment_read(c,e)::text not like '%SECRET%';
 begin perform public.recruitment_personal_write(outsider,e,'archive','{"archived":true}');raise exception 'outsider write';exception when insufficient_privilege then null;end;
 begin perform public.recruitment_personal_write(r,e,'notes','{"revision":0,"notes":"lost","report":"","preferences":""}');raise exception 'lost update';exception when raise_exception then assert sqlerrm='STALE';end;
 perform public.recruitment_personal_write(r,e,'archive','{"archived":true}');
 assert (public.recruitment_inbox(r)->>'total')::int=0;
 assert (public.recruitment_inbox(r,'','all',true)->>'total')::int=1;
 assert (public.recruitment_inbox(c)->>'total')::int=1;
 perform public.recruitment_personal_write(r,e,'archive','{"archived":false}');
 begin perform public.recruitment_personal_write(r,e,'report','{"text":"Shared"}');raise exception 'missing consent';exception when raise_exception then assert sqlerrm='CONSENT_REQUIRED';end;
 perform public.recruitment_personal_write(r,e,'report','{"text":"Shared debrief","consent":true}');
 assert public.recruitment_read(c,e)::text like '%Shared debrief%';
 assert public.recruitment_read(c,e)::text not like '%SECRET%';
 assert (public.recruitment_inbox(c,'','all',false,true)->>'total')::int=1;
 perform public.recruitment_personal_write(c,e,'preferences','{"text":"Remote work preferred","consent":true}');
 assert public.recruitment_read(r,e)::text like '%Remote work preferred%';
 perform set_config('request.jwt.claim.sub',c::text,true);
 assert public.export_my_personal_data()::text not like '%SECRET%';
 perform set_config('request.jwt.claim.sub',r::text,true);
 assert public.export_my_personal_data()::text like '%SECRET_NOTES%';
 assert public.shared_job_accepting(repeat('a',64));
 update public.recruiter_jobs set data=data||'{"status":"closed"}' where id=j;
 assert not public.shared_job_accepting(repeat('a',64));
 assert public.read_shared_job(repeat('a',64)) is not null;
 assert not has_table_privilege('authenticated','public.recruitment_personal','SELECT');
 assert not has_function_privilege('authenticated','public.recruitment_personal_write(uuid,uuid,text,jsonb)','EXECUTE');
 delete from public.recruitment_exchanges where id=e;
 assert not exists(select 1 from public.recruitment_personal where exchange_id=e);
end $$;
rollback;
