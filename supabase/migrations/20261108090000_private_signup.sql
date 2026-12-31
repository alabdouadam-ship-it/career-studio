-- New workspace enrollment is invitation-only. Existing memberships are untouched.
create table public.private_signup_invitations (
 email text primary key check(email=lower(trim(email)) and position('@' in email)>1),
 kind text not null default 'candidate' check(kind in ('candidate','recruiter')),
 created_at timestamptz not null default now()
);
alter table public.private_signup_invitations enable row level security;
revoke all on public.private_signup_invitations from public,anon,authenticated;
grant select,insert,update,delete on public.private_signup_invitations to service_role;

-- Protect direct RPC enrollment as well as the OAuth callback.
create function public.require_private_signup_invitation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.private_signup_invitations i
   join auth.users u on u.id=new.user_id and lower(trim(u.email))=i.email
   where i.kind=new.kind and u.email_confirmed_at is not null and u.deleted_at is null)
 then raise exception 'Registration is invitation-only' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function public.require_private_signup_invitation() from public,anon,authenticated;
create trigger private_signup_guard before insert on public.account_kinds
 for each row execute function public.require_private_signup_invitation();
notify pgrst,'reload schema';
