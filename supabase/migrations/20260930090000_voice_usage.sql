-- Voice-assisted experience entry.
-- Records how many seconds of audio each user sent for transcription, so the
-- server can cap transcription costs per rolling 24 hours. No audio and no
-- transcript are stored: only a duration and a time.
-- Additive only: no existing table, profile, application, or history row is changed.

create table public.voice_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  seconds integer not null check (seconds between 1 and 3600),
  created_at timestamptz not null default now()
);
create index voice_usage_user_time_idx on public.voice_usage (user_id, created_at desc);

alter table public.voice_usage enable row level security;
revoke all on public.voice_usage from anon, authenticated;
-- Users can read their own usage; rows are only written through the functions below,
-- so usage cannot be deleted to reset the limit.
grant select on public.voice_usage to authenticated;
create policy voice_usage_select on public.voice_usage
  for select to authenticated using (user_id = (select auth.uid()));

-- Reserves seconds before a transcription. Raises CS429 when the rolling
-- 24-hour limit would be exceeded. Returns the reservation id.
create or replace function public.claim_voice_seconds(requested integer, daily_limit integer)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  used integer;
  claim_id bigint;
begin
  if uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if requested is null or requested < 1 or requested > 3600 or daily_limit is null or daily_limit < 1 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  -- One claim at a time per user, so parallel requests cannot pass the limit together.
  perform pg_advisory_xact_lock(hashtextextended('voice_usage:' || uid::text, 0));
  select coalesce(sum(seconds), 0) into used
    from public.voice_usage
    where user_id = uid and created_at > now() - interval '24 hours';
  if used + requested > daily_limit then
    raise exception 'Voice limit reached' using errcode = 'CS429';
  end if;
  insert into public.voice_usage (user_id, seconds) values (uid, requested) returning id into claim_id;
  return claim_id;
end;
$$;

-- Gives the seconds back when the transcription failed (only a recent claim of the caller).
create or replace function public.release_voice_seconds(claim_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.voice_usage
  where id = claim_id and user_id = (select auth.uid()) and created_at > now() - interval '15 minutes';
$$;

revoke all on function public.claim_voice_seconds(integer, integer) from public, anon;
revoke all on function public.release_voice_seconds(bigint) from public, anon;
grant execute on function public.claim_voice_seconds(integer, integer) to authenticated;
grant execute on function public.release_voice_seconds(bigint) to authenticated;
