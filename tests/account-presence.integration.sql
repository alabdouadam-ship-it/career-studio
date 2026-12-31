-- Run only on an isolated migrated test database; all changes roll back.
\set ON_ERROR_STOP on
begin;
-- Keep assertions independent of other test fixtures.
update public.account_activity set presence_seen_at=null;
insert into auth.users(id,email,email_confirmed_at) values
 ('90333333-3333-4333-8333-333333333333','presence-test@example.invalid',now());
insert into public.private_signup_invitations(email) values('presence-test@example.invalid');
select public.enroll_account_kind('90333333-3333-4333-8333-333333333333','candidate');
select set_config('request.jwt.claim.sub','90333333-3333-4333-8333-333333333333',true);
set local role authenticated;
select public.touch_account_activity();
select public.touch_account_activity();
do $$ begin
 begin
  perform public.admin_presence_count();
  raise exception 'Non-admin aggregate read allowed';
 exception when insufficient_privilege then null; end;
 begin
  perform public.admin_presence_members('{}',array['presence-test@example.invalid']);
  raise exception 'Non-admin member presence read allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 assert (public.admin_presence_members('{}',array['presence-test@example.invalid'])->'members'->0->>'balance')::int=0, 'New wallet should have no available points';
 assert not exists(select 1 from public.points_accounts where user_id='90333333-3333-4333-8333-333333333333'), 'Presence read initialized wallet';
end $$;
insert into public.points_accounts(user_id) values('90333333-3333-4333-8333-333333333333');
insert into public.points_lots(user_id,source,original,remaining,expires_at,reference) values
 ('90333333-3333-4333-8333-333333333333','admin',100,70,now()+interval '1 day','presence-available-test'),
 ('90333333-3333-4333-8333-333333333333','admin',100,100,now()-interval '1 day','presence-expired-test');
do $$ begin
 assert (public.admin_presence_members('{}',array['presence-test@example.invalid'])->'members'->0->>'balance')::int=70, 'Expired or spent points included';
end $$;
set local role service_role;
do $$ begin
 assert (public.admin_presence_count()->>'count')::int=1, 'Duplicate heartbeat must not count twice';
 assert jsonb_array_length(public.admin_presence_members(array['90333333-3333-4333-8333-333333333333'::uuid],array['presence-test@example.invalid'])->'members')=1, 'Same ID and email counted twice';
 assert (public.admin_presence_members('{}',array['presence-test@example.invalid'])->'members'->0->>'online')::boolean, 'Recent account is offline';
 assert jsonb_array_length(public.admin_presence_members('{}',array['missing@example.invalid'])->'members')=0, 'Unknown account returned';
end $$;
reset role;
update public.account_activity set presence_seen_at=now()-interval '6 minutes';
do $$ begin
 assert (public.admin_presence_count()->>'count')::int=0, 'Stale presence counted';
 assert not (public.admin_presence_members(array['90333333-3333-4333-8333-333333333333'::uuid],'{}')->'members'->0->>'online')::boolean, 'Stale account is online';
end $$;
set local role anon;
do $$ begin
 begin
  perform public.admin_presence_count();
  raise exception 'Anonymous aggregate read allowed';
 exception when insufficient_privilege then null; end;
 begin
  perform public.admin_presence_members('{}',array['presence-test@example.invalid']);
  raise exception 'Anonymous member presence read allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
