\set ON_ERROR_STOP on
begin;
do $$
declare options jsonb:='[
 {"id":"primary:a","keyId":"a","targetId":"primary","provider":"gemini","groupIds":["shared"],"priority":0,"weight":1,"tokens":10,"leaseSeconds":60},
 {"id":"primary:b","keyId":"b","targetId":"primary","provider":"gemini","groupIds":["shared"],"priority":0,"weight":1,"tokens":10,"leaseSeconds":60},
 {"id":"backup:c","keyId":"c","targetId":"backup","provider":"openai","groupIds":["backup"],"priority":1,"weight":1,"tokens":10,"leaseSeconds":60}
 ]';
 limits jsonb:='[{"id":"shared","rpm":100,"rpd":200,"tpm":1000,"concurrency":2},{"id":"backup","rpm":100,"rpd":200,"tpm":1000,"concurrency":1}]';
 first_claim jsonb; second_claim jsonb; third_claim jsonb; next_claim jsonb; accepted integer:=0;
begin
 first_claim:=public.ai_route_claim(options,limits);
 second_claim:=public.ai_route_claim(options,limits);
 assert first_claim->>'candidate'='primary:a','First key was not selected';
 assert second_claim->>'candidate'='primary:b','Load was not distributed';
 third_claim:=public.ai_route_claim(options,limits);
 assert third_claim->>'candidate'='backup:c','Shared concurrency limit bypassed';
 assert public.ai_route_claim(options,limits) is null,'All slots must be full';
 perform public.ai_route_finish((first_claim->>'lease')::uuid,'busy',25,array['group:shared'],60);
 assert public.ai_route_claim(options,limits) is null,'Quota cooldown bypassed by sibling key';
 delete from public.ai_route_health;
 perform public.ai_route_finish((second_claim->>'lease')::uuid,'success',50);
 perform public.ai_route_finish((third_claim->>'lease')::uuid,'success',50);
 limits:='[{"id":"shared","rpm":2,"rpd":200,"tpm":1000,"concurrency":20},{"id":"backup","rpm":100,"rpd":200,"tpm":1000,"concurrency":20}]';
 next_claim:=public.ai_route_claim(options,limits);
 assert next_claim->>'candidate'='backup:c','Failed attempts must still count against RPM';
 -- A burst of 100 accepted/rejected requests with at most ten active slots.
 delete from public.ai_route_attempts;
 options:='[{"id":"primary:a","keyId":"a","targetId":"primary","provider":"gemini","groupIds":["shared"],"priority":0,"weight":1,"tokens":10,"leaseSeconds":60},{"id":"primary:b","keyId":"b","targetId":"primary","provider":"gemini","groupIds":["shared"],"priority":0,"weight":1,"tokens":10,"leaseSeconds":60}]';
 limits:='[{"id":"shared","rpm":100,"rpd":200,"tpm":1000,"concurrency":10}]';
 for n in 1..100 loop if public.ai_route_claim(options,limits) is not null then accepted:=accepted+1;end if;end loop;
 assert accepted=10,'Burst exceeded shared capacity';
 assert (select count(*) from public.ai_route_attempts where key_id='a')=5,'Distribution is not balanced';
 update public.ai_route_attempts set lease_until=now()-interval '1 second';
 assert public.ai_route_claim(options,limits) is not null,'Abandoned lease retained capacity';
end $$;
set local role authenticated;
do $$ begin
 begin perform public.ai_route_claim('[]','[]');raise exception 'Client routing mutation allowed';exception when insufficient_privilege then null;end;
 begin perform * from public.ai_routing_config;raise exception 'Configuration readable';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
