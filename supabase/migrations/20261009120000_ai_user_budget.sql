-- Server attempts, including retries, share a rolling allowance across sessions.
-- These are reserved output tokens, not a provider billing measurement.
create table public.ai_budget_policy (
  id boolean primary key default true check(id),
  daily_attempts integer not null default 50 check(daily_attempts between 1 and 10000),
  daily_output_tokens integer not null default 100000 check(daily_output_tokens between 256 and 100000000)
);
insert into public.ai_budget_policy(id) values(true);
create table public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  output_tokens integer not null check(output_tokens between 256 and 32768),
  created_at timestamptz not null default now()
);
create index ai_usage_owner_time on public.ai_usage(user_id,created_at);
alter table public.ai_usage enable row level security;
alter table public.ai_budget_policy enable row level security;
revoke all on public.ai_usage,public.ai_budget_policy from anon,authenticated;
create function public.reserve_ai_attempt(output_tokens integer) returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); attempts bigint; tokens bigint; policy public.ai_budget_policy;
begin
  if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if output_tokens is null or output_tokens not between 256 and 32768 then raise exception 'Invalid budget' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:'||uid::text,0));
  select * into strict policy from public.ai_budget_policy where id;
  select count(*),coalesce(sum(u.output_tokens),0) into attempts,tokens from public.ai_usage u
    where user_id=uid and created_at>now()-interval '24 hours';
  if attempts>=policy.daily_attempts or tokens+output_tokens>policy.daily_output_tokens then
    raise exception 'AI allowance reached' using errcode='CS429';
  end if;
  insert into public.ai_usage(user_id,output_tokens) values(uid,output_tokens);
end $$;
revoke all on function public.reserve_ai_attempt(integer) from public,anon;
grant execute on function public.reserve_ai_attempt(integer) to authenticated;
