-- Optional multi-device archive flag for candidate applications (CAND-01).
alter table public.applications
  add column if not exists archived boolean not null default false;
