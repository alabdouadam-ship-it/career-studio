-- Private by default; existing memberships never require a whitelist entry.
create table public.registration_settings (
 id boolean primary key default true check(id),
 public_open boolean not null default false,
 updated_at timestamptz not null default now()
);
insert into public.registration_settings(id) values(true);
alter table public.registration_settings enable row level security;
revoke all on public.registration_settings from public,anon,authenticated;
grant select,update on public.registration_settings to service_role;
create function public.registration_is_open() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select public_open from public.registration_settings where id),false)
$$;
revoke all on function public.registration_is_open() from public;
grant execute on function public.registration_is_open() to anon,authenticated,service_role;
create or replace function public.require_private_signup_invitation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from auth.users u where u.id=new.user_id and u.email_confirmed_at is not null and u.deleted_at is null
 and (public.registration_is_open() or exists(select 1 from public.private_signup_invitations i where i.email=lower(trim(u.email)) and i.kind=new.kind)))
 then raise exception 'Registration is invitation-only' using errcode='42501'; end if;
 return new;
end $$;
-- Only actual workspace members count as existing users, not refused OAuth identities.
create function public.admin_registration_directory(p_search text default '', p_page integer default 1)
returns jsonb language sql stable security definer set search_path='' as $$
 with entries as (
 select lower(trim(u.email)) email,k.kind,true registered,u.created_at
 from public.account_kinds k join auth.users u on u.id=k.user_id where u.deleted_at is null and u.email is not null
 union all
 select i.email,i.kind,false,i.created_at from public.private_signup_invitations i
 where not exists(select 1 from public.account_kinds k join auth.users u on u.id=k.user_id where u.deleted_at is null and lower(trim(u.email))=i.email)
 ), filtered as (select * from entries where strpos(email,lower(trim(p_search)))>0),
 page as (select * from filtered order by registered,email limit 25 offset (greatest(1,p_page)-1)*25)
 select jsonb_build_object('open',public.registration_is_open(),'total',(select count(*) from filtered),'entries',coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]'::jsonb))
$$;
revoke all on function public.admin_registration_directory(text,integer) from public,anon,authenticated;
grant execute on function public.admin_registration_directory(text,integer) to service_role;
notify pgrst,'reload schema';
