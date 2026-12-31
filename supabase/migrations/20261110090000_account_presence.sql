-- One timestamp per account, not an activity log. Existing daily retention
-- activity remains separate; historical logins must not appear as online.
alter table public.account_activity add column presence_seen_at timestamptz;
create index account_activity_presence_idx on public.account_activity(presence_seen_at)
 where presence_seen_at is not null;

create or replace function public.touch_account_activity() returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.account_is_active() then return; end if;
 insert into public.account_activity(user_id,presence_seen_at) values(auth.uid(),now())
 on conflict(user_id) do update set
  last_seen_at=case when account_activity.last_seen_at<now()-interval '1 day' then now() else account_activity.last_seen_at end,
  presence_seen_at=now()
 where account_activity.presence_seen_at is null or account_activity.presence_seen_at<now()-interval '55 seconds';
end $$;
revoke all on function public.touch_account_activity() from public,anon;
grant execute on function public.touch_account_activity() to authenticated;

-- Server-only aggregate; browser accounts cannot read other users' presence.
create function public.admin_presence_count() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('count',count(*),'checkedAt',now(),'windowMinutes',5)
 from public.account_activity where presence_seen_at>=now()-interval '5 minutes';
$$;
revoke all on function public.admin_presence_count() from public,anon,authenticated;
grant execute on function public.admin_presence_count() to service_role;
