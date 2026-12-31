\set ON_ERROR_STOP on
begin;
insert into auth.users(id,raw_app_meta_data) values ('11111111-1111-4111-8111-111111111111','{"role":"admin"}'),('22222222-2222-4222-8222-222222222222','{}');
do $$ declare version bigint; before_count bigint; begin
 select revision into version from public.ai_budget_policy where id;
 select count(*) into before_count from public.admin_settings_actions where kind='ai_allowance';
 perform public.admin_ai_allowance_update('11111111-1111-4111-8111-111111111111',version,200,1000000,'Test increase');
 assert (select daily_attempts=200 and daily_output_tokens=1000000 and revision=version+1 from public.ai_budget_policy where id);
 assert (select count(*)=before_count+1 from public.admin_settings_actions where kind='ai_allowance');
 begin perform public.admin_ai_allowance_update('11111111-1111-4111-8111-111111111111',version,300,2000000,'Stale edit');raise exception 'Stale edit accepted';exception when serialization_failure then null;end;
 begin perform public.admin_ai_allowance_update('22222222-2222-4222-8222-222222222222',version+1,300,2000000,'Not admin');raise exception 'Non-admin accepted';exception when insufficient_privilege then null;end;
 begin perform public.admin_ai_allowance_update('11111111-1111-4111-8111-111111111111',version+1,0,1000000,'Invalid attempts');raise exception 'Invalid accepted';exception when invalid_parameter_value then null;end;
end $$;
set local role authenticated;
do $$ begin
 begin perform public.admin_ai_allowance_update('11111111-1111-4111-8111-111111111111',1,200,1000000,'Direct client');raise exception 'Direct call accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
-- Existing reservation function reads the changed settings without redeploying.
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
update public.ai_budget_policy set daily_attempts=200,daily_output_tokens=1000000 where id;
insert into public.ai_usage(user_id,output_tokens) select '22222222-2222-4222-8222-222222222222',256 from generate_series(1,199);
select public.reserve_ai_attempt(256);
do $$ begin
 begin perform public.reserve_ai_attempt(256);raise exception 'Attempt limit bypassed';exception when sqlstate 'CS429' then null;end;
end $$;
delete from public.ai_usage where user_id='22222222-2222-4222-8222-222222222222';
update public.ai_budget_policy set daily_output_tokens=32768 where id;
select public.reserve_ai_attempt(32768);
do $$ begin
 begin perform public.reserve_ai_attempt(256);raise exception 'Token limit bypassed';exception when sqlstate 'CS429' then null;end;
end $$;
rollback;
