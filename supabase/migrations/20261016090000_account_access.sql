create table public.account_access (
 user_id uuid primary key references auth.users(id) on delete cascade,
 mode text not null default 'active' check(mode in ('active','ai','account')),
 links_blocked boolean not null default false,
 revision integer not null default 1,
 updated_at timestamptz not null default now()
);
create table public.admin_access_actions (
 id uuid primary key,
 actor_id uuid references auth.users(id) on delete set null,
 user_id uuid not null references auth.users(id) on delete cascade,
 previous_mode text not null, mode text not null,
 links_blocked boolean not null,
 reason text not null check(char_length(btrim(reason)) between 3 and 500),
 expected_revision integer not null,
 created_at timestamptz not null default now()
);
alter table public.account_access enable row level security;
alter table public.admin_access_actions enable row level security;
revoke all on public.account_access,public.admin_access_actions from public,anon,authenticated;
grant select,insert,update on public.account_access to service_role;
grant select,insert on public.admin_access_actions to service_role;

create function public.account_access_status() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('mode',coalesce((select mode from public.account_access where user_id=auth.uid()),'active'))
 where auth.uid() is not null;
$$;
revoke all on function public.account_access_status() from public,anon;
grant execute on function public.account_access_status() to authenticated;

create function public.account_is_active() returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select 1 from public.account_access where user_id=auth.uid() and mode='account');
$$;
revoke all on function public.account_is_active() from public,anon;
grant execute on function public.account_is_active() to authenticated;
do $$ declare tab record; begin
 for tab in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relrowsecurity and c.relkind='r' and c.relname not in ('privacy_requests','account_access','admin_access_actions') and exists(select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='user_id') loop
  execute format('create policy account_access_gate on public.%I as restrictive for all to authenticated using ((select public.account_is_active())) with check ((select public.account_is_active()))',tab.relname);
 end loop;
end $$;

create function public.admin_set_account_access(p_id uuid,p_actor uuid,p_user uuid,p_mode text,p_links boolean,p_reason text,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previous text; revision integer; old public.admin_access_actions;
begin
 if not exists(select 1 from auth.users where id=p_actor and raw_app_meta_data->>'role'='admin' and deleted_at is null and (banned_until is null or banned_until<=now()))
 or exists(select 1 from public.account_access where user_id=p_actor and mode='account') then raise exception 'Admin required' using errcode='42501'; end if;
 if p_id is null or p_user is null or p_mode is null or p_mode not in ('active','ai','account') or p_links is null or (p_links and p_mode<>'account') or p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 or p_revision is null or p_revision<0 then raise exception 'Invalid input' using errcode='22023'; end if;
 if p_actor=p_user or exists(select 1 from auth.users where id=p_user and raw_app_meta_data->>'role'='admin') then raise exception 'Protected administrator' using errcode='42501'; end if;
 if not exists(select 1 from auth.users where id=p_user and deleted_at is null) then raise exception 'Missing account' using errcode='P0002'; end if;
 perform pg_advisory_xact_lock(hashtextextended('account-access-action:'||p_id::text,0));
 perform pg_advisory_xact_lock(hashtextextended('account-access:'||p_user::text,0));
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,771));
 select * into old from public.admin_access_actions where id=p_id;
 if found then
  if old.actor_id is distinct from p_actor or old.user_id<>p_user or old.mode<>p_mode or old.links_blocked<>p_links or old.reason<>btrim(p_reason) or old.expected_revision<>p_revision then raise exception 'Changed retry' using errcode='22023'; end if;
  return jsonb_build_object('ok',true,'replayed',true);
 end if;
 select mode,a.revision into previous,revision from public.account_access a where user_id=p_user;
 previous:=coalesce(previous,'active'); revision:=coalesce(revision,0);
 if revision<>p_revision then raise exception 'State changed, refresh' using errcode='40001'; end if;
 insert into public.account_access(user_id,mode,links_blocked,revision) values(p_user,p_mode,p_links,revision+1)
 on conflict(user_id) do update set mode=excluded.mode,links_blocked=excluded.links_blocked,revision=excluded.revision,updated_at=now();
 insert into public.admin_access_actions(id,actor_id,user_id,previous_mode,mode,links_blocked,reason,expected_revision)
 values(p_id,p_actor,p_user,previous,p_mode,p_links,btrim(p_reason),p_revision);
 return jsonb_build_object('ok',true,'replayed',false);
end $$;
revoke all on function public.admin_set_account_access(uuid,uuid,uuid,text,boolean,text,integer) from public,anon,authenticated;
grant execute on function public.admin_set_account_access(uuid,uuid,uuid,text,boolean,text,integer) to service_role;

-- Runs on EVERY Data API request, including security-definer RPCs and old JWTs.
-- Auth login remains available to show the suspension notice and privacy rights.
create function public.enforce_account_access() returns void
language plpgsql stable security definer set search_path='' as $$
declare access_mode text; path text:=coalesce(current_setting('request.path',true),'');
begin
 if auth.uid() is null then return; end if;
 select mode into access_mode from public.account_access where user_id=auth.uid();
 if access_mode='account' and path not in ('/rpc/account_access_status','/rpc/export_my_personal_data','/privacy_requests') then
  raise exception 'Account access is suspended.' using errcode='42501';
 end if;
 if access_mode in ('ai','account') and path in ('/rpc/reserve_ai_attempt','/rpc/reserve_voice_seconds','/rpc/claim_voice_seconds') then
  raise exception 'AI access is suspended.' using errcode='42501';
 end if;
end $$;
revoke all on function public.enforce_account_access() from public;
grant execute on function public.enforce_account_access() to anon,authenticated,service_role;
do $$ declare existing text; begin
 for existing in select substring(setting from length('pgrst.db_pre_request=')+1)
 from pg_db_role_setting s join pg_roles r on r.oid=s.setrole cross join lateral unnest(s.setconfig) setting
 where r.rolname='authenticator' and setting like 'pgrst.db_pre_request=%' loop
  if existing not in ('','public.enforce_account_access') then raise exception 'Existing pre-request hook: %. Integrate account guard before installing this migration.',existing; end if;
 end loop;
 execute 'alter role authenticator set pgrst.db_pre_request = ''public.enforce_account_access''';
end $$;
notify pgrst, 'reload config';

-- Temporary public-link block: preserves original active flags and reservations.
alter function public.read_shared_cv(text) rename to read_shared_cv_before_access;
revoke all on function public.read_shared_cv_before_access(text) from public,anon,authenticated;
create function public.read_shared_cv(share_token text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if exists(select 1 from public.shared_cvs s join public.account_access a on a.user_id=s.user_id where s.token=share_token and a.links_blocked) then return null; end if;
 return public.read_shared_cv_before_access(share_token);
end $$;
revoke all on function public.read_shared_cv(text) from public;
grant execute on function public.read_shared_cv(text) to anon,authenticated;
create or replace function public.read_shared_cv_published(share_token text) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('snapshot',s.snapshot,'published_at',s.published_at) from public.shared_cvs s
 where s.token=share_token and s.active and share_token ~ '^[a-f0-9]{64}$'
 and not exists(select 1 from public.account_access a where a.user_id=s.user_id and a.links_blocked) limit 1;
$$;
alter function public.calendar_guest(text,text,jsonb) rename to calendar_guest_before_access;
revoke all on function public.calendar_guest_before_access(text,text,jsonb) from public,anon,authenticated;
create function public.calendar_guest(token_value text,action text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare owner_id uuid;
begin
 select user_id into owner_id from public.calendar_invitations where token=token_value;
 if owner_id is not null then perform pg_advisory_xact_lock(hashtextextended(owner_id::text,771)); end if;
 if exists(select 1 from public.calendar_invitations i join public.account_access a on a.user_id=i.user_id where i.token=token_value and a.links_blocked) then raise exception 'INVITATION_UNAVAILABLE'; end if;
 return public.calendar_guest_before_access(token_value,action,p);
end $$;
revoke all on function public.calendar_guest(text,text,jsonb) from public;
grant execute on function public.calendar_guest(text,text,jsonb) to anon,authenticated;
