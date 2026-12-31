\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values
 ('22222222-2222-4222-8222-222222222222','tools@example.invalid',now(),'{}'),
 ('33333333-3333-4333-8333-333333333333','other-tools@example.invalid',now(),'{}');
select public.enroll_account_kind('22222222-2222-4222-8222-222222222222','recruiter');
select public.enroll_account_kind('33333333-3333-4333-8333-333333333333','candidate');
insert into public.recruiter_profiles(user_id,data) values('22222222-2222-4222-8222-222222222222','{"company":"Test"}');
select public.recruiter_write('22222222-2222-4222-8222-222222222222','job','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',0,'{"title":"Test","company":"Company","description":"Description","criteria":"Skills"}');
insert into public.recruiter_job_shares(user_id,job_id,token,snapshot) values('22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',repeat('a',64),'{"title":"Published"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select set_config('request.path','/rpc/calendar_owner',true);
select public.enforce_account_access();
select public.calendar_owner('read','{}');
do $$ begin
 assert (select count(*)=1 from public.recruiter_profiles);
 assert public.export_my_personal_data()->'recruiter_profile'->>'company'='Test';
 begin perform set_config('request.path','/rpc/save_career_records',true);perform public.enforce_account_access();raise exception 'Candidate RPC accessible';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
do $$ begin assert (select count(*)=0 from public.recruiter_profiles);end $$;
reset role;
do $$
declare u uuid:='22222222-2222-4222-8222-222222222222'; j uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 a timestamptz:=date_trunc('day',now())+interval '7 days 14 hours'; slot uuid; tok text; b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); response jsonb;
begin
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.calendar_owner('save_entry',jsonb_build_object('category','availability','title','Private','starts_at',a,'ends_at',a+interval '2 hours','mode','range','duration',30,'notes','PRIVATE_NOTE'));
 select id into slot from public.calendar_entries where user_id=u;
 perform public.calendar_owner('save_invitation','{"label":"Candidate","company":"Organizer","host_name":"Recruiter","active":true,"expires_at":null,"total_limit":1,"active_limit":1,"approval":false,"cutoff_hours":4,"slot_ids":null}');
 select token into tok from public.calendar_invitations where user_id=u;
 assert public.calendar_guest(tok,'read')->'invitation'->>'owner_kind'='recruiter';
 response:=public.calendar_guest(tok,'book',jsonb_build_object('id',b,'slot_id',slot,'starts_at',a,'ends_at',a+interval '30 minutes','person','Candidate','company','UNTRUSTED','email','','job_title','','offer_url','','details',''));
 assert response->>'ok'='true',response::text;
 assert (select company='Organizer' from public.calendar_bookings where id=b);
 perform public.recruiter_write(u,'candidate',c,0,jsonb_build_object('job_id',j,'name','Candidate','authorized',true,'status','new'));
 perform public.recruiter_link_booking(u,b,j,c,0);
 assert (select candidate_id=c from public.recruiter_calendar_links where booking_id=b);
 begin perform public.recruiter_link_booking(u,b,j,c,0);raise exception 'Stale write accepted';exception when serialization_failure then null;end;
 begin perform public.recruiter_link_booking('33333333-3333-4333-8333-333333333333',b,j,c,1);raise exception 'Other owner accepted';exception when insufficient_privilege then null;end;
 assert public.calendar_guest(tok,'read')::text not like '%PRIVATE_NOTE%';
 assert public.calendar_guest(tok,'read')::text not like '%'||c::text||'%';
 assert not has_function_privilege('authenticated','public.recruiter_link_booking(uuid,uuid,uuid,uuid,integer)','EXECUTE');
 assert jsonb_array_length(public.export_my_personal_data()->'recruiter_calendar_links')=1;
 perform public.recruiter_link_booking(u,b,null,null,1);
 assert not exists(select 1 from public.recruiter_calendar_links where booking_id=b);
end $$;

do $$ begin
 assert (select count(*)=1 from public.recruiter_job_versions);
 assert public.read_shared_job(repeat('a',64))->>'title'='Published';
 update public.recruiter_job_shares set active=false;
 assert public.read_shared_job(repeat('a',64)) is null;
 update public.recruiter_job_shares set active=true,expires_at=now()-interval '1 day';
 assert public.read_shared_job(repeat('a',64)) is null;
 update public.recruiter_job_shares set expires_at=null;
 insert into public.account_access(user_id,mode,links_blocked) values('22222222-2222-4222-8222-222222222222','active',true);
 assert public.read_shared_job(repeat('a',64)) is null;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
do $$ begin
 assert (select count(*)=0 from public.calendar_bookings);
 assert (select count(*)=0 from public.calendar_invitations);
 assert (select count(*)=0 from public.calendar_entries);
end $$;
reset role;
rollback;
