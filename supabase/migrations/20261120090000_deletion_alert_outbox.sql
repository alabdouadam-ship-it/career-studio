-- Durable outbox for GDPR deletion request/cancellation admin email alerts.
-- Tracks delivery attempts and failures per (user_id, revision, action), prevents
-- duplicate sends, and marks stale pending/failed alerts as superseded on cancel.
create table if not exists public.deletion_admin_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  revision integer not null check (revision >= 0),
  action text not null check (action in ('request', 'cancel')),
  mode text not null,
  scheduled_for timestamptz,
  status text not null default 'pending' check (status in ('pending', 'delivered', 'failed', 'superseded')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  delivered_at timestamptz,
  unique (user_id, revision, action)
);

create index if not exists idx_deletion_admin_alerts_retry
  on public.deletion_admin_alerts (status, updated_at)
  where status in ('pending', 'failed');

alter table public.deletion_admin_alerts enable row level security;
revoke all on public.deletion_admin_alerts from public, anon, authenticated;
grant select, insert, update on public.deletion_admin_alerts to service_role;

notify pgrst, 'reload schema';
