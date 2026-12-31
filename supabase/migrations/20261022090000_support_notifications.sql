-- Stable message watermarks prevent a new reply from being hidden by a stale read.
alter table public.privacy_request_messages add column notification_seq bigint generated always as identity;
create unique index privacy_message_notification_seq on public.privacy_request_messages(notification_seq);
create index privacy_message_request_seq on public.privacy_request_messages(request_id,notification_seq desc);
alter table public.privacy_requests add column support_read_seq bigint not null default 0;
grant select(notification_seq) on public.privacy_request_messages to authenticated;

create function public.support_notification_summary(p_user uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'unreadIds',coalesce((select jsonb_agg(r.id) from public.privacy_requests r where r.user_id=p_user and exists(select 1 from public.privacy_request_messages m where m.request_id=r.id and m.from_admin and m.notification_seq>r.support_read_seq)),'[]'::jsonb),
 'waitingRequests',case when exists(select 1 from auth.users u where u.id=p_user and u.raw_app_meta_data->>'role'='admin' and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) and not exists(select 1 from public.account_access a where a.user_id=p_user and a.mode='account') and not exists(select 1 from public.account_deletion_requests d where d.user_id=p_user and d.cancelled_at is null) then
 (select count(*) from public.privacy_requests r where r.status<>'completed' and coalesce((select not m.from_admin from public.privacy_request_messages m where m.request_id=r.id order by m.notification_seq desc limit 1),true)) else null end
 );
$$;
create function public.support_mark_read(p_user uuid,p_request uuid,p_through bigint) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.privacy_requests where id=p_request and user_id=p_user) then raise exception 'Not found' using errcode='42501'; end if;
 if not exists(select 1 from public.privacy_request_messages where request_id=p_request and from_admin and notification_seq=p_through) then raise exception 'Invalid watermark' using errcode='22023'; end if;
 update public.privacy_requests set support_read_seq=greatest(support_read_seq,p_through) where id=p_request and user_id=p_user;
end $$;
revoke all on function public.support_notification_summary(uuid),public.support_mark_read(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.support_notification_summary(uuid),public.support_mark_read(uuid,uuid,bigint) to service_role;
