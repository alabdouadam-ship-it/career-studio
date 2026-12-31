create table public.ai_routing_config(id boolean primary key default true check(id),config jsonb not null,updated_at timestamptz not null default now());
insert into public.ai_routing_config values(true,'{"attempts":3,"deadlineMs":90000,"groups":[],"keys":[],"targets":[]}',now());
create table public.ai_route_health(scope text primary key,blocked_until timestamptz not null,reason text not null);
create table public.ai_route_attempts(
 id uuid primary key default gen_random_uuid(),candidate_id text not null,key_id text not null,target_id text not null,provider text not null,
 group_ids text[] not null,tokens integer not null check(tokens>=0),created_at timestamptz not null default now(),lease_until timestamptz not null,
 finished_at timestamptz,outcome text,elapsed_ms integer
);
create index on public.ai_route_attempts(created_at);
create index on public.ai_route_attempts using gin(group_ids);
create index on public.ai_route_attempts(candidate_id,created_at);

-- All instances share one short allocation transaction. No provider request is
-- made while holding this lock. Failed attempts remain in the rate counters.
create function public.ai_route_claim(p_candidates jsonb,p_groups jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare candidate jsonb; group_id text; limits jsonb; usage record; eligible boolean; lease uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('ai-routing',0));
 delete from public.ai_route_attempts where created_at<now()-interval '7 days';
 for candidate in
  select c from jsonb_array_elements(p_candidates) c
  order by (c->>'priority')::integer,
   (select count(*) from public.ai_route_attempts a where a.candidate_id=c->>'id' and a.finished_at is null and a.lease_until>now())::numeric/(c->>'weight')::integer,
   (select count(*) from public.ai_route_attempts a where a.candidate_id=c->>'id' and a.created_at>now()-interval '1 minute')::numeric/(c->>'weight')::integer,
   (select max(created_at) from public.ai_route_attempts a where a.candidate_id=c->>'id') nulls first,c->>'id'
 loop
  if exists(select 1 from public.ai_route_health where scope in ('key:'||(candidate->>'keyId'),'target:'||(candidate->>'targetId'),'provider:'||(candidate->>'provider')) and blocked_until>now()) then continue; end if;
  eligible:=true;
  for group_id in select jsonb_array_elements_text(candidate->'groupIds') loop
   select g into limits from jsonb_array_elements(p_groups) g where g->>'id'=group_id;
   if limits is null then eligible:=false;exit;end if;
   if exists(select 1 from public.ai_route_health where scope='group:'||group_id and blocked_until>now()) then eligible:=false;exit;end if;
   select count(*) as day_count,
    count(*) filter(where created_at>now()-interval '1 minute') as minute_count,
    coalesce(sum(tokens) filter(where created_at>now()-interval '1 minute'),0) as minute_tokens,
    count(*) filter(where finished_at is null and lease_until>now()) as active
   into usage from public.ai_route_attempts where group_ids @> array[group_id] and created_at>now()-interval '24 hours';
   if usage.day_count>=(limits->>'rpd')::integer or usage.minute_count>=(limits->>'rpm')::integer or usage.minute_tokens+(candidate->>'tokens')::integer>(limits->>'tpm')::bigint or usage.active>=(limits->>'concurrency')::integer then eligible:=false;exit;end if;
  end loop;
  if eligible then
   insert into public.ai_route_attempts(candidate_id,key_id,target_id,provider,group_ids,tokens,lease_until)
   values(candidate->>'id',candidate->>'keyId',candidate->>'targetId',candidate->>'provider',array(select jsonb_array_elements_text(candidate->'groupIds')),(candidate->>'tokens')::integer,now()+make_interval(secs=>(candidate->>'leaseSeconds')::integer)) returning id into lease;
   return jsonb_build_object('lease',lease,'candidate',candidate->>'id');
  end if;
 end loop;
 return null;
end $$;

create function public.ai_route_finish(p_id uuid,p_outcome text,p_elapsed integer,p_scopes text[] default '{}',p_seconds integer default 0) returns void
language plpgsql security definer set search_path='' as $$
declare scope_name text;
begin
 perform pg_advisory_xact_lock(hashtextextended('ai-routing',0));
 update public.ai_route_attempts set finished_at=now(),outcome=p_outcome,elapsed_ms=greatest(0,p_elapsed) where id=p_id and finished_at is null;
 if not found then return;end if;
 foreach scope_name in array p_scopes loop
  insert into public.ai_route_health values(scope_name,now()+make_interval(secs=>least(86400,greatest(1,p_seconds))),p_outcome)
  on conflict(scope) do update set blocked_until=greatest(public.ai_route_health.blocked_until,excluded.blocked_until),reason=excluded.reason;
 end loop;
end $$;
alter table public.ai_routing_config enable row level security;
alter table public.ai_route_health enable row level security;
alter table public.ai_route_attempts enable row level security;
revoke all on public.ai_routing_config,public.ai_route_health,public.ai_route_attempts from anon,authenticated;
grant all on public.ai_routing_config,public.ai_route_health,public.ai_route_attempts to service_role;
revoke all on function public.ai_route_claim(jsonb,jsonb),public.ai_route_finish(uuid,text,integer,text[],integer) from public,anon,authenticated;
grant execute on function public.ai_route_claim(jsonb,jsonb),public.ai_route_finish(uuid,text,integer,text[],integer) to service_role;
