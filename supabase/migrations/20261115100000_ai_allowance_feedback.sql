-- Add diagnostic details for the authenticated user only. No usage is reset.
create or replace function public.reserve_ai_attempt(output_tokens integer) returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); attempts bigint; tokens bigint; policy public.ai_budget_policy; remaining_attempts bigint; remaining_tokens bigint; usage_row record; retry_at timestamptz;
begin
  if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if output_tokens is null or output_tokens not between 256 and 32768 then raise exception 'Invalid budget' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:'||uid::text,0));
  select * into strict policy from public.ai_budget_policy where id;
  select count(*),coalesce(sum(u.output_tokens),0) into attempts,tokens from public.ai_usage u
    where user_id=uid and created_at>now()-interval '24 hours';
  if attempts>=policy.daily_attempts or tokens+output_tokens>policy.daily_output_tokens then
    remaining_attempts:=attempts; remaining_tokens:=tokens;
    for usage_row in select u.created_at,u.output_tokens from public.ai_usage u where user_id=uid and created_at>now()-interval '24 hours' order by created_at,id loop
      remaining_attempts:=remaining_attempts-1; remaining_tokens:=remaining_tokens-usage_row.output_tokens;
      if remaining_attempts<policy.daily_attempts and remaining_tokens+output_tokens<=policy.daily_output_tokens then retry_at:=usage_row.created_at+interval '24 hours'; exit; end if;
    end loop;
    raise exception 'AI allowance reached' using errcode='CS429', detail=json_build_object('attempts',attempts,'attempt_limit',policy.daily_attempts,'tokens',tokens,'token_limit',policy.daily_output_tokens,'requested',output_tokens,'retry_at',retry_at)::text;
  end if;
  insert into public.ai_usage(user_id,output_tokens) values(uid,output_tokens);
end $$;
revoke all on function public.reserve_ai_attempt(integer) from public,anon;
grant execute on function public.reserve_ai_attempt(integer) to authenticated;
