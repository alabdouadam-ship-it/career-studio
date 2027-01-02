\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values('11111111-1111-4111-8111-111111111111','admin@example.invalid',now(),'{"role":"admin"}'),('22222222-2222-4222-8222-222222222222','user@example.invalid',now(),'{}'),('33333333-3333-4333-8333-333333333333','other@example.invalid',now(),'{}');
insert into public.private_signup_invitations(email) values('user@example.invalid'),('other@example.invalid') on conflict do nothing;
select public.enroll_account_kind('22222222-2222-4222-8222-222222222222','candidate');
select public.enroll_account_kind('33333333-3333-4333-8333-333333333333','candidate');
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select public.submit_support_request('aaaaaaaa-1111-4111-8111-111111111111','Problem saving','My save failed.');
select public.submit_support_request('aaaaaaaa-1111-4111-8111-111111111111','Problem saving','My save failed.');
do $$ begin
 assert (select count(*)=1 from public.privacy_requests);
 begin insert into public.privacy_requests(user_id,kind) values(auth.uid(),'support');raise exception 'Bypassed support limit';exception when insufficient_privilege then null;end;
 begin perform public.admin_handle_request(auth.uid(),'aaaaaaaa-1111-4111-8111-111111111111',0,'completed',true,gen_random_uuid(),'Forged answer');raise exception 'Forged admin';exception when insufficient_privilege then null;end;
end $$;
select public.reply_support_request('bbbbbbbb-1111-4111-8111-111111111111','aaaaaaaa-1111-4111-8111-111111111111','More details');
select public.reply_support_request('bbbbbbbb-1111-4111-8111-111111111111','aaaaaaaa-1111-4111-8111-111111111111','More details');
reset role;
set local role service_role;
do $$ begin
 begin perform public.admin_handle_request('11111111-1111-4111-8111-111111111111','aaaaaaaa-1111-4111-8111-111111111111',1,'completed',true,gen_random_uuid(),'');raise exception 'Closed without reply';exception when invalid_parameter_value then null;end;
 perform public.admin_handle_request('11111111-1111-4111-8111-111111111111','aaaaaaaa-1111-4111-8111-111111111111',1,'completed',true,gen_random_uuid(),'Issue resolved; please try again.');
 begin perform public.admin_handle_request('11111111-1111-4111-8111-111111111111','aaaaaaaa-1111-4111-8111-111111111111',1,'completed',true,gen_random_uuid(),'Duplicate answer');raise exception 'Stale change allowed';exception when serialization_failure then null;end;
 assert (public.admin_request_queue('completed','support','user@example.invalid',1)->>'total')::int=1;
end $$;
reset role;
set local role authenticated;
do $$ begin
 assert (select count(*)=2 from public.privacy_request_messages);
 assert jsonb_array_length(public.export_my_personal_data()->'request_messages')=2;
 assert not ((public.export_my_personal_data()->'request_messages'->0)?'author_id');
 begin perform * from public.admin_request_actions;raise exception 'Admin history exposed';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
do $$ begin
 assert (select count(*)=0 from public.privacy_request_messages);
 begin perform public.reply_support_request(gen_random_uuid(),'aaaaaaaa-1111-4111-8111-111111111111','Cross account');raise exception 'Cross account reply';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$ begin
 for n in 1..5 loop perform public.submit_support_request(gen_random_uuid(),'New issue '||n,'Please help with this.');end loop;
 begin perform public.submit_support_request(gen_random_uuid(),'Sixth issue','Please help with this.');raise exception 'Limit failed' using errcode='22023';exception when raise_exception then assert sqlerrm='Five open requests maximum';end;
end $$;
reset role;
insert into public.account_access(user_id,mode) values('22222222-2222-4222-8222-222222222222','account');
set local role authenticated;
select set_config('request.path','/privacy_request_messages',true);
select public.enforce_account_access();
do $$ begin assert (select count(*)=2 from public.privacy_request_messages);end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.admin_request_queue();raise exception 'Anonymous queue access';exception when insufficient_privilege then null;end;
end $$;
rollback;
