\set ON_ERROR_STOP on
begin;
insert into auth.users(id,raw_app_meta_data) values('11111111-1111-4111-8111-111111111111','{"role":"admin"}'),('22222222-2222-4222-8222-222222222222','{}');
insert into public.ai_route_attempts(candidate_id,key_id,target_id,provider,group_ids,tokens,lease_until,finished_at,outcome,elapsed_ms) values
 ('a','key','target','gemini','{shared}',100,now()+interval '1 minute',now(),'success',100),
 ('b','key','target','gemini','{shared}',100,now()+interval '1 minute',now(),'provider_error',100),
 ('c','key','target','gemini','{shared}',100,now()+interval '1 minute',now(),'cancelled',100),
 ('d','key','target','gemini','{shared}',100,now()-interval '1 minute',null,null,null);
set local role service_role;
do $$ declare actor uuid:='11111111-1111-4111-8111-111111111111'; version text; snapshot jsonb; begin
 select updated_at::text into version from public.admin_operations_policy where id;
 perform public.admin_update_settings(actor,'operations','{"ai_paused":true,"error_percent":25,"capacity_percent":90}',version);
 assert not public.ai_service_available();
 assert (select count(*)=1 from public.admin_settings_actions);
 begin perform public.admin_update_settings(actor,'operations','{"ai_paused":false,"error_percent":25,"capacity_percent":90}','2000-01-01');raise exception 'Stale update allowed';exception when serialization_failure then null;end;
 perform public.admin_update_settings(actor,'price','{"action":"rewrite_cv","points":12}');
 assert (select points=12 from public.points_prices where action='rewrite_cv');
 assert (select summary->'before'->>'points'='10' from public.admin_settings_actions where kind='price');
 begin perform public.admin_update_settings('22222222-2222-4222-8222-222222222222','policy','{"welcome":0,"validity_days":90}');raise exception 'Non-admin changed settings';exception when insufficient_privilege then null;end;
 snapshot:=public.admin_operations_snapshot();
 assert (snapshot->'traffic'->>'success')::int=1;
 assert (snapshot->'traffic'->>'failed')::int=1;
 assert (snapshot->'traffic'->>'cancelled')::int=1;
 assert (snapshot->'traffic'->>'interrupted')::int=1;
 assert jsonb_array_length(snapshot->'errors')=1;
 assert jsonb_array_length(snapshot->'audit')=2;
end $$;
reset role;
set local role authenticated;
do $$ begin
 assert not public.ai_service_available();
 begin perform public.admin_operations_snapshot();raise exception 'Dashboard accessible';exception when insufficient_privilege then null;end;
 begin perform public.admin_update_settings('11111111-1111-4111-8111-111111111111','price','{"action":"rewrite_cv","points":0}');raise exception 'Settings mutation accessible';exception when insufficient_privilege then null;end;
end $$;
rollback;
