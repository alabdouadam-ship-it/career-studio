-- Persistent active Gemini API key selection & bidirectional failover state.
-- Additive only: no existing tables or policies are modified.

create table if not exists public.ai_gemini_key_policy (
  id boolean primary key default true check (id),
  active_key text not null default 'primary' check (active_key in ('primary', 'secondary')),
  last_failover_at timestamptz,
  last_failover_from text check (last_failover_from in ('primary', 'secondary')),
  last_failover_reason text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.ai_gemini_key_policy (id)
values (true)
on conflict (id) do nothing;

alter table public.ai_gemini_key_policy enable row level security;

revoke all on public.ai_gemini_key_policy from anon, authenticated;
grant all on public.ai_gemini_key_policy to service_role;
