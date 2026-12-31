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
declare r uuid:='11111111-1111-4111-8111-111111111111'; c uuid:='22222222-2222-4222-8222-222222222222'; outsider uuid:='33333333-3333-4333-8333-333333333333';j uuid:=gen_random_uuid();e uuid; rev integer;dossier uuid;eventid uuid;i uuid;b uuid:=gen_random_uuid();slot uuid;tok text;body jsonb;response jsonb;cv jsonb:='{"documentMode":"both","profile":{"name":"Applicant","email":"applicant@example.invalid"},"letter":"LETTER"}';job jsonb:='{"title":"Developer","company":"Example","description":"Build software","criteria":"Python"}';a timestamptz:=date_trunc('day',now())+interval '7 days 14 hours';
begin
 perform public.recruiter_write(r,'job',j,0,job||'{"status":"open"}');
 insert into public.recruiter_job_shares(user_id,job_id,token,snapshot) values(r,j,repeat('a',64),job);
 insert into public.shared_cvs(user_id,token,label,snapshot) values(c,repeat('b',64),'CV',cv);
 body:=jsonb_build_object('job_token',repeat('a',64),'cv_token',repeat('b',64),'job_snapshot',job,'cv_snapshot',cv,'cv_text',repeat('Published CV ',5),'consent',true,'include_letter',true);
 begin perform public.recruitment_interact(outsider,'apply',body);raise exception 'wrong applicant accepted';exception when insufficient_privilege then null;end;
 begin perform public.recruitment_interact(c,'apply',body-'consent');raise exception 'missing consent accepted';exception when raise_exception then assert sqlerrm='CONSENT_REQUIRED',sqlerrm;end;
 begin perform public.recruitment_interact(c,'apply',body||'{"job_snapshot":{}}');raise exception 'changed publication accepted';exception when raise_exception then assert sqlerrm='PUBLICATION_CHANGED',sqlerrm;end;
 e:=public.recruitment_interact(r,'invite',body);
 assert (select state='invited' and dossier_id is null from public.recruitment_exchanges where id=e);
 assert not exists(select 1 from public.recruiter_candidates where job_id=j);
 assert public.recruitment_interact(c,'apply',body)=e;
 select dossier_id,revision into dossier,rev from public.recruitment_exchanges where id=e;
 assert dossier is not null;
 assert (select data->>'cv_text'=repeat('Published CV ',5) from public.recruiter_candidates where id=dossier);
 begin perform public.recruitment_interact(c,'apply',body);raise exception 'duplicate accepted';exception when raise_exception then assert sqlerrm='ALREADY_EXISTS',sqlerrm;end;
 begin perform public.recruitment_read(outsider,e);raise exception 'outsider read';exception when insufficient_privilege then null;end;
 -- Internal notes and AI never enter the shared record.
 update public.recruiter_candidates set data=data||'{"notes":"PRIVATE_NOTE","report":{"secret":"PRIVATE_SCORE"}}' where id=dossier;
 assert public.recruitment_read(c,e)::text not like '%PRIVATE_%';
 perform public.recruitment_interact(r,'request',jsonb_build_object('id',e,'revision',rev,'text','When can you start?'));
 select revision into rev from public.recruitment_exchanges where id=e;
 select id into eventid from public.recruitment_exchange_events where exchange_id=e and kind='request';
 begin perform public.recruitment_interact(r,'reply',jsonb_build_object('id',e,'revision',rev,'request',eventid,'text','No'));raise exception 'wrong role accepted';exception when raise_exception then assert sqlerrm='INVALID',sqlerrm;end;
 perform public.recruitment_interact(c,'reply',jsonb_build_object('id',e,'revision',rev,'request',eventid,'text','Next month'));
 select revision into rev from public.recruitment_exchanges where id=e;
 perform public.recruitment_interact(r,'status',jsonb_build_object('id',e,'revision',rev,'status','reviewing'));
 select revision into rev from public.recruitment_exchanges where id=e;
 perform public.recruitment_interact(c,'cv_update',body||jsonb_build_object('id',e,'revision',rev,'cv_text',repeat('Updated CV ',5)));
 select revision into rev from public.recruitment_exchanges where id=e;
 select id into eventid from public.recruitment_exchange_events where exchange_id=e and kind='cv_update';
 update public.recruiter_candidates set data=data||'{"cv_text":"PRIVATE_DRAFT"}' where id=dossier;
 perform public.recruitment_interact(r,'cv_accept',jsonb_build_object('id',e,'revision',rev,'version',eventid,'dossier_revision',1));
 assert (select data->>'cv_text'=repeat('Updated CV ',5) from public.recruiter_candidates where id=dossier);
 assert public.recruitment_read(c,e)::text not like '%PRIVATE_DRAFT%';
 assert public.recruitment_read(r,e)::text like '%PRIVATE_DRAFT%';
 select revision into rev from public.recruitment_exchanges where id=e;
 perform public.recruitment_interact(r,'calendar',jsonb_build_object('id',e,'revision',rev));
 select invitation_id,revision into i,rev from public.recruitment_exchanges where id=e;
 select token into tok from public.calendar_invitations where id=i;
 perform set_config('request.jwt.claim.sub',r::text,true);
 perform public.calendar_owner('save_entry',jsonb_build_object('category','availability','title','Interview','starts_at',a,'ends_at',a+interval '2 hours','mode','range','duration',30,'notes','PRIVATE_CALENDAR'));
 select id into slot from public.calendar_entries where user_id=r;
 response:=public.calendar_guest(tok,'book',jsonb_build_object('id',b,'slot_id',slot,'starts_at',a,'ends_at',a+interval '30 minutes','person','Applicant','company','Example','email','','job_title','','offer_url','','details',''));
 assert response->>'ok'='true',response::text;
 assert (select candidate_id=dossier and job_id=j from public.recruiter_calendar_links where booking_id=b);
 assert jsonb_array_length(public.recruitment_read(c,e)->'bookings')=1;
 assert public.calendar_guest(tok,'read')::text not like '%PRIVATE_%';
 perform public.recruitment_interact(c,'block',jsonb_build_object('id',e,'revision',rev));
 select revision into rev from public.recruitment_exchanges where id=e;
 assert (select not active from public.calendar_invitations where id=i);
 begin perform public.recruitment_interact(r,'request',jsonb_build_object('id',e,'revision',rev,'text','Blocked'));raise exception 'blocked request accepted';exception when raise_exception then assert sqlerrm='BLOCKED',sqlerrm;end;
 begin perform public.calendar_guest(tok,'move',jsonb_build_object('id',b));raise exception 'blocked calendar accepted';exception when raise_exception then assert sqlerrm='INVITATION_INACTIVE',sqlerrm;end;
 perform public.recruitment_interact(c,'withdraw',jsonb_build_object('id',e,'revision',rev));
 select revision into rev from public.recruitment_exchanges where id=e;
 perform public.recruitment_interact(c,'unblock',jsonb_build_object('id',e,'revision',rev));
 assert (select state='withdrawn' from public.recruitment_exchanges where id=e);
 perform set_config('request.jwt.claim.sub',c::text,true);
 assert jsonb_array_length(public.export_my_personal_data()->'recruitment_exchanges')=1;
 assert public.export_my_personal_data()::text not like '%PRIVATE_DRAFT%';
 update public.calendar_invitations set active=true where id=i;
 delete from public.recruitment_exchanges where id=e;
 assert (select not active from public.calendar_invitations where id=i);
 assert not has_table_privilege('authenticated','public.recruitment_exchanges','SELECT');
 assert not has_function_privilege('authenticated','public.recruitment_interact(uuid,text,jsonb)','EXECUTE');
 assert not has_function_privilege('anon','public.recruitment_read(uuid,uuid,integer)','EXECUTE');
end $$;
do $$
declare r uuid:='11111111-1111-4111-8111-111111111111';c uuid:='22222222-2222-4222-8222-222222222222';j uuid:=gen_random_uuid();e uuid;rev integer;v uuid;body jsonb;cv jsonb;job jsonb:='{"title":"Second job","company":"Example","description":"Work","criteria":"Experience"}';
begin
 select snapshot into cv from public.shared_cvs where token=repeat('b',64);
 perform public.recruiter_write(r,'job',j,0,job||'{"status":"open"}');
 insert into public.recruiter_job_shares(user_id,job_id,token,snapshot) values(r,j,repeat('c',64),job);
 body:=jsonb_build_object('job_token',repeat('c',64),'cv_token',repeat('b',64),'job_snapshot',job,'cv_snapshot',cv,'cv_text',repeat('Public CV ',6),'consent',true,'include_letter',false);
 update public.recruiter_job_shares set expires_at=now()-interval '1 hour' where token=repeat('c',64);
 begin perform public.recruitment_interact(c,'apply',body);raise exception 'expired accepted';exception when raise_exception then assert sqlerrm='LINK_UNAVAILABLE',sqlerrm;end;
 update public.recruiter_job_shares set expires_at=null where token=repeat('c',64);
 e:=public.recruitment_interact(c,'apply',body);
 assert (select payload->>'letter'='' from public.recruitment_exchange_events where exchange_id=e and kind='applied');
 for k in 1..3 loop
  select revision into rev from public.recruitment_exchanges where id=e;
  perform public.recruitment_interact(r,'request',jsonb_build_object('id',e,'revision',rev,'text','Question'));
 end loop;
 select revision into rev from public.recruitment_exchanges where id=e;
 begin perform public.recruitment_interact(r,'request',jsonb_build_object('id',e,'revision',rev,'text','Fourth'));raise exception 'request cap bypassed';exception when raise_exception then assert sqlerrm='TOO_MANY_REQUESTS',sqlerrm;end;
 perform public.recruitment_interact(c,'cv_update',body||jsonb_build_object('id',e,'revision',rev));
 select revision into rev from public.recruitment_exchanges where id=e;
 select id into v from public.recruitment_exchange_events where exchange_id=e and kind='cv_update';
 begin perform public.recruitment_interact(c,'cv_update',body||jsonb_build_object('id',e,'revision',rev));raise exception 'pending update bypassed';exception when raise_exception then assert sqlerrm='UPDATE_PENDING',sqlerrm;end;
 perform public.recruitment_interact(r,'cv_decline',jsonb_build_object('id',e,'revision',rev,'version',v));
 select revision into rev from public.recruitment_exchanges where id=e;
 perform public.recruitment_interact(c,'cv_update',body||jsonb_build_object('id',e,'revision',rev));
 -- A separate invitation may be declined, without creating a candidate record.
 j:=gen_random_uuid();perform public.recruiter_write(r,'job',j,0,job||'{"status":"open"}');
 insert into public.recruiter_job_shares(user_id,job_id,token,snapshot) values(r,j,repeat('d',64),job);
 e:=public.recruitment_interact(r,'invite',body||jsonb_build_object('job_token',repeat('d',64)));
 perform public.recruitment_interact(c,'decline',jsonb_build_object('id',e,'revision',1));
 assert (select state='declined' and dossier_id is null from public.recruitment_exchanges where id=e);
end $$;
rollback;
