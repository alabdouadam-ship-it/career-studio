\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
do $$
declare uid uuid:='11111111-1111-4111-8111-111111111111'; other uuid:='22222222-2222-4222-8222-222222222222';
  operation uuid:=gen_random_uuid(); second uuid:=gen_random_uuid(); receipt jsonb; snapshot jsonb; amount integer; expected_welcome integer;
begin
  select case when promo_enabled and promo_claimed < promo_limit and promo_welcome > 0 then promo_welcome else welcome end
    into expected_welcome from public.points_policy where id;
  perform public.points_initialize(uid);
  perform public.points_initialize(uid);
  select sum(original) into amount from public.points_lots where user_id=uid;
  assert amount=expected_welcome, 'Welcome must be granted once';
  -- An old ten-point lot + a new two-hundred-point lot.
  update public.points_lots set remaining=10,expires_at=now()+interval '10 days' where user_id=uid;
  perform public.points_grant(uid,200,'test pack','test:pack');
  perform public.points_grant(uid,200,'test pack','test:pack');
  update public.points_prices set points=15 where action='rewrite_cv';
  receipt:=public.points_reserve(uid,operation,'rewrite_cv','hash',15);
  select remaining into amount from public.points_lots where user_id=uid and source in ('welcome','welcome_promo');
  assert amount=0, 'Old points must be spent first';
  select remaining into amount from public.points_lots where reference='test:pack';
  assert amount=195, 'Only five new points must be reserved';
  begin
    perform public.points_reserve(uid,operation,'rewrite_cv','hash',15);
    raise exception 'A running operation was started twice';
  exception when sqlstate 'P0002' then null; end;
  perform public.points_finish(uid,operation,(receipt->>'claim')::uuid,true,'{"text":"CV"}');
  receipt:=public.points_reserve(uid,operation,'rewrite_cv','hash',15);
  assert receipt->>'state'='succeeded' and receipt->'result'->>'text'='CV','Retry must retrieve its result';
  snapshot:=public.points_wallet(uid);
  assert (snapshot->>'balance')::integer=195,'Retry must not charge again';
  begin
    perform public.points_reserve(other,operation,'rewrite_cv','hash',15);
    raise exception 'Other user accessed operation';
  exception when raise_exception then
    if sqlerrm<>'Operation conflict' then raise; end if;
  end;
  begin
    perform public.points_reserve(uid,second,'rewrite_cv','hash2',1);
    raise exception 'Client changed price';
  exception when sqlstate 'P0003' then null; end;
  receipt:=public.points_reserve(uid,second,'rewrite_cv','hash2',15);
  perform public.points_finish(uid,second,(receipt->>'claim')::uuid,false);
  snapshot:=public.points_wallet(uid);
  assert (snapshot->>'balance')::integer=195,'Failed generation must release points';
  receipt:=public.points_reserve(uid,second,'rewrite_cv','hash2',15);
  -- Release after expiry must not resurrect points.
  update public.points_lots set expires_at=now()-interval '1 second' where user_id=uid;
  perform public.points_finish(uid,second,(receipt->>'claim')::uuid,false);
  snapshot:=public.points_wallet(uid);
  assert (snapshot->>'balance')::integer=0,'Expired points resurrected';
  assert jsonb_array_length(snapshot->'history')>=4,'History lost';
  begin
    perform public.points_reserve(uid,gen_random_uuid(),'rewrite_cv','new',15);
    raise exception 'Overdraft allowed';
  exception when sqlstate 'P0004' then null; end;
  -- Abandoned leases are returned on the next wallet read.
  perform public.points_grant(uid,20,'new test pack','test:second-pack');
  receipt:=public.points_reserve(uid,gen_random_uuid(),'rewrite_cv','stale',15);
  update public.points_operations set lease_until=now()-interval '1 second' where user_id=uid and state='reserved';
  snapshot:=public.points_wallet(uid);
  assert (snapshot->>'balance')::integer=20 and (snapshot->>'reserved')::integer=0,'Stale reservation retained';
  -- A stale worker cannot deliver a charge-free result after its lease was released.
  begin
    perform public.points_finish(uid,(select id from public.points_operations where request_hash='stale'),(receipt->>'claim')::uuid,true,'{"text":"late"}');
    raise exception 'Stale worker accepted';
  exception when raise_exception then if sqlerrm<>'Operation no longer active' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.points_clear_results();
  assert not exists(select 1 from public.points_operations where user_id=uid and result is not null),'Clear retained private output';
  snapshot:=public.points_wallet(uid);
  assert (snapshot->>'balance')::integer=20,'Clearing data erased points';
  begin
    perform public.points_reserve(uid,operation,'rewrite_cv','hash',15);
    raise exception 'Deleted result returned';
  exception when sqlstate 'P0005' then null; end;
end $$;
set local role authenticated;
do $$ begin
  begin perform public.points_initialize('11111111-1111-4111-8111-111111111111');raise exception 'Public RPC permitted';exception when insufficient_privilege then null;end;
  begin update public.points_lots set remaining=100;raise exception 'Client write permitted';exception when insufficient_privilege then null;end;
  begin perform * from public.points_operations;raise exception 'Private results readable';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
