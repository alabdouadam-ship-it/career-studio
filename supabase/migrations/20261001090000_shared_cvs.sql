create table public.shared_cvs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  token text not null unique check (token ~ '^[a-f0-9]{64}$'),
  label text not null check (char_length(label) between 1 and 120),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 1000000),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create index shared_cvs_user_idx on public.shared_cvs(user_id);
alter table public.shared_cvs enable row level security;
revoke all on public.shared_cvs from anon;
grant select, insert, update, delete on public.shared_cvs to authenticated;
create policy shares_owner on public.shared_cvs for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Public access requires the full unguessable token; no enumeration or private owner data.
create function public.read_shared_cv(share_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select snapshot from public.shared_cvs
  where token = share_token and active = true and share_token ~ '^[a-f0-9]{64}$'
  limit 1;
$$;
revoke all on function public.read_shared_cv(text) from public;
grant execute on function public.read_shared_cv(text) to anon, authenticated;
