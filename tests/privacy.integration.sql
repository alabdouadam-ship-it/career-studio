\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.voice_usage(user_id,seconds,release_key) values('11111111-1111-4111-8111-111111111111',60,gen_random_uuid()),('22222222-2222-4222-8222-222222222222',120,gen_random_uuid());
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
insert into public.privacy_requests(user_id,kind) values(auth.uid(),'erasure');
do $$
declare data jsonb;
begin
 data:=public.export_my_personal_data();
 assert jsonb_array_length(data->'voice_usage')=1,'Export must isolate owners';
 assert not ((data->'voice_usage'->0) ? 'release_key'),'No quota-release secret in export';
 assert (data->'voice_usage'->0->>'seconds')::int=60;
 assert jsonb_array_length(data->'privacy_requests')=1;
 assert data ? 'points_allocations';
 begin
  insert into public.privacy_requests(user_id,kind) values('22222222-2222-4222-8222-222222222222','access');
  raise exception 'Cross-user request allowed';
 exception when insufficient_privilege then null; end;
 begin
  update public.privacy_requests set status='completed';
  raise exception 'User could complete request';
 exception when insufficient_privilege then null; end;
 begin
  insert into public.privacy_requests(user_id,kind) values(auth.uid(),'erasure');
  raise exception 'Duplicate open request accepted';
 exception when unique_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$ begin assert (select count(*)=0 from public.privacy_requests); end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.export_my_personal_data(); raise exception 'Anonymous export allowed'; exception when insufficient_privilege then null; end;
end $$;
rollback;
