\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values
 ('11111111-1111-4111-8111-111111111111','admin-access@example.test',now(),'{"role":"admin"}'),
 ('22222222-2222-4222-8222-222222222222','user-access@example.test',now(),'{}'),
 ('44444444-4444-4444-8444-444444444444','untyped-access@example.test',now(),'{}');
insert into public.private_signup_invitations(email) values
 ('admin-access@example.test'),('user-access@example.test')
 on conflict do nothing;
select public.enroll_account_kind('11111111-1111-4111-8111-111111111111','candidate');
select public.enroll_account_kind('22222222-2222-4222-8222-222222222222','candidate');
-- Negative check: an uninvited/untyped user must still be rejected by enforce_account_access().
set local role authenticated;
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
select set_config('request.path','/voice_usage',true);
do $$ begin
 begin perform public.enforce_account_access(); raise exception 'Untyped user allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into public.voice_usage(user_id,seconds) values('22222222-2222-4222-8222-222222222222',60);
insert into public.shared_cvs(user_id,token,label,snapshot) values('22222222-2222-4222-8222-222222222222',repeat('a',64),'Test','{"test":true}');
insert into public.calendar_invitations(user_id,token,label) values('22222222-2222-4222-8222-222222222222',repeat('b',64),'Test');
set local role service_role;
select public.admin_set_account_access('aaaaaaaa-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','ai',false,'Test AI block',0);
select public.admin_set_account_access('aaaaaaaa-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','ai',false,'Test AI block',0);
do $$ begin
 assert (select count(*)=1 from public.admin_access_actions),'Retry must not duplicate audit';
 begin perform public.admin_set_account_access(gen_random_uuid(),'11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','account',true,'Self block',0); raise exception 'Admin block allowed'; exception when insufficient_privilege then null; end;
 begin perform public.admin_set_account_access(gen_random_uuid(),'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','active',false,'Stale edit',0); raise exception 'Stale edit accepted'; exception when serialization_failure then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select set_config('request.path','/voice_usage',true);
select public.enforce_account_access();
do $$ begin assert (select count(*)=1 from public.voice_usage),'AI block must preserve normal data'; end $$;
select set_config('request.path','/rpc/reserve_ai_attempt',true);
do $$ begin begin perform public.enforce_account_access(); raise exception 'AI allowed'; exception when insufficient_privilege then null; end; end $$;
reset role;
select public.admin_set_account_access(gen_random_uuid(),'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','account',true,'Full suspension',1);
set local role authenticated;
select set_config('request.path','/rpc/calendar_owner',true);
do $$ begin
 begin perform public.enforce_account_access(); raise exception 'Old JWT still allowed'; exception when insufficient_privilege then null; end;
 assert (select count(*)=0 from public.voice_usage),'RLS must also block direct reads';
end $$;
select set_config('request.path','/rpc/export_my_personal_data',true);
select public.enforce_account_access();
do $$ begin assert jsonb_array_length(public.export_my_personal_data()->'voice_usage')=1,'Privacy export must remain available'; end $$;
select set_config('request.path','/privacy_requests',true);
select public.enforce_account_access();
insert into public.privacy_requests(user_id,kind) values(auth.uid(),'access');
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 assert public.read_shared_cv(repeat('a',64)) is null;
 assert public.read_shared_cv_published(repeat('a',64)) is null;
 begin perform public.calendar_guest(repeat('b',64),'read','{}'); raise exception 'Invitation allowed'; exception when raise_exception then assert sqlerrm='INVITATION_UNAVAILABLE'; end;
 begin perform public.calendar_guest_before_access(repeat('b',64),'read','{}'); raise exception 'Bypass allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select public.admin_set_account_access(gen_random_uuid(),'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','active',false,'Restored',2);
set local role anon;
do $$ begin
 assert public.read_shared_cv(repeat('a',64)) is not null;
 assert public.read_shared_cv_published(repeat('a',64)) is not null;
 assert public.calendar_guest(repeat('b',64),'read','{}') is not null;
end $$;
rollback;
