\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at,created_at,raw_app_meta_data) values
 ('11111111-1111-4111-8111-111111111111','admin@example.test',now(),now(),'{"role":"admin"}'),
 ('22222222-2222-4222-8222-222222222222','user@example.test',now(),now(),'{}'),
 ('33333333-3333-4333-8333-333333333333','inactive@example.test',now(),now()-interval '13 months','{}');
insert into public.private_signup_invitations(email) values
 ('admin@example.test'),('user@example.test'),('inactive@example.test')
 on conflict do nothing;
select public.enroll_account_kind('11111111-1111-4111-8111-111111111111','candidate');
select public.enroll_account_kind('22222222-2222-4222-8222-222222222222','candidate');
select public.enroll_account_kind('33333333-3333-4333-8333-333333333333','candidate');
insert into public.shared_cvs(user_id,token,label,snapshot) values('22222222-2222-4222-8222-222222222222',repeat('a',64),'Test','{"test":true}');
insert into public.calendar_invitations(user_id,token,label) values('22222222-2222-4222-8222-222222222222',repeat('b',64),'Test');
insert into public.voice_usage(user_id,seconds) values('22222222-2222-4222-8222-222222222222',60);
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select public.change_my_account_deletion('request',0);
do $$ begin
 assert public.account_access_status()->>'mode'='account';
 assert (public.my_account_deletion()->'request'->>'eligible_at')::timestamptz=now()+interval '7 days';
 begin perform public.change_my_account_deletion('cancel',0); raise exception 'stale accepted'; exception when serialization_failure then null; end;
 assert jsonb_array_length(public.export_my_personal_data()->'voice_usage')=1;
 assert (select count(*)=0 from public.voice_usage),'RLS must hide account data';
 begin perform public.admin_purge_preview(); raise exception 'preview exposed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.path','/rpc/calendar_owner',true);
do $$ begin begin perform public.enforce_account_access(); raise exception 'Old JWT accepted'; exception when insufficient_privilege then null; end; end $$;
select set_config('request.path','/rpc/change_my_account_deletion',true);
select public.enforce_account_access();
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 assert public.read_shared_cv(repeat('a',64)) is null;
 assert public.read_shared_cv_published(repeat('a',64)) is null;
 begin perform public.calendar_guest(repeat('b',64),'read'); raise exception 'booking still public'; exception when others then if sqlerrm<>'INVITATION_UNAVAILABLE' then raise; end if; end;
end $$;
reset role;
update public.account_deletion_requests set eligible_at=now()-interval '1 day';
set local role service_role;
do $$ declare p jsonb:=public.admin_purge_preview(); begin
 assert p->>'mode'='simulation'; assert (p->>'ready')::integer=1; assert (p->>'inactive')::integer=1;
 assert (p->>'inactivityBlocked')::boolean;
end $$;
reset role;
insert into public.account_access(user_id,mode,links_blocked) values('22222222-2222-4222-8222-222222222222','account',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select public.change_my_account_deletion('cancel',1);
do $$ begin assert public.account_access_status()->>'mode'='account','Cancel must preserve admin restriction'; end $$;
reset role;
delete from public.account_access where user_id='22222222-2222-4222-8222-222222222222';
set local role authenticated;
do $$ begin assert public.account_access_status()->>'mode'='active'; assert (public.my_account_deletion()->'request'->>'cancelled_at') is not null; end $$;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$ begin begin perform public.change_my_account_deletion('request',0); raise exception 'Admin self deletion allowed'; exception when insufficient_privilege then null; end; end $$;
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin assert public.read_shared_cv_published(repeat('a',64)) is not null,'Cancel must restore originally active links'; end $$;
rollback;
