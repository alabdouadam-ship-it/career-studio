-- Run against an isolated migrated test database. No changes survive rollback.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('90111111-1111-4111-8111-111111111111','registration-test@example.invalid',now()),
 ('90222222-2222-4222-8222-222222222222','public-test@example.invalid',now());
update public.registration_settings set public_open=false;
do $$ begin
 assert not public.registration_is_open();
 begin
 perform public.enroll_account_kind('90111111-1111-4111-8111-111111111111','candidate');
 raise exception 'Private enrollment bypassed';
 exception when insufficient_privilege then null; end;
end $$;
insert into public.private_signup_invitations(email) values('registration-test@example.invalid');
select public.enroll_account_kind('90111111-1111-4111-8111-111111111111','candidate');
delete from public.private_signup_invitations where email='registration-test@example.invalid';
do $$ begin
 assert public.enroll_account_kind('90111111-1111-4111-8111-111111111111','candidate')='candidate';
end $$;
update public.registration_settings set public_open=true;
select public.enroll_account_kind('90222222-2222-4222-8222-222222222222','candidate');
update public.registration_settings set public_open=false;
do $$ begin
 assert public.enroll_account_kind('90222222-2222-4222-8222-222222222222','candidate')='candidate';
 assert (public.admin_registration_directory('registration-test@example.invalid',1)->>'total')::int=1;
end $$;
set local role anon;
select public.registration_is_open();
do $$ begin
 begin update public.registration_settings set public_open=true;raise exception 'Anonymous mode update allowed';exception when insufficient_privilege then null;end;
 begin perform public.admin_registration_directory('',1);raise exception 'Anonymous directory read allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role authenticated;
do $$ begin
 begin insert into public.private_signup_invitations(email) values('bypass@example.invalid');raise exception 'User invitation allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
