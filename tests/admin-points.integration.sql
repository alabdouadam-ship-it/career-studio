\set ON_ERROR_STOP on
begin;
insert into auth.users(id,raw_app_meta_data) values('11111111-1111-4111-8111-111111111111','{"role":"admin"}'),('22222222-2222-4222-8222-222222222222','{}');
set local role service_role;
do $$
declare actor uuid:='11111111-1111-4111-8111-111111111111'; uid uuid:='22222222-2222-4222-8222-222222222222'; request_id uuid:=gen_random_uuid(); operation uuid:=gen_random_uuid(); refund uuid:=gen_random_uuid(); receipt jsonb; before_balance bigint; after_balance bigint;
begin
 perform public.admin_adjust_points(request_id,actor,uid,'grant',20,14,'Support credit',null);
 assert (select sum(remaining)=120 from public.points_lots where user_id=uid),'Welcome plus exactly one grant';
 receipt:=public.admin_adjust_points(request_id,actor,uid,'grant',20,14,'Support credit',null);
 assert (receipt->>'replayed')::boolean;
 assert (select count(*)=1 from public.admin_point_actions where user_id=uid);
 assert (select expires_at between now()+interval '13 days' and now()+interval '15 days' from public.points_lots where reference='admin-action:'||request_id::text);
 begin perform public.admin_adjust_points(request_id,actor,uid,'grant',21,14,'Support credit',null); raise exception 'Changed replay allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.admin_adjust_points(gen_random_uuid(),uid,uid,'grant',20,14,'Not admin',null); raise exception 'Non admin allowed'; exception when insufficient_privilege then null; end;
 receipt:=public.points_reserve(uid,operation,'rewrite_cv','test-hash',10);
 begin perform public.admin_adjust_points(gen_random_uuid(),actor,uid,'refund',null,90,'Still running',operation); raise exception 'Refunded reservation'; exception when invalid_parameter_value then null; end;
 perform public.points_finish(uid,operation,(receipt->>'claim')::uuid,true,'{"text":"CV"}');
 select sum(remaining) into before_balance from public.points_lots where user_id=uid;
 receipt:=public.admin_adjust_points(refund,actor,uid,'refund',null,90,'Service issue',operation);
 assert (receipt->>'amount')::int=10;
 select sum(remaining) into after_balance from public.points_lots where user_id=uid;
 assert after_balance=before_balance+10;
 perform public.admin_adjust_points(refund,actor,uid,'refund',null,90,'Service issue',operation);
 assert (select sum(remaining)=after_balance from public.points_lots where user_id=uid);
 assert (select state='succeeded' from public.points_operations where id=operation),'Original operation must remain intact';
 assert (select count(*)=1 from public.points_ledger where operation_id=operation and kind='consumption');
 assert (select count(*)=1 from public.points_ledger where operation_id=operation and kind='refund');
 begin perform public.admin_adjust_points(gen_random_uuid(),actor,uid,'refund',null,90,'Duplicate refund',operation); raise exception 'Double refund allowed'; exception when unique_violation then null; end;
 begin perform public.admin_adjust_points(gen_random_uuid(),actor,actor,'refund',null,90,'Wrong owner',operation); raise exception 'Cross-user refund allowed'; exception when invalid_parameter_value then null; end;
end $$;
reset role;
set local role authenticated;
do $$ begin
 begin perform public.admin_adjust_points(gen_random_uuid(),'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','grant',20,90,'Browser',null); raise exception 'Browser called RPC'; exception when insufficient_privilege then null; end;
 begin perform * from public.admin_point_actions; raise exception 'Browser read audit'; exception when insufficient_privilege then null; end;
end $$;
rollback;
