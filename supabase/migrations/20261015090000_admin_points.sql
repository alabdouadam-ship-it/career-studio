create table public.admin_point_actions (
 id uuid primary key,
 actor_id uuid references auth.users(id) on delete set null,
 user_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('grant','refund')),
 operation_id uuid references public.points_operations(id) on delete cascade,
 amount integer not null check(amount>0),
 validity_days integer not null check(validity_days between 1 and 3650),
 reason text not null check(char_length(btrim(reason)) between 3 and 500),
 lot_id uuid not null references public.points_lots(id) on delete cascade,
 created_at timestamptz not null default now()
);
create unique index admin_point_refund_once on public.admin_point_actions(operation_id) where kind='refund';
create index admin_point_actions_user on public.admin_point_actions(user_id,created_at desc);
alter table public.admin_point_actions enable row level security;
revoke all on public.admin_point_actions from public,anon,authenticated;
grant select,insert on public.admin_point_actions to service_role;

create function public.admin_adjust_points(p_id uuid,p_actor uuid,p_user uuid,p_kind text,p_amount integer,p_days integer,p_reason text,p_operation uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.admin_point_actions; amount integer; lot uuid; expiry timestamptz;
begin
 if not exists(select 1 from auth.users where id=p_actor and raw_app_meta_data->>'role'='admin' and deleted_at is null and (banned_until is null or banned_until<=now())) then
  raise exception 'Admin required' using errcode='42501';
 end if;
 if p_id is null or p_user is null or p_kind is null or p_kind not in ('grant','refund') or p_days is null or p_days not between 1 and 3650 or p_reason is null or char_length(btrim(p_reason)) not between 3 and 500
 or (p_kind='grant' and (p_amount is null or p_amount not between 1 and 100000 or p_operation is not null))
 or (p_kind='refund' and (p_operation is null or p_amount is not null)) then
  raise exception 'Invalid action' using errcode='22023';
 end if;
 -- Same locks as the wallet: concurrent spending and refunds remain atomic.
 perform pg_advisory_xact_lock(hashtextextended('admin-points:'||p_id::text,0));
 perform pg_advisory_xact_lock(hashtextextended('points:'||p_user::text,0));
 select * into old from public.admin_point_actions where id=p_id;
 if found then
  if old.actor_id is distinct from p_actor or old.user_id<>p_user or old.kind<>p_kind or old.validity_days<>p_days or old.reason<>btrim(p_reason) or old.operation_id is distinct from p_operation or (p_kind='grant' and old.amount<>p_amount) then
   raise exception 'Request reused with different inputs' using errcode='22023';
  end if;
  return jsonb_build_object('id',old.id,'amount',old.amount,'replayed',true);
 end if;
 if not exists(select 1 from auth.users where id=p_user and deleted_at is null) then raise exception 'Account missing' using errcode='P0002'; end if;
 if p_kind='refund' then
  select price into amount from public.points_operations where id=p_operation and user_id=p_user and state='succeeded';
  if amount is null or amount<=0 then raise exception 'Not refundable' using errcode='22023'; end if;
  if exists(select 1 from public.admin_point_actions where operation_id=p_operation and kind='refund') then raise exception 'Already refunded' using errcode='23505'; end if;
 else amount:=p_amount; end if;
 perform public.points_initialize(p_user);
 expiry:=now()+make_interval(days=>p_days);
 insert into public.points_lots(user_id,source,original,remaining,expires_at,reference)
 values(p_user,case when p_kind='refund' then 'refund' else 'manual' end,amount,amount,expiry,'admin-action:'||p_id::text) returning id into lot;
 insert into public.points_ledger(user_id,kind,amount,description,operation_id,lot_id)
 values(p_user,case when p_kind='refund' then 'refund' else 'grant' end,amount,btrim(p_reason),p_operation,lot);
 insert into public.admin_point_actions(id,actor_id,user_id,kind,operation_id,amount,validity_days,reason,lot_id)
 values(p_id,p_actor,p_user,p_kind,p_operation,amount,p_days,btrim(p_reason),lot);
 return jsonb_build_object('id',p_id,'amount',amount,'expiresAt',expiry,'replayed',false);
end $$;
revoke all on function public.admin_adjust_points(uuid,uuid,uuid,text,integer,integer,text,uuid) from public,anon,authenticated;
grant execute on function public.admin_adjust_points(uuid,uuid,uuid,text,integer,integer,text,uuid) to service_role;
