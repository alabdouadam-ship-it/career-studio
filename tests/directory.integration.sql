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
declare r uuid:='11111111-1111-4111-8111-111111111111';c uuid:='22222222-2222-4222-8222-222222222222';other uuid:='33333333-3333-4333-8333-333333333333';j uuid:=gen_random_uuid();profile uuid:=gen_random_uuid();listing uuid:=gen_random_uuid();body jsonb:='{"title":"Python developer","displayName":"Alias","location":"Paris","summary":"Public intro","sections":[],"contactEmail":"","website":"","attachment":null}';p jsonb;
begin
 assert (public.directory_read(r)->>'total')::int=0;
 p:=jsonb_build_object('id',profile,'revision',0,'jobId',null,'body',body,'externalConsent',true,'consent',false);
 begin perform public.directory_write(c,'publish',p);raise exception 'missing consent allowed';exception when raise_exception then assert sqlerrm='CONSENT_REQUIRED';end;
 begin perform public.directory_write(c,'publish',(p-'externalConsent')||'{"consent":true}');raise exception 'external consent missing';exception when raise_exception then assert sqlerrm='CONSENT_REQUIRED';end;
 perform public.directory_write(c,'publish',p||'{"consent":true}');
 assert (public.directory_read(r)->>'total')::int=1;
 assert public.read_public_publication((select share_token from public.member_directory where id=profile)) is not null;
 assert public.directory_read(r)->'items'->0->'share_token'='null'::jsonb;
 assert not has_function_privilege('anon','public.read_public_publication(text)','EXECUTE');
 update public.member_directory set external_enabled=false where id=profile;
 assert public.read_public_publication((select share_token from public.member_directory where id=profile)) is null,'legacy member consent must not expose externally';
 update public.member_directory set external_enabled=true where id=profile;

 assert (public.directory_read(other)->>'total')::int=0;
 assert (public.directory_read(c,true)->>'total')::int=1;
 assert (public.directory_read(r,false,'PYTHON','paris')->>'total')::int=1;
 assert (public.directory_read(r,false,'missing')->>'total')::int=0;
 assert (public.directory_read(r,false,'','Lyon')->>'total')::int=0;
 assert public.directory_read(r)::text not like '%user_id%';
 begin perform public.directory_write(other,'withdraw',jsonb_build_object('id',profile,'revision',1));raise exception 'foreign write';exception when insufficient_privilege then null;end;
 begin perform public.directory_write(c,'publish',p||'{"consent":true}');raise exception 'stale write';exception when raise_exception then assert sqlerrm='STALE';end;
 perform public.directory_write(c,'withdraw',jsonb_build_object('id',profile,'revision',1));
 assert public.read_public_publication((select share_token from public.member_directory where id=profile)) is null;
 assert (public.directory_read(r)->>'total')::int=0;
 assert (public.directory_read(c,true)->>'total')::int=1;
 perform public.directory_write(c,'publish',p||'{"consent":true,"revision":2}');
 insert into public.recruitment_blocks(actor_id,other_id) values(c,r);
 assert (public.directory_read(r)->>'total')::int=0;
 delete from public.recruitment_blocks where actor_id=c;
 perform public.recruiter_write(r,'job',j,0,'{"title":"Job","company":"Company","description":"Build software","criteria":"Python","status":"open"}');
 perform public.directory_write(r,'publish',jsonb_build_object('id',listing,'revision',0,'jobId',j,'body',body,'externalConsent',true,'consent',true));
 assert (public.directory_read(c)->>'total')::int=1;
 update public.recruiter_jobs set data=data||'{"status":"closed"}' where id=j;
 assert public.read_public_publication((select share_token from public.member_directory where id=listing)) is null;
 assert (public.directory_read(c)->>'total')::int=0;
 update public.recruiter_jobs set data=data||'{"status":"open"}' where id=j;
 assert (public.directory_read(c)->>'total')::int=0,'reopen must not republish';
 begin perform public.directory_write(other,'publish',jsonb_build_object('id',gen_random_uuid(),'revision',0,'jobId',j,'body',body,'externalConsent',true,'consent',true));raise exception 'candidate job';exception when insufficient_privilege then null;end;
 begin perform public.directory_write(c,'publish',p||jsonb_build_object('externalConsent',true,'consent',true,'revision',3,'body',body||jsonb_build_object('attachment',jsonb_build_object('kind','cv','token',repeat('a',64)))));raise exception 'foreign attachment';exception when raise_exception then assert sqlerrm='INVALID_ATTACHMENT';end;
 insert into public.shared_cvs(user_id,token,label,snapshot) values(c,repeat('b',64),'Visible CV','{"documentMode":"cv","profile":{"name":"Alias"}}');
 perform public.directory_write(c,'publish',p||jsonb_build_object('externalConsent',true,'consent',true,'revision',3,'body',body||jsonb_build_object('attachment',jsonb_build_object('kind','cv','token',repeat('b',64)))));
 assert public.directory_read(r)->'items'->0->'body'->'attachment'->>'token'=repeat('b',64);
 update public.shared_cvs set active=false where user_id=c;
 assert public.directory_read(r)->'items'->0->'body'->'attachment'='null'::jsonb,'revoked attachment must be hidden';
 perform set_config('request.jwt.claim.sub',c::text,true);
 assert public.export_my_personal_data()->'directory_publications'->0->'body'->>'displayName'='Alias';
 assert not has_table_privilege('anon','public.member_directory','SELECT');
 assert not has_table_privilege('authenticated','public.member_directory','SELECT');
 assert not has_function_privilege('authenticated','public.directory_read(uuid,boolean,text,text,integer,uuid)','EXECUTE');
 assert not has_function_privilege('anon','public.directory_write(uuid,text,jsonb)','EXECUTE');
 perform public.clear_career_data();
 assert (public.directory_read(r)->>'total')::int=0,'clear must remove profile';
 delete from public.recruiter_jobs where id=j;
 assert not exists(select 1 from public.member_directory where id=listing),'job deletion cascades';
end $$;
rollback;
