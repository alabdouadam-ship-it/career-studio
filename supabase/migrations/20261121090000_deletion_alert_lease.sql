-- Atomic lease + fencing token for public.deletion_admin_alerts so concurrent
-- retry workers can never double-send the same alert, expired workers cannot
-- overwrite newer results, and recordPending never resets processing/delivered rows.
do $$
declare
  c_name text;
begin
  select conname into c_name
  from pg_constraint
  where conrelid = 'public.deletion_admin_alerts'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%superseded%';
  if c_name is not null then
    execute format('alter table public.deletion_admin_alerts drop constraint %I', c_name);
  end if;
end $$;

alter table public.deletion_admin_alerts
  add constraint deletion_admin_alerts_status_check
  check (status in ('pending', 'processing', 'failed', 'delivered', 'superseded'));

alter table public.deletion_admin_alerts
  add column if not exists lease_owner text,
  add column if not exists lease_token uuid,
  add column if not exists lease_expires_at timestamptz;

create index if not exists idx_deletion_admin_alerts_lease
  on public.deletion_admin_alerts (status, lease_expires_at)
  where status in ('pending', 'failed', 'processing');

create or replace function public.upsert_deletion_admin_alert_pending(
  p_user_id uuid,
  p_revision integer,
  p_action text,
  p_mode text,
  p_scheduled_for timestamptz default null
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  resulting_status text;
begin
  if p_action not in ('request', 'cancel') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;

  if p_action = 'cancel' then
    update public.deletion_admin_alerts
       set status = 'superseded',
           lease_owner = null,
           lease_token = null,
           lease_expires_at = null,
           updated_at = now()
     where user_id = p_user_id
       and revision < p_revision
       and status in ('pending', 'failed', 'processing');
  end if;

  insert into public.deletion_admin_alerts (
    user_id, revision, action, mode, scheduled_for, status, updated_at
  ) values (
    p_user_id, p_revision, p_action, p_mode, p_scheduled_for, 'pending', now()
  )
  on conflict (user_id, revision, action) do update
    set mode = excluded.mode,
        scheduled_for = excluded.scheduled_for,
        status = 'pending',
        updated_at = now()
    where public.deletion_admin_alerts.status in ('pending', 'failed');

  select status into resulting_status
    from public.deletion_admin_alerts
   where user_id = p_user_id
     and revision = p_revision
     and action = p_action;

  return coalesce(resulting_status, 'pending');
end $$;

create or replace function public.claim_deletion_admin_alert(
  p_user_id uuid,
  p_revision integer,
  p_action text,
  p_owner text,
  p_token uuid,
  p_lease_seconds integer default 120
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  bounded_secs integer := greatest(5, least(coalesce(p_lease_seconds, 120), 900));
begin
  update public.deletion_admin_alerts
     set status = 'processing',
         lease_owner = coalesce(nullif(trim(p_owner), ''), 'worker'),
         lease_token = p_token,
         lease_expires_at = now() + make_interval(secs => bounded_secs),
         updated_at = now()
   where user_id = p_user_id
     and revision = p_revision
     and action = p_action
     and (
       status in ('pending', 'failed')
       or (status = 'processing' and (lease_expires_at is null or lease_expires_at < now()))
     );

  return found;
end $$;

create or replace function public.finish_deletion_admin_alert(
  p_user_id uuid,
  p_revision integer,
  p_action text,
  p_token uuid,
  p_status text,
  p_attempts integer,
  p_last_error text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('delivered', 'failed', 'superseded') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  update public.deletion_admin_alerts
     set status = p_status,
         attempts = greatest(0, coalesce(p_attempts, 0)),
         last_error = case when p_status = 'delivered' then null else p_last_error end,
         delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
         lease_owner = null,
         lease_token = null,
         lease_expires_at = null,
         updated_at = now()
   where user_id = p_user_id
     and revision = p_revision
     and action = p_action
     and status = 'processing'
     and lease_token = p_token;

  return found;
end $$;

revoke all on function public.upsert_deletion_admin_alert_pending(uuid, integer, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.claim_deletion_admin_alert(uuid, integer, text, text, uuid, integer) from public, anon, authenticated;
revoke all on function public.finish_deletion_admin_alert(uuid, integer, text, uuid, text, integer, text) from public, anon, authenticated;

grant execute on function public.upsert_deletion_admin_alert_pending(uuid, integer, text, text, timestamptz) to service_role;
grant execute on function public.claim_deletion_admin_alert(uuid, integer, text, text, uuid, integer) to service_role;
grant execute on function public.finish_deletion_admin_alert(uuid, integer, text, uuid, text, integer, text) to service_role;

notify pgrst, 'reload schema';
