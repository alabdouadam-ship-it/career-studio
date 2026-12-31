alter table public.calendar_invitations add column profile_source uuid references public.member_directory(id) on delete set null;
create table public.profile_contact_settings (
 profile_id uuid primary key references public.member_directory(id) on delete cascade,
 enabled boolean not null default false,
 invitation_id uuid references public.calendar_invitations(id) on delete set null
);
create table public.profile_contact_messages (
 id uuid primary key default gen_random_uuid(),
 profile_id uuid not null references public.member_directory(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 200),
 company text not null default '' check(length(company)<=200),
 email text not null check(length(email)<=320 and email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
 message text not null check(length(message)<=4000),
 kind text not null check(kind in ('message','booking')),
 created_at timestamptz not null default now()
);
create index profile_messages_date on public.profile_contact_messages(profile_id,created_at desc);
-- Rate counters remain independent of inbox deletion, contain no email or IP.
create table public.profile_contact_limits(profile_id uuid references public.member_directory(id) on delete cascade,day date,sender text,count integer not null,primary key(profile_id,day,sender));
alter table public.profile_contact_settings enable row level security;
alter table public.profile_contact_messages enable row level security;
alter table public.profile_contact_limits enable row level security;
revoke all on public.profile_contact_settings,public.profile_contact_messages,public.profile_contact_limits from public,anon,authenticated;

create function public.profile_contact_owner(who uuid,action text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.member_directory; inv uuid; result jsonb; off integer:=coalesce((p->>'offset')::integer,0);
begin
 if not public.recruitment_actor_active(who) then raise insufficient_privilege;end if;
 select * into d from public.member_directory where id=(p->>'profile')::uuid and user_id=who and kind='profile' for update;
 if not found then raise insufficient_privilege;end if;
 if action='save' then
  inv:=(p->>'invitation')::uuid;
  if inv is not null and not exists(select 1 from public.calendar_invitations where id=inv and user_id=who and active and (expires_at is null or expires_at>now())) then raise exception 'INVALID_INVITATION';end if;
  insert into public.profile_contact_settings(profile_id,enabled,invitation_id) values(d.id,(p->>'enabled')::boolean,inv) on conflict(profile_id) do update set enabled=excluded.enabled,invitation_id=excluded.invitation_id;
 elsif action='delete' then
  delete from public.profile_contact_messages where profile_id=d.id and id=(p->>'id')::uuid;
 elsif action<>'read' then raise exception 'INVALID';end if;
 if off not between 0 and 1000000 then raise exception 'INVALID';end if;
 select jsonb_build_object('enabled',coalesce((select enabled from public.profile_contact_settings where profile_id=d.id),false),
 'invitation',(select invitation_id from public.profile_contact_settings where profile_id=d.id),
 'total',(select count(*) from public.profile_contact_messages where profile_id=d.id),
 'messages',coalesce((select jsonb_agg(to_jsonb(m)) from(select id,name,company,email,message,kind,created_at from public.profile_contact_messages where profile_id=d.id order by created_at desc,id limit 20 offset off)m),'[]'::jsonb),
 'invitations',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',label)) from public.calendar_invitations where user_id=who and profile_source is null and active and (expires_at is null or expires_at>now())),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function public.profile_contact_owner(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.profile_contact_owner(uuid,text,jsonb) to service_role;

create function public.profile_contact_submit(token_value text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.member_directory;s public.profile_contact_settings;i public.calendar_invitations;new_token text;sender_hash text;today date:=(now() at time zone 'UTC')::date;
begin
 select * into d from public.member_directory where share_token=token_value and kind='profile' and active and external_enabled for update;
 if not found or not public.recruitment_actor_active(d.user_id) then raise exception 'UNAVAILABLE';end if;
 select * into s from public.profile_contact_settings where profile_id=d.id;
 if p->>'consent' is distinct from 'true' or p->>'action' not in ('message','booking') or length(trim(coalesce(p->>'name',''))) not between 1 and 200 or length(coalesce(p->>'company',''))>200 or length(coalesce(p->>'message',''))>4000 or length(coalesce(p->>'email',''))>320 or coalesce(p->>'email','') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'INVALID';end if;
 if p->>'action'='message' and (not coalesce(s.enabled,false) or length(trim(coalesce(p->>'message','')))=0) then raise exception 'UNAVAILABLE';end if;
 if p->>'action'='booking' then
  select * into i from public.calendar_invitations where id=s.invitation_id and user_id=d.user_id and active and (expires_at is null or expires_at>now());
  if not found or length(trim(coalesce(p->>'company','')))=0 then raise exception 'UNAVAILABLE';end if;
 end if;
 sender_hash:=encode(extensions.digest(lower(trim(p->>'email')),'sha256'),'hex');
 delete from public.profile_contact_limits where profile_id=d.id and day<today;
 if coalesce((select count from public.profile_contact_limits where profile_id=d.id and day=today and profile_contact_limits.sender=sender_hash),0)>=3 or coalesce((select sum(count) from public.profile_contact_limits where profile_id=d.id and day=today),0)>=50 then raise exception 'RATE_LIMIT';end if;
 insert into public.profile_contact_limits values(d.id,today,sender_hash,1) on conflict(profile_id,day,sender) do update set count=profile_contact_limits.count+1;
 if p->>'action'='booking' then
  insert into public.calendar_invitations(user_id,label,company,expires_at,total_limit,active_limit,approval,cutoff_hours,slot_ids,profile_source)
  values(d.user_id,trim(p->>'name'),trim(p->>'company'),least(coalesce(i.expires_at,now()+interval '7 days'),now()+interval '7 days'),1,1,i.approval,i.cutoff_hours,i.slot_ids,d.id) returning token into new_token;
 end if;
 insert into public.profile_contact_messages(profile_id,name,company,email,message,kind) values(d.id,trim(p->>'name'),coalesce(p->>'company',''),lower(trim(p->>'email')),coalesce(p->>'message',''),p->>'action');
 return jsonb_build_object('ok',true,'bookingToken',new_token);
end $$;
revoke all on function public.profile_contact_submit(text,jsonb) from public,anon,authenticated;
grant execute on function public.profile_contact_submit(text,jsonb) to service_role;

alter function public.read_public_publication(text) rename to read_public_publication_before_contact;
revoke all on function public.read_public_publication_before_contact(text) from public,anon,authenticated,service_role;
create function public.read_public_publication(share_token text) returns jsonb language sql stable security definer set search_path='' as $$
 select public.read_public_publication_before_contact($1)||jsonb_build_object('contact',jsonb_build_object('enabled',coalesce(s.enabled,false),'booking',exists(select 1 from public.calendar_invitations i where i.id=s.invitation_id and i.user_id=d.user_id and i.active and (i.expires_at is null or i.expires_at>now()))))
 from public.member_directory d left join public.profile_contact_settings s on s.profile_id=d.id where d.share_token=$1;
$$;
revoke all on function public.read_public_publication(text) from public,anon,authenticated;
grant execute on function public.read_public_publication(text) to service_role;

alter function public.export_my_personal_data() rename to export_my_personal_data_before_profile_contact;
revoke all on function public.export_my_personal_data_before_profile_contact() from public,anon,authenticated;
create function public.export_my_personal_data() returns jsonb language sql security definer set search_path='' as $$
 select public.export_my_personal_data_before_profile_contact()||jsonb_build_object('profile_messages',coalesce((select jsonb_agg(to_jsonb(m)) from public.profile_contact_messages m join public.member_directory d on d.id=m.profile_id where d.user_id=auth.uid()),'[]'::jsonb));
$$;
revoke all on function public.export_my_personal_data() from public,anon;
grant execute on function public.export_my_personal_data() to authenticated;
