create table public.account_kinds(user_id uuid primary key references auth.users(id) on delete cascade,email text not null unique,kind text not null check(kind in ('candidate','recruiter')));
insert into public.account_kinds select id,lower(trim(coalesce(email,id::text))),'candidate' from auth.users where deleted_at is null;
alter table public.account_kinds enable row level security;
revoke all on public.account_kinds from public,anon,authenticated;
grant select on public.account_kinds to service_role;
create function public.my_account_kind() returns text language sql stable security definer set search_path='' as $$ select kind from public.account_kinds where user_id=auth.uid(); $$;
revoke all on function public.my_account_kind() from public,anon;
grant execute on function public.my_account_kind() to authenticated;
create function public.enroll_account_kind(p_user uuid,p_kind text) returns text language plpgsql security definer set search_path='' as $$
declare address text; existing text;
begin
 if p_kind is null or p_kind not in ('candidate','recruiter') then raise exception 'Invalid kind'; end if;
 select lower(trim(email)) into address from auth.users where id=p_user and deleted_at is null and (banned_until is null or banned_until<=now());
 if address is null or address='' then raise exception 'Verified account required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('account-kind:'||address,0));
 select kind into existing from public.account_kinds where user_id=p_user;
 if existing is not null then return existing; end if;
 insert into public.account_kinds(user_id,email,kind) values(p_user,address,p_kind);
 return p_kind;
end $$;
revoke all on function public.enroll_account_kind(uuid,text) from public,anon,authenticated;
grant execute on function public.enroll_account_kind(uuid,text) to service_role;
create function public.sync_account_kind_email() returns trigger language plpgsql security definer set search_path='' as $$ begin
 if new.email is distinct from old.email then update public.account_kinds set email=lower(trim(new.email)) where user_id=new.id; end if; return new;
end $$;
create trigger sync_account_kind_email after update of email on auth.users for each row execute function public.sync_account_kind_email();

create table public.recruiter_jobs(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,data jsonb not null,revision integer not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(id,user_id));
create table public.recruiter_candidates(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,job_id uuid not null,data jsonb not null,revision integer not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),foreign key(job_id,user_id) references public.recruiter_jobs(id,user_id) on delete cascade);
create table public.recruiter_events(id bigint generated always as identity primary key,user_id uuid not null references auth.users(id) on delete cascade,candidate_id uuid not null references public.recruiter_candidates(id) on delete cascade,status text not null,created_at timestamptz not null default now());
create index on public.recruiter_jobs(user_id,updated_at desc);
create index on public.recruiter_candidates(user_id,job_id);
alter table public.recruiter_jobs enable row level security;
alter table public.recruiter_candidates enable row level security;
alter table public.recruiter_events enable row level security;
revoke all on public.recruiter_jobs,public.recruiter_candidates,public.recruiter_events from public,anon,authenticated;
grant select on public.recruiter_jobs,public.recruiter_candidates,public.recruiter_events to authenticated,service_role;
create policy recruiter_jobs_own on public.recruiter_jobs for select to authenticated using(user_id=auth.uid() and public.my_account_kind()='recruiter' and public.account_is_active());
create policy recruiter_candidates_own on public.recruiter_candidates for select to authenticated using(user_id=auth.uid() and public.my_account_kind()='recruiter' and public.account_is_active());
create policy recruiter_events_own on public.recruiter_events for select to authenticated using(user_id=auth.uid() and public.my_account_kind()='recruiter' and public.account_is_active());

create function public.recruiter_write(p_user uuid,p_kind text,p_id uuid,p_revision integer,p_data jsonb,p_delete boolean default false) returns void language plpgsql security definer set search_path='' as $$
declare old_revision integer; old_status text; target text; foreign_record boolean;
begin
 if not exists(select 1 from public.account_kinds where user_id=p_user and kind='recruiter') or exists(select 1 from public.account_access where user_id=p_user and mode='account') or exists(select 1 from public.account_deletion_requests where user_id=p_user and cancelled_at is null) then raise exception 'Recruiter required' using errcode='42501'; end if;
 if p_kind is null or p_kind not in ('job','candidate') or p_revision is null or p_revision<0 then raise exception 'Invalid request'; end if;
 perform pg_advisory_xact_lock(hashtextextended('recruiter:'||p_user::text,0));
 target:=case p_kind when 'job' then 'recruiter_jobs' else 'recruiter_candidates' end;
 execute format('select exists(select 1 from public.%I where id=$1 and user_id<>$2)',target) into foreign_record using p_id,p_user;
 if foreign_record then raise exception 'Record belongs to another account' using errcode='42501'; end if;
 execute format('select revision,data->>''status'' from public.%I where id=$1 and user_id=$2 for update',target) into old_revision,old_status using p_id,p_user;
 if coalesce(old_revision,0)<>p_revision then raise exception 'Changed record' using errcode='40001'; end if;
 if p_delete then
   if old_revision is null then raise exception 'Not found'; end if;
   execute format('delete from public.%I where id=$1 and user_id=$2',target) using p_id,p_user; return;
 end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>150000 then raise exception 'Invalid record'; end if;
 if p_kind='job' then
   insert into public.recruiter_jobs(id,user_id,data) values(p_id,p_user,p_data) on conflict(id) do update set data=excluded.data,revision=recruiter_jobs.revision+1,updated_at=clock_timestamp() where recruiter_jobs.user_id=p_user;
 else
   if not exists(select 1 from public.recruiter_jobs where id=(p_data->>'job_id')::uuid and user_id=p_user) then raise exception 'Unknown job' using errcode='42501'; end if;
   if old_revision is not null and not exists(select 1 from public.recruiter_candidates where id=p_id and job_id=(p_data->>'job_id')::uuid) then raise exception 'Cannot move candidate'; end if;
   insert into public.recruiter_candidates(id,user_id,job_id,data) values(p_id,p_user,(p_data->>'job_id')::uuid,p_data) on conflict(id) do update set data=excluded.data,revision=recruiter_candidates.revision+1,updated_at=clock_timestamp() where recruiter_candidates.user_id=p_user;
   if old_status is distinct from p_data->>'status' then insert into public.recruiter_events(user_id,candidate_id,status) values(p_user,p_id,p_data->>'status'); end if;
 end if;
 if not found then raise exception 'Record belongs to another account' using errcode='42501'; end if;
end $$;
revoke all on function public.recruiter_write(uuid,text,uuid,integer,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.recruiter_write(uuid,text,uuid,integer,jsonb,boolean) to service_role;

-- Defense in depth: direct table access and legacy RPC routes cannot turn a recruiter into a candidate.
do $$ declare tab text; begin
 foreach tab in array array['career_profiles','cv_imports','experiences','education','skills','experience_skills','credentials','hobbies','applications','application_events','application_tracking','profile_cleanup_dismissals','document_versions','calendar_entries','calendar_invitations','calendar_bookings','shared_cvs'] loop
 execute format('create policy candidate_space_only on public.%I as restrictive for all to authenticated using(public.my_account_kind()=''candidate'') with check(public.my_account_kind()=''candidate'')',tab);
 end loop;
end $$;
alter function public.enforce_account_access() rename to enforce_account_access_before_recruiter;
revoke all on function public.enforce_account_access_before_recruiter() from public,anon,authenticated;
create function public.enforce_account_access() returns void language plpgsql stable security definer set search_path='' as $$
declare path text:=coalesce(current_setting('request.path',true),''); k text;
begin
 perform public.enforce_account_access_before_recruiter();
 if auth.uid() is null then return; end if;
 k:=public.my_account_kind();
 if path='/rpc/my_account_kind' then return; end if;
 if k is null then raise exception 'Account type required' using errcode='42501'; end if;
 if k='recruiter' and path not in ('/recruiter_jobs','/recruiter_candidates','/recruiter_events','/privacy_requests','/privacy_request_messages','/rpc/account_access_status','/rpc/ai_service_available','/rpc/reserve_ai_attempt','/rpc/reserve_voice_seconds','/rpc/return_voice_seconds','/rpc/export_my_personal_data','/rpc/submit_support_request','/rpc/reply_support_request','/rpc/my_account_deletion','/rpc/change_my_account_deletion','/rpc/touch_account_activity') then raise exception 'Candidate space unavailable' using errcode='42501'; end if;
end $$;
-- Exports and account deletion cover recruiter records too (Auth FKs cascade).
alter function public.export_my_personal_data() rename to export_my_personal_data_before_recruiter;
revoke all on function public.export_my_personal_data_before_recruiter() from public,anon,authenticated;
create function public.export_my_personal_data() returns jsonb language sql security definer set search_path='' as $$
 select public.export_my_personal_data_before_recruiter()||jsonb_build_object('account_kind',public.my_account_kind(),'recruiter_jobs',coalesce((select jsonb_agg(to_jsonb(r)) from public.recruiter_jobs r where user_id=auth.uid()),'[]'::jsonb),'recruiter_candidates',coalesce((select jsonb_agg(to_jsonb(r)) from public.recruiter_candidates r where user_id=auth.uid()),'[]'::jsonb),'recruiter_events',coalesce((select jsonb_agg(to_jsonb(r)) from public.recruiter_events r where user_id=auth.uid()),'[]'::jsonb));
$$;
revoke all on function public.export_my_personal_data() from public,anon;
grant execute on function public.export_my_personal_data() to authenticated;
insert into public.points_prices(action,points) values('recruiter_draft_job',10),('recruiter_match_cv',10);
