-- Phase 1: requests and safeguards are live; purge is READ-ONLY simulation.
create table public.account_deletion_requests (
 user_id uuid primary key references auth.users(id) on delete cascade,
 requested_at timestamptz not null default now(),
 eligible_at timestamptz not null default now()+interval '7 days',
 cancelled_at timestamptz,
 revision integer not null default 1
);
create table public.account_activity (
 user_id uuid primary key references auth.users(id) on delete cascade,
 last_seen_at timestamptz not null default now()
);
alter table public.account_deletion_requests enable row level security;
alter table public.account_activity enable row level security;
revoke all on public.account_deletion_requests,public.account_activity from public,anon,authenticated;
grant select on public.account_deletion_requests,public.account_activity to service_role;
insert into public.account_activity(user_id,last_seen_at)
 select id,greatest(created_at,coalesce(last_sign_in_at,created_at)) from auth.users where deleted_at is null;

create function public.my_account_deletion() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('mode','simulation','request',
 (select to_jsonb(d)-'user_id' from public.account_deletion_requests d where user_id=auth.uid()));
$$;
create function public.change_my_account_deletion(p_action text,p_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); current_row public.account_deletion_requests;
begin
 if who is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_action is null or p_action not in ('request','cancel') or p_revision is null then raise exception 'Invalid action' using errcode='22023'; end if;
 -- Same owner lock as public reservations: no reservation may race a request.
 perform pg_advisory_xact_lock(hashtextextended(who::text,771));
 select * into current_row from public.account_deletion_requests where user_id=who for update;
 if coalesce(current_row.revision,0)<>p_revision then raise exception 'Refresh state' using errcode='40001'; end if;
 if p_action='request' then
  -- Keep at least one administrator outside the self-service deletion flow.
  if exists(select 1 from auth.users where id=who and raw_app_meta_data->>'role'='admin') then raise exception 'Transfer administration first' using errcode='42501'; end if;
  if current_row.user_id is null or current_row.cancelled_at is not null then
   insert into public.account_deletion_requests(user_id) values(who)
   on conflict(user_id) do update set requested_at=now(),eligible_at=now()+interval '7 days',cancelled_at=null,revision=account_deletion_requests.revision+1;
  end if;
 else
  update public.account_deletion_requests set cancelled_at=now(),revision=revision+1
   where user_id=who and cancelled_at is null;
 end if;
 return public.my_account_deletion();
end $$;
revoke all on function public.my_account_deletion(),public.change_my_account_deletion(text,integer) from public,anon;
grant execute on function public.my_account_deletion(),public.change_my_account_deletion(text,integer) to authenticated;

-- Preserve administrative suspensions when a user cancels deletion.
create or replace function public.account_access_status() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('mode',case when exists(select 1 from public.account_deletion_requests where user_id=auth.uid() and cancelled_at is null) then 'account'
 else coalesce((select mode from public.account_access where user_id=auth.uid()),'active') end,
 'deletion_pending',exists(select 1 from public.account_deletion_requests where user_id=auth.uid() and cancelled_at is null)) where auth.uid() is not null;
$$;
create or replace function public.account_is_active() returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select 1 from public.account_access where user_id=auth.uid() and mode='account')
 and not exists(select 1 from public.account_deletion_requests where user_id=auth.uid() and cancelled_at is null);
$$;
create or replace function public.enforce_account_access() returns void
language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); access_mode text; path text:=coalesce(current_setting('request.path',true),''); pending boolean;
begin
 if who is null then return; end if;
 select mode into access_mode from public.account_access where user_id=who;
 select exists(select 1 from public.account_deletion_requests where user_id=who and cancelled_at is null) into pending;
 if (access_mode='account' or pending) and path not in
 ('/rpc/account_access_status','/rpc/export_my_personal_data','/privacy_requests','/privacy_request_messages','/rpc/submit_support_request','/rpc/reply_support_request','/rpc/my_account_deletion','/rpc/change_my_account_deletion')
 then raise exception 'Account access is suspended.' using errcode='42501'; end if;
 if access_mode in ('ai','account') and path in ('/rpc/reserve_ai_attempt','/rpc/reserve_voice_seconds','/rpc/claim_voice_seconds') then raise exception 'AI access is suspended.' using errcode='42501'; end if;

end $$;

create function public.touch_account_activity() returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.account_is_active() then return; end if;
 insert into public.account_activity(user_id) values(auth.uid())
 on conflict(user_id) do update set last_seen_at=now() where account_activity.last_seen_at<now()-interval '1 day';
end $$;
revoke all on function public.touch_account_activity() from public,anon;
grant execute on function public.touch_account_activity() to authenticated;

alter function public.read_shared_cv(text) rename to read_shared_cv_before_deletion;
revoke all on function public.read_shared_cv_before_deletion(text) from public,anon,authenticated;
create function public.read_shared_cv(share_token text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if exists(select 1 from public.shared_cvs s join public.account_deletion_requests d on d.user_id=s.user_id where s.token=share_token and d.cancelled_at is null) then return null; end if;
 return public.read_shared_cv_before_deletion(share_token);
end $$;
revoke all on function public.read_shared_cv(text) from public;
grant execute on function public.read_shared_cv(text) to anon,authenticated;
create or replace function public.read_shared_cv_published(share_token text) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('snapshot',s.snapshot,'published_at',s.published_at) from public.shared_cvs s
 where s.token=share_token and s.active and share_token ~ '^[a-f0-9]{64}$'
 and not exists(select 1 from public.account_access a where a.user_id=s.user_id and a.links_blocked)
 and not exists(select 1 from public.account_deletion_requests d where d.user_id=s.user_id and d.cancelled_at is null) limit 1;
$$;
alter function public.calendar_guest(text,text,jsonb) rename to calendar_guest_before_deletion;
revoke all on function public.calendar_guest_before_deletion(text,text,jsonb) from public,anon,authenticated;
create function public.calendar_guest(token_value text,action text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare who uuid;
begin
 select user_id into who from public.calendar_invitations where token=token_value;
 if who is not null then perform pg_advisory_xact_lock(hashtextextended(who::text,771)); end if;
 if exists(select 1 from public.account_deletion_requests where user_id=who and cancelled_at is null) then raise exception 'INVITATION_UNAVAILABLE'; end if;
 return public.calendar_guest_before_deletion(token_value,action,p);
end $$;
revoke all on function public.calendar_guest(text,text,jsonb) from public;
grant execute on function public.calendar_guest(text,text,jsonb) to anon,authenticated;

alter function public.export_my_personal_data() rename to export_my_personal_data_before_deletion;
revoke all on function public.export_my_personal_data_before_deletion() from public,anon,authenticated;
create function public.export_my_personal_data() returns jsonb
language sql security definer set search_path='' as $$
 select public.export_my_personal_data_before_deletion() || jsonb_build_object('account_deletion',public.my_account_deletion(),
 'last_activity',(select last_seen_at from public.account_activity where user_id=auth.uid()));
$$;
revoke all on function public.export_my_personal_data() from public,anon;
grant execute on function public.export_my_personal_data() to authenticated;

-- No deletion SQL, Auth admin call or scheduled job is exposed by this phase.
create function public.admin_purge_preview(p_page integer default 1) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if p_page is null or p_page<1 or p_page>100000 then raise exception 'Invalid page'; end if;
 with candidates as (
  select u.id,u.email,d.requested_at,d.eligible_at,
   greatest(coalesce(a.last_seen_at,u.created_at),coalesce(u.last_sign_in_at,u.created_at)) as last_activity,
   case when d.user_id is not null then 'requested' else 'inactive' end as reason,
   case when d.user_id is not null then d.eligible_at<=now() else false end as eligible
  from auth.users u left join public.account_activity a on a.user_id=u.id
  left join public.account_deletion_requests d on d.user_id=u.id and d.cancelled_at is null
  where u.deleted_at is null and coalesce(u.raw_app_meta_data->>'role','')<>'admin'
   and (d.user_id is not null or greatest(coalesce(a.last_seen_at,u.created_at),coalesce(u.last_sign_in_at,u.created_at))<=now()-interval '12 months')
 ), page as (select * from candidates order by eligible desc,coalesce(eligible_at,last_activity),id limit 25 offset (p_page-1)*25)
 select jsonb_build_object('mode','simulation','asOf',now(),'total',(select count(*) from candidates),
 'ready',(select count(*) from candidates where eligible),'inactive',(select count(*) from candidates where reason='inactive'),
 'items',coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]'::jsonb),
 'inactivityBlocked',true,'graceDays',7,'inactiveMonths',12,'noticeDays',30,'archiveMonths',3)
 into result;
 return result;
end $$;
revoke all on function public.admin_purge_preview(integer) from public,anon,authenticated;
grant execute on function public.admin_purge_preview(integer) to service_role;
notify pgrst,'reload schema';
