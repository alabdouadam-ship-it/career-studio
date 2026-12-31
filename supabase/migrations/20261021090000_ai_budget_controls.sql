-- Budget decisions are server-only. No account is automatically suspended by default.
alter table public.points_lots add column if not exists funding text not null default 'offered' check(funding in ('offered','purchased'));
comment on column public.points_lots.funding is 'Only verified payment fulfilment may mark purchased. Existing/admin/welcome grants remain offered.';
create table public.ai_financial_policy(
 id boolean primary key default true check(id),
 settings jsonb not null default '{"mode":"manual","freeLimitUsd":200,"alertUsd":100,"automaticScope":"free","pausedScope":"none","rates":[]}',
 updated_at timestamptz not null default clock_timestamp()
);
insert into public.ai_financial_policy(id) values(true);
create table public.ai_budget_overrides(
 user_id uuid primary key references auth.users(id) on delete cascade,
 mode text not null check(mode in ('allow','deny')),reason text not null check(length(reason) between 3 and 300),updated_at timestamptz not null default now()
);
-- Anonymous monthly aggregates survive account erasure. No prompts, keys or user IDs.
create table public.ai_budget_months(
 month date primary key,offered_usd numeric(20,8) not null default 0,purchased_usd numeric(20,8) not null default 0,
 attempts bigint not null default 0,unpriced_attempts bigint not null default 0
);
create table public.ai_budget_unpriced(
 month date not null,provider text not null,model text not null,kind text not null,attempts bigint not null default 1,
 primary key(month,provider,model,kind)
);
alter table public.ai_financial_policy enable row level security;
alter table public.ai_budget_overrides enable row level security;
alter table public.ai_budget_months enable row level security;
alter table public.ai_budget_unpriced enable row level security;
revoke all on public.ai_financial_policy,public.ai_budget_overrides,public.ai_budget_months,public.ai_budget_unpriced from public,anon,authenticated;
grant select on public.ai_financial_policy,public.ai_budget_overrides,public.ai_budget_months,public.ai_budget_unpriced to service_role;

create function public.admin_budget_update(p_actor uuid,p_version timestamptz,p_settings jsonb,p_reason text,p_user uuid default null,p_override text default null) returns void
language plpgsql security definer set search_path='' as $$
declare previous jsonb; rate jsonb;
begin
 if not exists(select 1 from auth.users where id=p_actor and raw_app_meta_data->>'role'='admin' and deleted_at is null and (banned_until is null or banned_until<=now())) or exists(select 1 from public.account_access where user_id=p_actor and mode='account') then raise exception 'Admin required' using errcode='42501'; end if;
 if p_reason is null or length(trim(p_reason)) not between 3 and 300 then raise exception 'Reason required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ai-financial-budget',0));
 select settings into previous from public.ai_financial_policy where id and updated_at=p_version for update;
 if not found then raise exception 'Conflict' using errcode='40001'; end if;
 if p_user is not null then
   if p_override is null or p_override not in ('allow','deny','inherit') then raise exception 'Invalid override'; end if;
   if not exists(select 1 from auth.users where id=p_user and deleted_at is null) then raise exception 'Unknown account'; end if;
   if p_override='inherit' then delete from public.ai_budget_overrides where user_id=p_user;
   else insert into public.ai_budget_overrides(user_id,mode,reason) values(p_user,p_override,trim(p_reason)) on conflict(user_id) do update set mode=excluded.mode,reason=excluded.reason,updated_at=clock_timestamp(); end if;
   update public.ai_financial_policy set updated_at=clock_timestamp() where id;
 else
   if p_settings is null or not(p_settings ?& array['mode','freeLimitUsd','alertUsd','automaticScope','pausedScope','rates']) or
      p_settings->>'mode' not in ('manual','automatic') or p_settings->>'automaticScope' not in ('free','all') or p_settings->>'pausedScope' not in ('none','free','all') or
      not ((p_settings->>'freeLimitUsd')::numeric>0 and (p_settings->>'freeLimitUsd')::numeric<=1000000) or
      not ((p_settings->>'alertUsd')::numeric>0 and (p_settings->>'alertUsd')::numeric<=(p_settings->>'freeLimitUsd')::numeric) or
      jsonb_typeof(p_settings->'rates')<>'array' or jsonb_array_length(p_settings->'rates')>100 then raise exception 'Invalid settings'; end if;
   for rate in select value from jsonb_array_elements(p_settings->'rates') loop
     if not(rate ?& array['provider','model','kind','inputUsdPerMillion','outputUsdPerMillion','audioUsdPerMinute']) or
       length(rate->>'provider') not between 1 and 100 or length(rate->>'model') not between 1 and 150 or rate->>'kind' not in ('text','audio') or
       not((rate->>'inputUsdPerMillion')::numeric between 0 and 10000) or not((rate->>'outputUsdPerMillion')::numeric between 0 and 10000) or not((rate->>'audioUsdPerMinute')::numeric between 0 and 100) then raise exception 'Invalid rate'; end if;
   end loop;
   if (select count(*)<>count(distinct (r->>'provider',r->>'model',r->>'kind')) from jsonb_array_elements(p_settings->'rates') r) then raise exception 'Duplicate rate'; end if;
   update public.ai_financial_policy set settings=p_settings,updated_at=clock_timestamp() where id;
 end if;
 insert into public.admin_settings_actions(actor_id,kind,summary) values(p_actor,'ai_budget',jsonb_build_object('before',previous,'after',coalesce(p_settings,previous),'user',p_user,'override',p_override,'reason',trim(p_reason)));
end $$;

create function public.ai_budget_attempt(p_user uuid,p_operation uuid,p_provider text,p_model text,p_kind text,p_input integer,p_output integer,p_seconds integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare settings jsonb; rate jsonb; individual text; fraction numeric:=1; total numeric; paid numeric; cost numeric; free_cost numeric; spent numeric; period date:=(date_trunc('month',now() at time zone 'UTC'))::date; pause text;
begin
 if not exists(select 1 from auth.users where id=p_user and deleted_at is null and (banned_until is null or banned_until<=now())) or
    exists(select 1 from public.account_access where user_id=p_user and mode<>'active') or
    exists(select 1 from public.account_deletion_requests where user_id=p_user and cancelled_at is null) or not public.ai_service_available() then
   return jsonb_build_object('allowed',false,'reason','access');
 end if;
 if p_kind not in ('text','audio') or p_kind is null or p_input not between 0 and 1000000 or p_output not between 0 and 32768 or p_seconds not between 0 and 3600 or
    p_input is null or p_output is null or p_seconds is null or length(p_provider) not between 1 and 100 or length(p_model) not between 1 and 150 then raise exception 'Invalid attempt'; end if;
 -- Same lock order as point reservation. An in-flight operation cannot lose its allocations during classification.
 if p_operation is not null then
   perform pg_advisory_xact_lock(hashtextextended('points:'||p_user::text,0));
   if not exists(select 1 from public.points_operations where id=p_operation and user_id=p_user and state='reserved' and lease_until>now()) then return jsonb_build_object('allowed',false,'reason','operation'); end if;
   select coalesce(sum(a.points),0),coalesce(sum(a.points) filter(where l.funding='purchased'),0) into total,paid from public.points_allocations a join public.points_lots l on l.id=a.lot_id where a.operation_id=p_operation;
   if total>0 then fraction:=1-paid/total; end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('ai-financial-budget',0));
 select p.settings into strict settings from public.ai_financial_policy p where id;
 select mode into individual from public.ai_budget_overrides where user_id=p_user;
 pause:=settings->>'pausedScope';
 if individual='deny' or (coalesce(individual,'')<>'allow' and (pause='all' or (pause='free' and fraction>0))) then return jsonb_build_object('allowed',false,'reason','pause'); end if;
 select value into rate from jsonb_array_elements(settings->'rates') where value->>'provider'=p_provider and value->>'model'=p_model and value->>'kind'=p_kind;
 if rate is not null then
   cost:=case when p_kind='text' then (p_input*(rate->>'inputUsdPerMillion')::numeric+p_output*(rate->>'outputUsdPerMillion')::numeric)/1000000 else p_seconds*(rate->>'audioUsdPerMinute')::numeric/60 end;
   free_cost:=cost*fraction;
 end if;
 select offered_usd into spent from public.ai_budget_months where month=period;
 if settings->>'mode'='automatic' and coalesce(individual,'')<>'allow' and fraction>0 then
   if rate is null then return jsonb_build_object('allowed',false,'reason','missing_rate'); end if;
   if coalesce(spent,0)+free_cost>(settings->>'freeLimitUsd')::numeric then
     update public.ai_financial_policy p set settings=jsonb_set(p.settings,'{pausedScope}',p.settings->'automaticScope'),updated_at=clock_timestamp() where id;
     insert into public.admin_settings_actions(kind,summary) values('ai_budget_automatic',jsonb_build_object('month',period,'scope',settings->>'automaticScope','estimatedOfferedUsd',coalesce(spent,0),'rejectedEstimateUsd',free_cost));
     return jsonb_build_object('allowed',false,'reason','budget');
   end if;
 end if;
 insert into public.ai_budget_months(month,offered_usd,purchased_usd,attempts,unpriced_attempts) values(period,coalesce(free_cost,0),coalesce(cost-free_cost,0),1,case when rate is null then 1 else 0 end)
 on conflict(month) do update set offered_usd=ai_budget_months.offered_usd+excluded.offered_usd,purchased_usd=ai_budget_months.purchased_usd+excluded.purchased_usd,attempts=ai_budget_months.attempts+1,unpriced_attempts=ai_budget_months.unpriced_attempts+excluded.unpriced_attempts;
 if rate is null then insert into public.ai_budget_unpriced(month,provider,model,kind) values(period,p_provider,p_model,p_kind) on conflict(month,provider,model,kind) do update set attempts=ai_budget_unpriced.attempts+1; end if;
 return jsonb_build_object('allowed',true);
end $$;
revoke all on function public.admin_budget_update(uuid,timestamptz,jsonb,text,uuid,text),public.ai_budget_attempt(uuid,uuid,text,text,text,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.admin_budget_update(uuid,timestamptz,jsonb,text,uuid,text),public.ai_budget_attempt(uuid,uuid,text,text,text,integer,integer,integer) to service_role;
