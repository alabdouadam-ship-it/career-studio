begin;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111');
update public.ai_budget_policy set daily_attempts=2,daily_output_tokens=1024;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
set local role authenticated;
select public.reserve_ai_attempt(512);
select public.reserve_ai_attempt(512);
do $$ begin
 begin
  perform public.reserve_ai_attempt(256);
  raise exception 'Quota bypassed';
 exception when sqlstate 'CS429' then null; end;
 begin
  delete from public.ai_usage;
  raise exception 'Usage deletion allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.ai_usage set created_at=now()-interval '25 hours';
set local role authenticated;
select public.reserve_ai_attempt(256);
rollback;
