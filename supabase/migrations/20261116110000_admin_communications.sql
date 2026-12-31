-- Admin Communications:
-- 1) site_announcements: global news/announcement banner for visitors, signed-in members, or both.
-- 2) direct_messages: personal messages sent by admin to one user or a group (all members, candidates, recruiters, or selected users).
-- Additive only: no existing tables or policies are modified.

create table if not exists public.site_announcements (
  id uuid primary key default gen_random_uuid(),
  audience text not null default 'all' check (audience in ('all', 'visitors', 'members')),
  tone text not null default 'info' check (tone in ('info', 'promo', 'warning', 'critical')),
  message_fr text not null check (length(trim(message_fr)) between 1 and 500),
  message_en text not null default '' check (length(message_en) <= 500),
  link_url text not null default '' check (length(link_url) <= 500),
  link_label_fr text not null default '' check (length(link_label_fr) <= 80),
  link_label_en text not null default '' check (length(link_label_en) <= 80),
  dismissible boolean not null default true,
  active boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists site_announcements_active_idx
  on public.site_announcements (active, starts_at desc);

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  sender_id uuid references auth.users(id) on delete set null,
  subject text not null check (length(trim(subject)) between 1 and 200),
  body text not null check (length(trim(body)) between 1 and 4000),
  tone text not null default 'info' check (tone in ('info', 'promo', 'warning', 'critical')),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists direct_messages_recipient_idx
  on public.direct_messages (recipient_id, created_at desc);
create index if not exists direct_messages_batch_idx
  on public.direct_messages (batch_id);

alter table public.site_announcements enable row level security;
alter table public.direct_messages enable row level security;

revoke all on public.site_announcements, public.direct_messages from anon, authenticated;
grant all on public.site_announcements, public.direct_messages to service_role;
