-- Transactional outbox creation inside change_my_account_deletion,
-- set-based oldest-first missing-alert reconciliation (filtering BEFORE LIMIT),
-- and separate admin alert health summary RPC (pending/failed, expired leases, missing alerts).

create or replace function public.change_my_account_deletion(p_action text, p_revision integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  res jsonb;
  req_row public.account_deletion_requests;
  policy_mode text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 771));
  if exists(select 1 from public.purge_jobs where user_id = auth.uid()) then
    raise exception 'Deletion already started' using errcode = '55000';
  end if;

  res := public.change_my_account_deletion_before_engine(p_action, p_revision);

  -- Create or update the durable outbox row in the SAME transaction as the
  -- deletion request/cancellation (never coupled to external email availability).
  select * into req_row
    from public.account_deletion_requests
   where user_id = auth.uid();

  if found and (
    (p_action = 'request' and req_row.cancelled_at is null)
    or (p_action = 'cancel' and req_row.cancelled_at is not null)
  ) then
    select case when coalesce(enabled, false) then 'enabled' else 'simulation' end
      into policy_mode
      from public.purge_policy
     where id = true;
    perform public.upsert_deletion_admin_alert_pending(
      auth.uid(),
      req_row.revision,
      p_action,
      coalesce(policy_mode, 'simulation'),
      req_row.eligible_at
    );
  end if;

  return res;
end $$;

revoke all on function public.change_my_account_deletion(text, integer) from public, anon;
grant execute on function public.change_my_account_deletion(text, integer) to authenticated;

create or replace function public.reconcile_missing_deletion_alerts(
  p_limit integer default 25,
  p_mode text default null
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  bounded_limit integer := greatest(1, least(coalesce(p_limit, 25), 500));
  effective_mode text;
  inserted_count integer := 0;
  rec record;
begin
  effective_mode := coalesce(
    nullif(trim(p_mode), ''),
    case when coalesce((select enabled from public.purge_policy where id = true), false)
      then 'enabled' else 'simulation' end
  );

  -- Supersede any stale open alert rows whose revision or action is behind the current request.
  update public.deletion_admin_alerts a
     set status = 'superseded',
         lease_owner = null,
         lease_token = null,
         lease_expires_at = null,
         updated_at = now()
    from public.account_deletion_requests r
   where a.user_id = r.user_id
     and a.status in ('pending', 'failed', 'processing')
     and (
       a.revision < r.revision
       or (a.revision = r.revision and r.cancelled_at is not null and a.action = 'request')
     );

  -- Isolate missing current events BEFORE applying LIMIT, ordered oldest-first
  -- so older missing requests are never starved by newer activity.
  for rec in
    select
      r.user_id,
      r.revision,
      case when r.cancelled_at is not null then 'cancel' else 'request' end as action,
      r.eligible_at
    from public.account_deletion_requests r
    where not exists (
      select 1
      from public.deletion_admin_alerts a
      where a.user_id = r.user_id
        and a.revision = r.revision
        and a.action = (case when r.cancelled_at is not null then 'cancel' else 'request' end)
    )
    order by r.requested_at asc, r.user_id asc
    limit bounded_limit
  loop
    perform public.upsert_deletion_admin_alert_pending(
      rec.user_id,
      rec.revision,
      rec.action,
      effective_mode,
      rec.eligible_at
    );
    inserted_count := inserted_count + 1;
  end loop;

  return inserted_count;
end $$;

revoke all on function public.reconcile_missing_deletion_alerts(integer, text) from public, anon, authenticated;
grant execute on function public.reconcile_missing_deletion_alerts(integer, text) to service_role;

create or replace function public.admin_deletion_alerts_health()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'pending_or_failed', (
      select count(*)::integer
      from public.deletion_admin_alerts
      where status in ('pending', 'failed')
    ),
    'expired_processing', (
      select count(*)::integer
      from public.deletion_admin_alerts
      where status = 'processing'
        and (lease_expires_at is null or lease_expires_at < now())
    ),
    'missing_alerts', (
      select count(*)::integer
      from public.account_deletion_requests r
      where not exists (
        select 1
        from public.deletion_admin_alerts a
        where a.user_id = r.user_id
          and a.revision = r.revision
          and a.action = (case when r.cancelled_at is not null then 'cancel' else 'request' end)
      )
    ),
    'missing_active', (
      select count(*)::integer
      from public.account_deletion_requests r
      where r.cancelled_at is null
        and not exists (
          select 1
          from public.deletion_admin_alerts a
          where a.user_id = r.user_id
            and a.revision = r.revision
            and a.action = 'request'
        )
    ),
    'missing_cancellations', (
      select count(*)::integer
      from public.account_deletion_requests r
      where r.cancelled_at is not null
        and not exists (
          select 1
          from public.deletion_admin_alerts a
          where a.user_id = r.user_id
            and a.revision = r.revision
            and a.action = 'cancel'
        )
    )
  );
$$;

revoke all on function public.admin_deletion_alerts_health() from public, anon, authenticated;
grant execute on function public.admin_deletion_alerts_health() to service_role;

notify pgrst, 'reload schema';
