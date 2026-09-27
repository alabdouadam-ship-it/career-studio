-- History of work done on applications: every AI match analysis, tailored CV,
-- and motivation letter is recorded with its date, the job it targeted, and
-- its result. Entries are immutable; they are removed with their application.

alter table public.applications add constraint applications_id_user_key unique (id, user_id);

create table public.application_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  application_id uuid not null,
  kind text not null check (kind in ('match_report', 'tailored_cv', 'letter')),
  -- 'ai' for AI results; 'template' for the basic letter used when AI was unavailable.
  method text not null default 'ai' check (method in ('ai', 'template')),
  -- The job as it was when the entry was created.
  job_title text not null default '' check (char_length(job_title) <= 300),
  company text not null default '' check (char_length(company) <= 300),
  job_offer text not null default '' check (char_length(job_offer) <= 60000),
  score integer check (score between 0 and 100),
  verdict text check (verdict in ('apply', 'prepare_then_apply', 'not_recommended')),
  content jsonb check (content is null or octet_length(content::text) <= 200000),
  letter_text text not null default '' check (char_length(letter_text) <= 30000),
  created_at timestamptz not null default now(),
  foreign key (application_id, user_id) references public.applications (id, user_id) on delete cascade
);
create index application_events_user_created_idx on public.application_events (user_id, created_at desc);
create index application_events_application_idx on public.application_events (application_id, created_at desc);

alter table public.application_events enable row level security;
revoke all on table public.application_events from anon;
-- No update: history entries are never edited.
grant select, insert, delete on table public.application_events to authenticated;
create policy application_events_select_own on public.application_events
  for select to authenticated using (user_id = (select auth.uid()));
create policy application_events_insert_own on public.application_events
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy application_events_delete_own on public.application_events
  for delete to authenticated using (user_id = (select auth.uid()));
