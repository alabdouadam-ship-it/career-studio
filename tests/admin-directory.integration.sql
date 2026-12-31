\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,raw_user_meta_data,created_at,banned_until) values
 ('11111111-1111-4111-8111-111111111111','alice@example.invalid','{"full_name":"Alice","private":"hidden"}',now(),null),
 ('22222222-2222-4222-8222-222222222222','bob@example.invalid','{"full_name":"Bob"}',now(),now()+interval '1 day');
set local role service_role;
do $$ declare data jsonb; begin
 data:=public.admin_user_directory('ALICE',1,null);
 assert (data->>'total')::int=1;
 assert data->'users'->0->>'email'='alice@example.invalid';
 assert not ((data->'users'->0) ? 'raw_user_meta_data');
 data:=public.admin_user_directory('%',1,null);
 assert (data->>'total')::int=0,'Search wildcards must remain literal';
 data:=public.admin_user_directory('',1,'11111111-1111-4111-8111-111111111111');
 assert (data->'wallet'->>'initialized')::boolean=false;
 assert (data->'wallet'->>'balance')::int=0;
 assert not exists(select 1 from public.points_accounts where user_id='11111111-1111-4111-8111-111111111111'),'Inspection must not create wallet';
 data:=public.admin_user_directory('',1,'22222222-2222-4222-8222-222222222222');
 assert (data->'user'->>'suspended')::boolean=true;
 assert public.admin_user_directory('',1,'33333333-3333-4333-8333-333333333333') is null;
 data:=public.admin_user_directory('',2,null);
 assert jsonb_array_length(data->'users')=0;
end $$;
reset role;
set local role authenticated;
do $$ begin
 begin perform public.admin_user_directory(); raise exception 'User can list accounts'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.admin_user_directory(); raise exception 'Anonymous directory access'; exception when insufficient_privilege then null; end;
end $$;
rollback;
