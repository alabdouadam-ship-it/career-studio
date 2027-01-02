\set ON_ERROR_STOP on
begin;
insert into auth.users(id,raw_app_meta_data) values
 ('11111111-1111-4111-8111-111111111111','{"role":"admin"}'),
 ('22222222-2222-4222-8222-222222222222','{}'),
 ('33333333-3333-4333-8333-333333333333','{}');
set local role service_role;
do $$
declare admin_id uuid:='11111111-1111-4111-8111-111111111111'; u uuid:='22222222-2222-4222-8222-222222222222'; other_id uuid:='33333333-3333-4333-8333-333333333333'; op uuid:=gen_random_uuid(); lot uuid; cfg jsonb; version timestamptz; answer jsonb; free_before numeric; paid_before numeric; period date:=date_trunc('month',now() at time zone 'UTC')::date;
begin
 select settings,updated_at into cfg,version from public.ai_financial_policy where id;
 assert cfg->>'mode'='manual' and cfg->>'pausedScope'='none';
 -- Unpriced manual traffic is visible, never silently billed at zero.
 assert (public.ai_budget_attempt(u,null,'test','missing','text',100,256,0)->>'allowed')::boolean;
 assert (select unpriced_attempts=1 from public.ai_budget_months where month=period);
 assert (select attempts=1 from public.ai_budget_unpriced where model='missing');
 cfg:=jsonb_set(cfg,'{rates}','[{"provider":"test","model":"text","kind":"text","inputUsdPerMillion":1000,"outputUsdPerMillion":0,"audioUsdPerMinute":0},{"provider":"test","model":"audio","kind":"audio","inputUsdPerMillion":0,"outputUsdPerMillion":0,"audioUsdPerMinute":1}]');
 perform public.admin_budget_update(admin_id,version,cfg,'Configure test prices');
 -- Manual mode keeps running beyond the 200 dollar envelope.
 assert (public.ai_budget_attempt(u,null,'test','text','text',300000,256,0)->>'allowed')::boolean;
 assert (select offered_usd=300 from public.ai_budget_months where month=period);
 select updated_at into version from public.ai_financial_policy where id;
 cfg:=jsonb_set(cfg,'{mode}','"automatic"');
 perform public.admin_budget_update(admin_id,version,cfg,'Enable automatic mode');
 answer:=public.ai_budget_attempt(u,null,'test','text','text',1000,256,0);
 assert not (answer->>'allowed')::boolean and answer->>'reason'='budget';
 assert (select settings->>'pausedScope'='free' from public.ai_financial_policy where id);
 assert (select count(*)=1 from public.admin_settings_actions where kind='ai_budget_automatic');
 -- Changing to manual must not silently lift the automatic pause.
 select settings,updated_at into cfg,version from public.ai_financial_policy where id;
 cfg:=jsonb_set(cfg,'{mode}','"manual"');
 perform public.admin_budget_update(admin_id,version,cfg,'Return to manual');
 assert not (public.ai_budget_attempt(u,null,'test','audio','audio',0,0,60)->>'allowed')::boolean;
 -- Allow overrides a budget pause, but not independent account restrictions.
 select updated_at into version from public.ai_financial_policy where id;
 perform public.admin_budget_update(admin_id,version,null,'Allow this account',u,'allow');
 assert (public.ai_budget_attempt(u,null,'test','audio','audio',0,0,60)->>'allowed')::boolean;
 reset role;
 insert into public.account_access(user_id,mode) values(u,'ai');
 set local role service_role;
 assert not (public.ai_budget_attempt(u,null,'test','audio','audio',0,0,60)->>'allowed')::boolean;
 reset role;
 delete from public.account_access where user_id=u;
 set local role service_role;
 select updated_at into version from public.ai_financial_policy where id;
 perform public.admin_budget_update(admin_id,version,null,'Remove exception',u,'inherit');
 -- Fully purchased allocations bypass free-only suspension. Mixed allocations do not.
 perform public.points_initialize(u);
 reset role;
 insert into public.points_lots(user_id,source,original,remaining,expires_at,reference,funding) values(u,'purchase',10,10,now()+interval '1 day','budget-test-purchase','purchased') returning id into lot;
 insert into public.points_operations(id,user_id,action,request_hash,price,state) values(op,u,'rewrite_cv','test',10,'reserved');
 insert into public.points_allocations(operation_id,lot_id,points) values(op,lot,10);
 set local role service_role;
 select offered_usd,purchased_usd into free_before,paid_before from public.ai_budget_months where month=period;
 assert (public.ai_budget_attempt(u,op,'test','text','text',1000,256,0)->>'allowed')::boolean;
 assert (select offered_usd=free_before and purchased_usd=paid_before+1 from public.ai_budget_months where month=period);
 -- A foreign operation ID cannot change funding classification.
 assert not (public.ai_budget_attempt(other_id,op,'test','text','text',1000,256,0)->>'allowed')::boolean;
 reset role;
 insert into public.points_allocations(operation_id,lot_id,points) select op,id,10 from public.points_lots where user_id=u and source in ('welcome','welcome_promo');
 set local role service_role;
 assert not (public.ai_budget_attempt(u,op,'test','text','text',1000,256,0)->>'allowed')::boolean;
 select settings,updated_at into cfg,version from public.ai_financial_policy where id;
 cfg:=jsonb_set(cfg,'{pausedScope}','"none"');
 perform public.admin_budget_update(admin_id,version,cfg,'Resume manually');
 assert (public.ai_budget_attempt(u,op,'test','text','text',1000,256,0)->>'allowed')::boolean;
 assert (select offered_usd=free_before+0.5 and purchased_usd=paid_before+1.5 from public.ai_budget_months where month=period);
 -- Deny is specific to one account, without stopping others.
 select updated_at into version from public.ai_financial_policy where id;
 perform public.admin_budget_update(admin_id,version,null,'Pause this account',u,'deny');
 assert not (public.ai_budget_attempt(u,op,'test','text','text',1000,256,0)->>'allowed')::boolean;
 assert (public.ai_budget_attempt(other_id,null,'test','audio','audio',0,0,60)->>'allowed')::boolean;
 -- Optimistic edits and DB-side admin checks.
 begin perform public.admin_budget_update(admin_id,version,cfg,'Stale update');raise exception 'Stale update passed';exception when serialization_failure then null;end;
 begin perform public.admin_budget_update(u,version,cfg,'Non-admin update');raise exception 'Non-admin update passed';exception when insufficient_privilege then null;end;
 select updated_at into version from public.ai_financial_policy where id;
 cfg:=jsonb_set(jsonb_set(cfg,'{mode}','"automatic"'),'{freeLimitUsd}','1000');
 perform public.admin_budget_update(admin_id,version,cfg,'Check missing price');
 answer:=public.ai_budget_attempt(other_id,null,'test','missing','text',100,256,0);
 assert not (answer->>'allowed')::boolean and answer->>'reason'='missing_rate';
end $$;
do $$
declare u uuid:='33333333-3333-4333-8333-333333333333'; admin_id uuid:='11111111-1111-4111-8111-111111111111'; op uuid:=gen_random_uuid(); reservation jsonb; v timestamptz; expected_welcome integer;
begin
 select case when promo_enabled and promo_claimed < promo_limit and promo_welcome > 0 then promo_welcome else welcome end
   into expected_welcome from public.points_policy where id;
 perform public.points_initialize(u);
 reservation:=public.points_reserve(u,op,'rewrite_cv','budget-rejection-test',10);
 assert (select sum(remaining)=expected_welcome-10 from public.points_lots where user_id=u);
 select updated_at into v from public.ai_financial_policy where id;
 perform public.admin_budget_update(admin_id,v,null,'Reject before dispatch',u,'deny');
 assert not (public.ai_budget_attempt(u,op,'test','text','text',1000,256,0)->>'allowed')::boolean;
 perform public.points_finish(u,op,(reservation->>'claim')::uuid,false);
 assert (select sum(remaining)=expected_welcome from public.points_lots where user_id=u);
 assert (select state='failed' from public.points_operations where id=op);
end $$;
reset role;
set local role authenticated;
do $$ begin
 begin perform public.ai_budget_attempt('22222222-2222-4222-8222-222222222222',null,'test','text','text',1,256,0);raise exception 'Direct client admitted';exception when insufficient_privilege then null;end;
 begin perform * from public.ai_budget_months;raise exception 'Budget leaked';exception when insufficient_privilege then null;end;
 begin perform public.admin_budget_update('11111111-1111-4111-8111-111111111111',now(),'{}','Forbidden settings');raise exception 'Direct settings update';exception when insufficient_privilege then null;end;
end $$;
rollback;
