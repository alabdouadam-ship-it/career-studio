alter table public.profile_contact_messages add column read_at timestamptz;
create function public.profile_messages_inbox(who uuid,action text default 'read',p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare off integer:=coalesce((p->>'offset')::integer,0);unread_only boolean:=coalesce((p->>'unread')::boolean,false);target uuid:=(p->>'id')::uuid;
begin
 if not public.recruitment_actor_active(who) then raise insufficient_privilege;end if;
 if off not between 0 and 1000000 then raise exception 'INVALID';end if;
 if action in ('seen','delete') then
  perform 1 from public.profile_contact_messages m join public.member_directory d on d.id=m.profile_id where m.id=target and d.user_id=who for update of m;
  if not found then raise insufficient_privilege;end if;
  if action='seen' then update public.profile_contact_messages set read_at=coalesce(read_at,now()) where id=target;
  else delete from public.profile_contact_messages where id=target;end if;
 elsif action not in ('read','count') then raise exception 'INVALID';end if;
 return jsonb_build_object('unread',(select count(*) from public.profile_contact_messages m join public.member_directory d on d.id=m.profile_id where d.user_id=who and m.read_at is null),
 'total',(select count(*) from public.profile_contact_messages m join public.member_directory d on d.id=m.profile_id where d.user_id=who and (not unread_only or m.read_at is null)),
 'items',case when action='count' then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(r)) from (
 select m.id,m.name,m.company,m.email,m.message,m.kind,m.created_at,m.read_at from public.profile_contact_messages m join public.member_directory d on d.id=m.profile_id
 where d.user_id=who and (not unread_only or m.read_at is null) order by m.created_at desc,m.id limit 20 offset off)r),'[]'::jsonb) end);
end $$;
revoke all on function public.profile_messages_inbox(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.profile_messages_inbox(uuid,text,jsonb) to service_role;
