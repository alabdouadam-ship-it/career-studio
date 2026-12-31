\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values('22222222-2222-4222-8222-222222222222','ip-test@example.invalid',now(),'{}');
select public.enroll_account_kind('22222222-2222-4222-8222-222222222222','candidate');
do $$
declare who uuid:='22222222-2222-4222-8222-222222222222';pid uuid:=gen_random_uuid();receipt uuid:=gen_random_uuid();
begin
 perform public.directory_write(who,'publish',jsonb_build_object('id',pid,'revision',0,'jobId',null,'body','{"title":"Engineer","displayName":"Alias","location":"","summary":"","sections":[],"contactEmail":"","website":"","attachment":null}'::jsonb,'consent',true,'externalConsent',true));
 perform public.record_showcase_temporary_ip(pid,receipt,'203.0.113.1');
 assert not exists(select 1 from public.showcase_temporary_ips where profile_id=pid),'unsigned visit recorded';
 perform public.record_showcase_audience(pid,receipt,now()+interval '10 minutes','view');
 perform public.record_showcase_temporary_ip(pid,receipt,'203.0.113.1');
 perform public.record_showcase_temporary_ip(pid,receipt,'203.0.113.2');
 assert (select count(*) from public.showcase_temporary_ips where profile_id=pid)=1;
 assert (select ip from public.showcase_temporary_ips where profile_id=pid)='203.0.113.1'::inet;
 assert (select expires_at from public.showcase_temporary_ips where profile_id=pid) is null;
 assert not exists(select 1 from cron.job where jobname='showcase-temporary-ip-retention');
 update public.showcase_temporary_ips set collected_at=now()-interval '40 days' where profile_id=pid;
 perform public.record_showcase_temporary_ip(pid,receipt,'203.0.113.2');
 assert (select collected_at from public.showcase_temporary_ips where profile_id=pid)<now()-interval '30 days';
 assert not has_table_privilege('anon','public.showcase_temporary_ips','SELECT');
 assert not has_table_privilege('authenticated','public.showcase_temporary_ips','SELECT');
 assert not has_function_privilege('anon','public.record_showcase_temporary_ip(uuid,uuid,inet)','EXECUTE');
 assert not has_function_privilege('authenticated','public.record_showcase_temporary_ip(uuid,uuid,inet)','EXECUTE');
 delete from public.member_directory where id=pid;
 assert not exists(select 1 from public.showcase_temporary_ips where profile_id=pid);
end $$;
rollback;
