-- Product funnel events & real AI token/latency telemetry inside Supabase.
-- Zero cookies, zero third-party trackers, EU-hosted in Postgres, admin-only reads.

create table if not exists public.ai_usage_telemetry (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  task text not null,
  provider text not null,
  model text not null,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  latency_ms integer not null default 0 check (latency_ms >= 0),
  status text not null check (status in ('ok', 'error')),
  error_code text
);

create index if not exists ai_usage_telemetry_created_idx
  on public.ai_usage_telemetry (created_at desc);
create index if not exists ai_usage_telemetry_task_created_idx
  on public.ai_usage_telemetry (task, created_at desc);

alter table public.ai_usage_telemetry enable row level security;
revoke all on public.ai_usage_telemetry from public, anon, authenticated;

create table if not exists public.product_events (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  event_name text not null check (
    event_name in (
      'signup_completed',
      'cv_import_succeeded',
      'cv_import_failed',
      'offer_analyzed',
      'documents_generated',
      'document_exported',
      'points_insufficient_seen',
      'checkout_started',
      'checkout_completed'
    )
  ),
  meta jsonb not null default '{}'::jsonb
);

create index if not exists product_events_event_created_idx
  on public.product_events (event_name, created_at desc);
create index if not exists product_events_user_event_idx
  on public.product_events (user_id, event_name, created_at desc);

alter table public.product_events enable row level security;
revoke all on public.product_events from public, anon, authenticated;
