-- Points are monetary entitlements: only the trusted server can mutate them.
create table public.points_policy (
  id boolean primary key default true check(id),
  welcome integer not null default 100 check(welcome between 0 and 100000),
  validity_days integer not null default 90 check(validity_days between 1 and 3650)
);
insert into public.points_policy(id) values(true);
create table public.points_prices (
  action text primary key,
  points integer not null check(points between 0 and 100000)
);
insert into public.points_prices values
 ('analyze_job',10),('rewrite_cv',10),('generate_letter',10),('extract_profile',10),
 ('prepare_interview',10),('structure_experience',5),('regenerate_experience',3),
 ('review_experience',3),('contextualize_transcript',2),('transcribe',5);
create table public.points_packs (
  id text primary key, points integer not null check(points>0),
  usd_cents integer not null check(usd_cents>0), active boolean not null default true
);
insert into public.points_packs values ('small',200,500,true),('medium',500,1000,true),('large',1100,2000,true);
create table public.points_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(), welcome_seen boolean not null default false
);
create table public.points_lots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.points_accounts(user_id) on delete cascade,
  source text not null, original integer not null check(original>0),
  remaining integer not null check(remaining>=0 and remaining<=original),
  created_at timestamptz not null default now(), expires_at timestamptz not null,
  reference text not null unique
);
create index on public.points_lots(user_id,expires_at);
create table public.points_operations (
  id uuid primary key, user_id uuid not null references public.points_accounts(user_id) on delete cascade,
  action text not null references public.points_prices(action), request_hash text not null,
  price integer not null check(price>=0), state text not null check(state in ('reserved','succeeded','failed')),
  result jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  lease_until timestamptz not null default now()+interval '30 minutes',
  claim uuid not null default gen_random_uuid()
);
create index on public.points_operations(user_id,created_at desc);
create table public.points_allocations (
  operation_id uuid not null references public.points_operations(id) on delete cascade,
  lot_id uuid not null references public.points_lots(id) on delete cascade,
  points integer not null check(points>0), primary key(operation_id,lot_id)
);
create table public.points_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.points_accounts(user_id) on delete cascade,
  kind text not null, amount integer not null, description text not null,
  operation_id uuid references public.points_operations(id) on delete cascade,
  lot_id uuid references public.points_lots(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.points_ledger(user_id,id desc);

-- Idempotent welcome grant, including existing users on their first wallet visit.
create function public.points_initialize(p_user uuid) returns void
language plpgsql security definer set search_path='' as $$
declare policy public.points_policy; lot uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('points:'||p_user::text,0));
  insert into public.points_accounts(user_id) values(p_user) on conflict do nothing;
  if not found then return; end if;
  select * into strict policy from public.points_policy where id;
  if policy.welcome>0 then
    insert into public.points_lots(user_id,source,original,remaining,expires_at,reference)
    values(p_user,'welcome',policy.welcome,policy.welcome,now()+make_interval(days=>policy.validity_days),'welcome:'||p_user)
    returning id into lot;
    insert into public.points_ledger(user_id,kind,amount,description,lot_id)
    values(p_user,'grant',policy.welcome,'welcome',lot);
  end if;
end $$;

create function public.points_finish(p_user uuid,p_id uuid,p_claim uuid,p_success boolean,p_result jsonb default null) returns void
language plpgsql security definer set search_path='' as $$
declare op public.points_operations; allocation record;
begin
  perform pg_advisory_xact_lock(hashtextextended('points:'||p_user::text,0));
  select * into op from public.points_operations where id=p_id and user_id=p_user for update;
  if not found or op.claim<>p_claim then raise exception 'Invalid operation claim'; end if;
  if op.state='succeeded' then return; end if;
  if op.state<>'reserved' then
    if p_success then raise exception 'Operation no longer active'; end if;
    return;
  end if;
  if p_success then
    if p_result is null then raise exception 'A recoverable result is required'; end if;
    update public.points_operations set state='succeeded',result=p_result,updated_at=now() where id=p_id;
    insert into public.points_ledger(user_id,kind,amount,description,operation_id)
    values(p_user,'consumption',-op.price,op.action,p_id);
  else
    for allocation in select a.*,l.expires_at from public.points_allocations a join public.points_lots l on l.id=a.lot_id where a.operation_id=p_id loop
      if allocation.expires_at>now() then
        update public.points_lots set remaining=remaining+allocation.points where id=allocation.lot_id;
      else
        insert into public.points_ledger(user_id,kind,amount,description,operation_id,lot_id)
        values(p_user,'expiration',-allocation.points,'expiration',p_id,allocation.lot_id);
      end if;
    end loop;
    update public.points_operations set state='failed',updated_at=now() where id=p_id;
    insert into public.points_ledger(user_id,kind,amount,description,operation_id)
    values(p_user,'released',0,op.action,p_id);
    delete from public.points_allocations where operation_id=p_id;
  end if;
end $$;

create function public.points_sweep(p_user uuid) returns void
language plpgsql security definer set search_path='' as $$
declare item record;
begin
  perform public.points_initialize(p_user);
  for item in select id,claim from public.points_operations where user_id=p_user and state='reserved' and lease_until<now() loop
    perform public.points_finish(p_user,item.id,item.claim,false,null);
  end loop;
  for item in select id,remaining from public.points_lots where user_id=p_user and expires_at<=now() and remaining>0 for update loop
    insert into public.points_ledger(user_id,kind,amount,description,lot_id)
    values(p_user,'expiration',-item.remaining,'expiration',item.id);
    update public.points_lots set remaining=0 where id=item.id;
  end loop;
end $$;

create function public.points_reserve(p_user uuid,p_id uuid,p_action text,p_hash text,p_price integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare op public.points_operations; price integer; needed integer; amount integer; lot record; token uuid;
begin
  perform public.points_sweep(p_user);
  select * into op from public.points_operations where id=p_id;
  if found then
    if op.user_id<>p_user or op.action<>p_action or op.request_hash<>p_hash then raise exception 'Operation conflict'; end if;
    if op.state='succeeded' then
      if op.result is null then raise exception 'Result deleted' using errcode='P0005'; end if;
      return jsonb_build_object('state','succeeded','result',op.result);
    end if;
    if op.state='reserved' then raise exception 'Operation already running' using errcode='P0002'; end if;
    price:=op.price;
  else
    select points into strict price from public.points_prices where action=p_action;
  end if;
  if price<>p_price then raise exception 'Price changed' using errcode='P0003'; end if;
  if (select coalesce(sum(remaining),0) from public.points_lots where user_id=p_user and expires_at>now())<price then
    raise exception 'Insufficient points' using errcode='P0004';
  end if;
  token:=gen_random_uuid();
  insert into public.points_operations(id,user_id,action,request_hash,price,state,claim)
  values(p_id,p_user,p_action,p_hash,price,'reserved',token)
  on conflict(id) do update set state='reserved',claim=token,lease_until=now()+interval '30 minutes',updated_at=now();
  needed:=price;
  for lot in select * from public.points_lots where user_id=p_user and expires_at>now() and remaining>0 order by expires_at,created_at,id for update loop
    exit when needed=0;
    amount:=least(needed,lot.remaining);
    update public.points_lots set remaining=remaining-amount where id=lot.id;
    insert into public.points_allocations values(p_id,lot.id,amount);
    needed:=needed-amount;
  end loop;
  return jsonb_build_object('state','reserved','claim',token);
end $$;

create function public.points_wallet(p_user uuid,p_before bigint default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform public.points_sweep(p_user);
  return jsonb_build_object(
    'balance',(select coalesce(sum(remaining),0) from public.points_lots where user_id=p_user and expires_at>now()),
    'reserved',(select coalesce(sum(price),0) from public.points_operations where user_id=p_user and state='reserved'),
    'welcomeSeen',(select welcome_seen from public.points_accounts where user_id=p_user),
    'welcomePoints',(select coalesce(sum(original),0) from public.points_lots where user_id=p_user and source='welcome'),
    'lots',coalesce((select jsonb_agg(x order by x.expires_at) from (select id,source,original,remaining,created_at,expires_at from public.points_lots where user_id=p_user and expires_at>now() and remaining>0) x),'[]'::jsonb),
    'history',coalesce((select jsonb_agg(x order by x.id desc) from (select * from public.points_ledger where user_id=p_user and (p_before is null or id<p_before) order by id desc limit 50) x),'[]'::jsonb),
    'prices',(select jsonb_object_agg(action,points) from public.points_prices),
    'packs',(select jsonb_agg(x order by x.points) from (select * from public.points_packs where active) x),
    'policy',(select to_jsonb(p) from public.points_policy p where id)
  );
end $$;

create function public.points_grant(p_user uuid,p_amount integer,p_reason text,p_reference text) returns void
language plpgsql security definer set search_path='' as $$
declare lot uuid; days integer;
begin
  if p_amount not between 1 and 100000 or length(trim(p_reason)) not between 3 and 500 then raise exception 'Invalid grant'; end if;
  perform public.points_initialize(p_user);
  select validity_days into strict days from public.points_policy where id;
  insert into public.points_lots(user_id,source,original,remaining,expires_at,reference)
  values(p_user,'manual',p_amount,p_amount,now()+make_interval(days=>days),p_reference)
  on conflict(reference) do nothing returning id into lot;
  if lot is not null then
    insert into public.points_ledger(user_id,kind,amount,description,lot_id) values(p_user,'grant',p_amount,p_reason,lot);
  end if;
end $$;

-- RLS is enabled even though all access goes through authenticated server routes.
alter table public.points_policy enable row level security;
alter table public.points_prices enable row level security;
alter table public.points_packs enable row level security;
alter table public.points_accounts enable row level security;
alter table public.points_lots enable row level security;
alter table public.points_operations enable row level security;
alter table public.points_allocations enable row level security;
alter table public.points_ledger enable row level security;
revoke all on public.points_policy,public.points_prices,public.points_packs,public.points_accounts,public.points_lots,public.points_operations,public.points_allocations,public.points_ledger from anon,authenticated;
grant all on public.points_policy,public.points_prices,public.points_packs,public.points_accounts,public.points_lots,public.points_operations,public.points_allocations,public.points_ledger to service_role;
grant usage,select on sequence public.points_ledger_id_seq to service_role;
revoke all on function public.points_initialize(uuid),public.points_finish(uuid,uuid,uuid,boolean,jsonb),public.points_sweep(uuid),public.points_reserve(uuid,uuid,text,text,integer),public.points_wallet(uuid,bigint),public.points_grant(uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.points_initialize(uuid),public.points_finish(uuid,uuid,uuid,boolean,jsonb),public.points_sweep(uuid),public.points_reserve(uuid,uuid,text,text,integer),public.points_wallet(uuid,bigint),public.points_grant(uuid,integer,text,text) to service_role;

-- Clearing career data erases private AI output, not entitlements or history.
create function public.points_clear_results() returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); op record;
begin
  if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('points:'||uid::text,0));
  for op in select id,claim from public.points_operations where user_id=uid and state='reserved' loop
    perform public.points_finish(uid,op.id,op.claim,false,null);
  end loop;
  update public.points_operations set result=null where user_id=uid;
end $$;
revoke all on function public.points_clear_results() from public,anon;
grant execute on function public.points_clear_results() to authenticated;

create or replace function public.clear_career_data() returns void
language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
  perform public.points_clear_results();
  perform public.clear_calendar_data();
  delete from public.shared_cvs where user_id=uid;
  delete from public.profile_cleanup_dismissals where user_id=uid;
  delete from public.applications where user_id=uid;
  delete from public.experience_skills where user_id=uid;
  delete from public.experiences where user_id=uid;
  delete from public.education where user_id=uid;
  delete from public.skills where user_id=uid;
  delete from public.credentials where user_id=uid;
  delete from public.hobbies where user_id=uid;
  delete from public.cv_imports where user_id=uid;
  update public.career_profiles set name='',title='',email='',phone='',location='',website='',linkedin='',summary='' where user_id=uid;
  delete from public.document_versions where user_id=uid;
end $$;
revoke all on function public.clear_career_data() from public,anon;
grant execute on function public.clear_career_data() to authenticated;
