create table public.admin_operations_policy(id boolean primary key default true check(id),ai_paused boolean not null default false,error_percent integer not null default 20 check(error_percent between 1 and 100),capacity_percent integer not null default 80 check(capacity_percent between 1 and 100),updated_at timestamptz not null default now());
insert into public.admin_operations_policy(id) values(true);
create table public.admin_settings_actions(id bigint generated always as identity primary key,actor_id uuid references auth.users(id) on delete set null,kind text not null,summary jsonb not null,created_at timestamptz not null default now());
alter table public.admin_operations_policy enable row level security;
alter table public.admin_settings_actions enable row level security;
revoke all on public.admin_operations_policy,public.admin_settings_actions from public,anon,authenticated;
grant select,update on public.admin_operations_policy to service_role;
grant select,insert on public.admin_settings_actions to service_role;
grant usage,select on sequence public.admin_settings_actions_id_seq to service_role;
create function public.ai_service_available() returns boolean language sql stable security definer set search_path='' as $$ select not ai_paused from public.admin_operations_policy where id; $$;
revoke all on function public.ai_service_available() from public,anon;
grant execute on function public.ai_service_available() to authenticated,service_role;

create function public.admin_update_settings(p_actor uuid,p_kind text,p_payload jsonb,p_version text default null) returns void
language plpgsql security definer set search_path='' as $$
declare summary jsonb; previous jsonb;
begin
 if not exists(select 1 from auth.users where id=p_actor and raw_app_meta_data->>'role'='admin' and deleted_at is null and (banned_until is null or banned_until<=now())) or exists(select 1 from public.account_access where user_id=p_actor and mode='account') then raise exception 'Admin required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('admin-settings',0));
 if p_kind='operations' then
  select to_jsonb(p) into previous from public.admin_operations_policy p where id;
  update public.admin_operations_policy set ai_paused=(p_payload->>'ai_paused')::boolean,error_percent=(p_payload->>'error_percent')::integer,capacity_percent=(p_payload->>'capacity_percent')::integer,updated_at=now() where id and updated_at=p_version::timestamptz;
  if not found then raise exception 'Conflict' using errcode='40001'; end if;
  summary:=jsonb_build_object('before',previous,'after',p_payload);
 elsif p_kind='routing' then
  update public.ai_routing_config set config=p_payload,updated_at=now() where id and updated_at=p_version::timestamptz;
  if not found then raise exception 'Conflict' using errcode='40001'; end if;
  summary:=jsonb_build_object('targets',jsonb_array_length(p_payload->'targets'),'keys',jsonb_array_length(p_payload->'keys'),'groups',jsonb_array_length(p_payload->'groups'));
 elsif p_kind='reset' then
  if (p_payload->>'scope') !~ '^(key|group|target|provider):[a-zA-Z0-9_-]{1,60}$' then raise exception 'Invalid scope' using errcode='22023'; end if;
  delete from public.ai_route_health where scope=p_payload->>'scope';summary:=jsonb_build_object('scope',p_payload->>'scope');
 elsif p_kind='policy' then
  select to_jsonb(p) into previous from public.points_policy p where id;
  update public.points_policy set welcome=(p_payload->>'welcome')::integer,validity_days=(p_payload->>'validity_days')::integer where id;
  summary:=jsonb_build_object('before',previous,'after',jsonb_build_object('welcome',p_payload->'welcome','validity_days',p_payload->'validity_days'));
 elsif p_kind='price' then
  select to_jsonb(p) into previous from public.points_prices p where action=p_payload->>'action';
  update public.points_prices set points=(p_payload->>'points')::integer where action=p_payload->>'action';
  if not found then raise exception 'Unknown action' using errcode='22023'; end if;
  summary:=jsonb_build_object('before',previous,'after',jsonb_build_object('action',p_payload->>'action','points',p_payload->'points'));
 elsif p_kind='pack' then
  select to_jsonb(p) into previous from public.points_packs p where id=p_payload->>'id';
  update public.points_packs set points=(p_payload->>'points')::integer,usd_cents=(p_payload->>'usd_cents')::integer,active=(p_payload->>'active')::boolean where id=p_payload->>'id';
  if not found then raise exception 'Unknown pack' using errcode='22023'; end if;
  summary:=jsonb_build_object('before',previous,'after',jsonb_build_object('id',p_payload->'id','points',p_payload->'points','usd_cents',p_payload->'usd_cents','active',p_payload->'active'));
 else raise exception 'Unknown setting' using errcode='22023'; end if;
 insert into public.admin_settings_actions(actor_id,kind,summary) values(p_actor,p_kind,summary);
end $$;
revoke all on function public.admin_update_settings(uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.admin_update_settings(uuid,text,jsonb,text) to service_role;

create function public.admin_operations_snapshot() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'asOf',now(),
 'policy',(select to_jsonb(p) from public.admin_operations_policy p where id),
 'traffic',(select jsonb_build_object('attempts',count(*),'success',count(*) filter(where outcome='success'),'failed',count(*) filter(where finished_at is not null and outcome not in ('success','cancelled')),'cancelled',count(*) filter(where outcome='cancelled'),'running',count(*) filter(where finished_at is null and lease_until>now()),'interrupted',count(*) filter(where finished_at is null and lease_until<=now())) from public.ai_route_attempts where created_at>now()-interval '15 minutes'),
 'groups',coalesce((select jsonb_agg(jsonb_build_object('id',g->>'id','name',g->>'name','limits',g,'rpm',x.rpm,'rpd',x.rpd,'tpm',x.tpm,'concurrency',x.concurrency)) from public.ai_routing_config c cross join lateral jsonb_array_elements(c.config->'groups') g cross join lateral (select count(*) as rpd,count(*) filter(where created_at>now()-interval '1 minute') as rpm,coalesce(sum(tokens) filter(where created_at>now()-interval '1 minute'),0) as tpm,count(*) filter(where finished_at is null and lease_until>now()) as concurrency from public.ai_route_attempts where created_at>now()-interval '24 hours' and group_ids @> array[g->>'id']) x where c.id),'[]'::jsonb),
 'health',coalesce((select jsonb_agg(to_jsonb(h)) from public.ai_route_health h where blocked_until>now()),'[]'::jsonb),
 'errors',coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc) from (select id,provider,target_id,key_id,outcome,elapsed_ms,created_at from public.ai_route_attempts where created_at>now()-interval '24 hours' and outcome not in ('success','cancelled') order by created_at desc limit 50)e),'[]'::jsonb),
 'overduePrivacy',(select count(*) from public.privacy_requests where kind<>'support' and status<>'completed' and created_at+interval '1 month'<now()),
 'overdueSupport',(select count(*) from public.privacy_requests where kind='support' and status<>'completed' and created_at+interval '7 days'<now()),
 'staleReservations',(select count(*) from public.points_operations where state='reserved' and lease_until<now()),
 'audit',coalesce((select jsonb_agg(to_jsonb(a) order by a.id desc) from (select * from public.admin_settings_actions order by id desc limit 50)a),'[]'::jsonb)
 );
$$;
revoke all on function public.admin_operations_snapshot() from public,anon,authenticated;
grant execute on function public.admin_operations_snapshot() to service_role;
