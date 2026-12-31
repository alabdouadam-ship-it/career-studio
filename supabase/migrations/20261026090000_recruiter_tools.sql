create table public.recruiter_profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 data jsonb not null default '{}'::jsonb, revision integer not null default 1,
 updated_at timestamptz not null default now()
);
alter table public.recruiter_profiles enable row level security;
revoke all on public.recruiter_profiles from public,anon,authenticated;
grant select on public.recruiter_profiles to authenticated;
grant all on public.recruiter_profiles to service_role;
create policy recruiter_profile_own on public.recruiter_profiles for select to authenticated
 using(user_id=auth.uid() and public.my_account_kind()='recruiter' and public.account_is_active());

-- Calendar records remain owned by their account. Enable the same scheduling
-- tools for recruiters without granting access to candidate career tables.
drop policy candidate_space_only on public.calendar_entries;
drop policy candidate_space_only on public.calendar_invitations;
drop policy candidate_space_only on public.calendar_bookings;

alter function public.enforce_account_access() rename to enforce_account_access_before_tools;
revoke all on function public.enforce_account_access_before_tools() from public,anon,authenticated;
create function public.enforce_account_access() returns void language plpgsql stable security definer set search_path='' as $$
declare path text:=coalesce(current_setting('request.path',true),'');
begin
 if public.my_account_kind()='recruiter' and path in ('/recruiter_profiles','/rpc/calendar_owner','/rpc/calendar_update_booking','/calendar_invitations') then
  perform public.enforce_account_access_before_recruiter(); return;
 end if;
 perform public.enforce_account_access_before_tools();
end $$;
revoke all on function public.enforce_account_access() from public;
grant execute on function public.enforce_account_access() to anon,authenticated,service_role;

-- Add a role hint only after the existing public invitation checks succeed.
alter function public.calendar_guest(text,text,jsonb) rename to calendar_guest_before_recruiter_tools;
revoke all on function public.calendar_guest_before_recruiter_tools(text,text,jsonb) from public,anon,authenticated;
create function public.calendar_guest(token_value text,action text default 'read',p jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; owner_kind text; organizer text;
begin
 select k.kind,i.company into owner_kind,organizer from public.calendar_invitations i join public.account_kinds k on k.user_id=i.user_id where i.token=token_value;
 if owner_kind='recruiter' and action='book' then
  p:=p||jsonb_build_object('company',coalesce(nullif(btrim(organizer),''),'Recrutement'));
 end if;
 result:=public.calendar_guest_before_recruiter_tools(token_value,action,p);
 if action='read' and result ? 'invitation' then result:=jsonb_set(result,'{invitation,owner_kind}',to_jsonb(coalesce(owner_kind,'candidate'))); end if;
 return result;
end $$;
revoke all on function public.calendar_guest(text,text,jsonb) from public;
grant execute on function public.calendar_guest(text,text,jsonb) to anon,authenticated;

alter function public.export_my_personal_data() rename to export_my_personal_data_before_tools;
revoke all on function public.export_my_personal_data_before_tools() from public,anon,authenticated;
create function public.export_my_personal_data() returns jsonb language sql security definer set search_path='' as $$
 select public.export_my_personal_data_before_tools()||jsonb_build_object('recruiter_profile',(select data from public.recruiter_profiles where user_id=auth.uid()));
$$;
revoke all on function public.export_my_personal_data() from public,anon;
grant execute on function public.export_my_personal_data() to authenticated;
notify pgrst, 'reload schema';

create table public.recruiter_job_versions(id bigint generated always as identity primary key, user_id uuid not null references auth.users(id) on delete cascade,job_id uuid not null references public.recruiter_jobs(id) on delete cascade,data jsonb not null,created_at timestamptz not null default now());
create table public.recruiter_job_shares(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,job_id uuid not null references public.recruiter_jobs(id) on delete cascade,token text not null unique default replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),snapshot jsonb not null,active boolean not null default true,expires_at timestamptz,revision integer not null default 1,updated_at timestamptz not null default now());
alter table public.recruiter_job_versions enable row level security;
alter table public.recruiter_job_shares enable row level security;
revoke all on public.recruiter_job_versions,public.recruiter_job_shares from public,anon,authenticated;
grant all on public.recruiter_job_versions,public.recruiter_job_shares to service_role;
grant usage,select on sequence public.recruiter_job_versions_id_seq to service_role;
create function public.record_recruiter_job_version() returns trigger language plpgsql security definer set search_path='' as $$ begin
 if tg_op='INSERT' or old.data is distinct from new.data then insert into public.recruiter_job_versions(user_id,job_id,data) values(new.user_id,new.id,new.data); end if;return new;
end $$;
revoke all on function public.record_recruiter_job_version() from public,anon,authenticated;
create trigger recruiter_job_version after insert or update on public.recruiter_jobs for each row execute function public.record_recruiter_job_version();
insert into public.recruiter_job_versions(user_id,job_id,data) select user_id,id,data from public.recruiter_jobs;
create function public.read_shared_job(share_token text) returns jsonb language sql stable security definer set search_path='' as $$
 select s.snapshot from public.recruiter_job_shares s where s.token=share_token and share_token ~ '^[a-f0-9]{64}$' and s.active and (s.expires_at is null or s.expires_at>now())
 and exists(select 1 from auth.users where id=s.user_id and deleted_at is null)
 and not exists(select 1 from public.account_access where user_id=s.user_id and (mode='account' or links_blocked))
 and not exists(select 1 from public.account_deletion_requests where user_id=s.user_id and cancelled_at is null);
$$;
revoke all on function public.read_shared_job(text) from public;
grant execute on function public.read_shared_job(text) to anon,authenticated;
create or replace function public.export_my_personal_data() returns jsonb language sql security definer set search_path='' as $$
 select public.export_my_personal_data_before_tools()||jsonb_build_object('recruiter_profile',(select data from public.recruiter_profiles where user_id=auth.uid()),'recruiter_job_versions',coalesce((select jsonb_agg(to_jsonb(v)) from public.recruiter_job_versions v where user_id=auth.uid()),'[]'::jsonb),'recruiter_job_shares',coalesce((select jsonb_agg(to_jsonb(s)) from public.recruiter_job_shares s where user_id=auth.uid()),'[]'::jsonb));
$$;
notify pgrst, 'reload schema';
