-- Dormant until BOTH the server flag and this database switch are enabled.
create table public.purge_policy(id boolean primary key default true check(id),enabled boolean not null default false);
insert into public.purge_policy default values;
create table public.purge_jobs(
 user_id uuid primary key, -- deliberately survives Auth deletion; erased after 3 months
 state text not null check(state in ('running','failed','completed')),
 claim uuid not null, lease_until timestamptz not null,
 attempts integer not null default 1, started_at timestamptz not null default now(),
 completed_at timestamptz, expires_at timestamptz,
 error_code text check(error_code in ('auth_delete_failed','verification_failed')),
 points_summary jsonb
);
alter table public.purge_policy enable row level security;
alter table public.purge_jobs enable row level security;
revoke all on public.purge_policy,public.purge_jobs from public,anon,authenticated;
grant select on public.purge_policy,public.purge_jobs to service_role;

-- Same lock as request/cancel. Once started, retries may resume but cancellation
-- cannot race the external Auth API. A failed job stays visibly blocked.
alter function public.change_my_account_deletion(text,integer) rename to change_my_account_deletion_before_engine;
revoke all on function public.change_my_account_deletion_before_engine(text,integer) from public,anon,authenticated;
create function public.change_my_account_deletion(p_action text,p_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,771));
 if exists(select 1 from public.purge_jobs where user_id=auth.uid()) then raise exception 'Deletion already started' using errcode='55000'; end if;
 return public.change_my_account_deletion_before_engine(p_action,p_revision);
end $$;
revoke all on function public.change_my_account_deletion(text,integer) from public,anon;
grant execute on function public.change_my_account_deletion(text,integer) to authenticated;
create or replace function public.my_account_deletion() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('mode',case when (select enabled from public.purge_policy where id) then 'enabled' else 'simulation' end,
 'execution',(select jsonb_build_object('state',state,'started_at',started_at) from public.purge_jobs where user_id=auth.uid()),
 'request',(select to_jsonb(d)-'user_id' from public.account_deletion_requests d where user_id=auth.uid()));
$$;

create function public.claim_account_purge(p_user uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j public.purge_jobs; token uuid:=gen_random_uuid();
begin
 if not coalesce((select enabled from public.purge_policy where id),false) then raise exception 'Purge disabled' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,771));
 select * into j from public.purge_jobs where user_id=p_user for update;
 if j.state='completed' then return jsonb_build_object('completed',true); end if;
 if j.state='running' and j.lease_until>now() then return jsonb_build_object('busy',true); end if;
 if not exists(select 1 from public.account_deletion_requests where user_id=p_user and cancelled_at is null and eligible_at<=now())
 or not exists(select 1 from auth.users where id=p_user and deleted_at is null and coalesce(raw_app_meta_data->>'role','')<>'admin') then raise exception 'Not eligible' using errcode='42501'; end if;
 insert into public.purge_jobs(user_id,state,claim,lease_until) values(p_user,'running',token,now()+interval '10 minutes')
 on conflict(user_id) do update set state='running',claim=token,lease_until=excluded.lease_until,attempts=purge_jobs.attempts+1,error_code=null;
 return jsonb_build_object('claim',token);
end $$;

-- The archive and completed marker are committed in the SAME transaction as
-- Auth hard deletion and FK cascades. If any cascade fails everything rolls back.
create function public.finalize_account_purge() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.purge_jobs where user_id=old.id) then return old; end if;
 perform pg_advisory_xact_lock(hashtextextended(old.id::text,771));
 if not coalesce((select enabled from public.purge_policy where id),false)
 or coalesce(old.raw_app_meta_data->>'role','')='admin'
 or not exists(select 1 from public.purge_jobs where user_id=old.id and state='running' and lease_until>now())
 or not exists(select 1 from public.account_deletion_requests where user_id=old.id and cancelled_at is null and eligible_at<=now()) then raise exception 'Purge not authorized' using errcode='42501'; end if;
 update public.purge_jobs set state='completed',completed_at=now(),expires_at=now()+interval '3 months',error_code=null,
 points_summary=(select coalesce(jsonb_agg(jsonb_build_object('kind',case when kind in ('grant','consumption','released','refund','expiration') then kind else 'other' end,'amount',amount,'created_at',created_at)),'[]'::jsonb) from public.points_ledger where user_id=old.id)
 where user_id=old.id;
 return old;
end $$;
revoke all on function public.finalize_account_purge() from public,anon,authenticated;
create trigger career_purge_before_auth_delete before delete on auth.users for each row execute function public.finalize_account_purge();

-- An unexpired JWT must not regain access after its Auth row is removed.
create or replace function public.account_is_active() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users where id=auth.uid() and deleted_at is null)
 and not exists(select 1 from public.account_access where user_id=auth.uid() and mode='account')
 and not exists(select 1 from public.account_deletion_requests where user_id=auth.uid() and cancelled_at is null);
$$;
alter function public.enforce_account_access() rename to enforce_account_access_before_engine;
revoke all on function public.enforce_account_access_before_engine() from public,anon,authenticated;
create function public.enforce_account_access() returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is not null and not exists(select 1 from auth.users where id=auth.uid() and deleted_at is null) then raise exception 'Account deleted' using errcode='42501'; end if;
 perform public.enforce_account_access_before_engine();
end $$;
revoke all on function public.enforce_account_access() from public;
grant execute on function public.enforce_account_access() to anon,authenticated,service_role;

create function public.fail_account_purge(p_user uuid,p_claim uuid,p_code text) returns void
language plpgsql security definer set search_path='' as $$
begin
 update public.purge_jobs set state='failed',error_code=p_code
 where user_id=p_user and claim=p_claim and state='running';
end $$;
create function public.expire_purge_archives() returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if not coalesce((select enabled from public.purge_policy where id),false) then raise exception 'Purge disabled' using errcode='42501'; end if;
 delete from public.purge_jobs where state='completed' and expires_at<=now();
 get diagnostics n=row_count; return n;
end $$;
revoke all on function public.claim_account_purge(uuid),public.fail_account_purge(uuid,uuid,text),public.expire_purge_archives() from public,anon,authenticated;
grant execute on function public.claim_account_purge(uuid),public.fail_account_purge(uuid,uuid,text),public.expire_purge_archives() to service_role;
notify pgrst,'reload schema';
