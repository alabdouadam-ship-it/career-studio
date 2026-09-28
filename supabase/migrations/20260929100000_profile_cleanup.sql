create table public.profile_cleanup_dismissals (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  finding_id text not null check (char_length(finding_id) between 1 and 300),
  -- SHA-256 of canonical affected records; no duplicate profile content.
  snapshot text not null check (snapshot ~ '^[a-f0-9]{64}$'),
  primary key (user_id, finding_id)
);
alter table public.profile_cleanup_dismissals enable row level security;
revoke all on public.profile_cleanup_dismissals from anon;
grant select, insert, update, delete on public.profile_cleanup_dismissals to authenticated;
create policy cleanup_select on public.profile_cleanup_dismissals for select to authenticated using (user_id = (select auth.uid()));
create policy cleanup_insert on public.profile_cleanup_dismissals for insert to authenticated with check (user_id = (select auth.uid()));
create policy cleanup_update on public.profile_cleanup_dismissals for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy cleanup_delete on public.profile_cleanup_dismissals for delete to authenticated using (user_id = (select auth.uid()));
