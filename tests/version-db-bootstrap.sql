-- Run only against an empty disposable local PostgreSQL database.
-- Provides Supabase-compatible auth/roles/extensions stubs without weakening RLS or triggers.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role authenticator nologin;
grant anon, authenticated, service_role to authenticator;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
grant usage on schema extensions to authenticated, anon, service_role;

create schema auth;
create table auth.users(
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_sign_in_at timestamptz,
  deleted_at timestamptz,
  banned_until timestamptz,
  is_sso_user boolean default false,
  raw_user_meta_data jsonb default '{}'::jsonb,
  raw_app_meta_data jsonb default '{}'::jsonb
);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth, public to authenticated, anon, service_role;
grant execute on function auth.uid() to authenticated, anon, service_role;

-- Minimal local pg_cron stub for disposable local DBs that do not bundle pg_cron.
-- Real scheduler execution must be verified separately in a staging environment with pg_cron.
create schema if not exists cron;
create table if not exists cron.job(
  jobid serial primary key,
  jobname text,
  schedule text,
  command text
);
create or replace function cron.schedule(p_name text, p_schedule text, p_command text)
returns bigint language sql as $$
  insert into cron.job(jobname, schedule, command) values(p_name, p_schedule, p_command) returning jobid::bigint
$$;
create or replace function cron.unschedule(p_jobid bigint)
returns boolean language sql as $$
  delete from cron.job where jobid = p_jobid;
  select true
$$;
