-- A name for each application, typed by the user or suggested by AI.
-- An empty name means the application is unnamed.
alter table public.applications
  add column name text not null default '' check (char_length(name) <= 120);
