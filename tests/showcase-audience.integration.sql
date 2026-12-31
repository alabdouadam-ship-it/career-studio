\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values('22222222-2222-4222-8222-222222222222','audience-test@example.invalid',now(),'{}');
select public.enroll_account_kind('22222222-2222-4222-8222-222222222222','candidate');
do $$
declare who uuid:='22222222-2222-4222-8222-222222222222';pid uuid:=gen_random_uuid();receipt uuid:=gen_random_uuid();token text;
begin
 perform public.directory_write(who,'publish',jsonb_build_object('id',pid,'revision',0,'jobId',null,'body','{"title":"Engineer","displayName":"Alias","location":"","summary":"","sections":[],"contactEmail":"","website":"","attachment":null}'::jsonb,'consent',true,'externalConsent',true));
 select share_token into token from public.member_directory where id=pid;
 perform public.record_showcase_audience(pid,receipt,now()+interval '10 minutes','view','FR','Centre','Tours');
 perform public.record_showcase_audience(pid,receipt,now()+interval '10 minutes','view','FR','Centre','Tours');
 assert (select sum(count) from public.showcase_audience_daily where profile_id=pid)=1,'replay counted twice';
 assert not has_table_privilege('anon','public.showcase_audience_daily','SELECT');
 assert not has_table_privilege('authenticated','public.showcase_audience_daily','SELECT');
 assert not has_function_privilege('anon','public.record_showcase_audience(uuid,uuid,timestamptz,text,text,text,text)','EXECUTE');
 assert not has_function_privilege('authenticated','public.record_showcase_audience(uuid,uuid,timestamptz,text,text,text,text)','EXECUTE');
 assert not (public.read_public_publication(token) ? 'analytics');
 perform public.record_showcase_audience(pid,gen_random_uuid(),now()-interval '1 minute','view');
 assert (select sum(count) from public.showcase_audience_daily where profile_id=pid)=1;
 update public.member_directory set active=false where id=pid;
 perform public.record_showcase_audience(pid,gen_random_uuid(),now()+interval '10 minutes','view');
 assert (select sum(count) from public.showcase_audience_daily where profile_id=pid)=1;
 delete from public.member_directory where id=pid;
 assert not exists(select 1 from public.showcase_audience_daily where profile_id=pid);
 assert not exists(select 1 from public.showcase_audience_receipts where profile_id=pid);
end $$;
rollback;
