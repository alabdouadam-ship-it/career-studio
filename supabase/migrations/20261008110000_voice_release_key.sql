-- Voice usage can no longer be given back from the browser.
-- Before: release_voice_seconds(claim_id) was callable by any signed-in user,
-- who could read their own claim ids and delete their usage, so the daily
-- limit never filled. Now the server reserves seconds with
-- reserve_voice_seconds, which returns a random key along with the claim id;
-- only that key (kept by the server for the request, never readable from the
-- table) lets return_voice_seconds give the seconds back after a failed
-- transcription.
-- Additive: one nullable column; existing usage rows are unchanged.

alter table public.voice_usage add column release_key uuid;

-- Users still read their own usage, but not the release keys.
revoke select on public.voice_usage from authenticated;
grant select (id, user_id, seconds, created_at) on public.voice_usage to authenticated;

create function public.reserve_voice_seconds(requested integer, daily_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  used integer;
  claim_id bigint;
  claim_key uuid := gen_random_uuid();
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
  insert into public.voice_usage (user_id, seconds, release_key) values (uid, requested, claim_key) returning id into claim_id;
  return jsonb_build_object('id', claim_id, 'key', claim_key);
end;
$$;

-- Gives the seconds back when the transcription failed: only a recent claim of
-- the caller, and only with the key returned when it was reserved.
create function public.return_voice_seconds(claim_id bigint, claim_key uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.voice_usage
  where id = claim_id and user_id = (select auth.uid())
    and release_key is not null and release_key = claim_key
    and created_at > now() - interval '15 minutes';
$$;

revoke all on function public.reserve_voice_seconds(integer, integer) from public, anon;
revoke all on function public.return_voice_seconds(bigint, uuid) from public, anon;
grant execute on function public.reserve_voice_seconds(integer, integer) to authenticated;
grant execute on function public.return_voice_seconds(bigint, uuid) to authenticated;

-- The previous functions are no longer callable: the old release took no key.
revoke all on function public.claim_voice_seconds(integer, integer) from public, anon, authenticated;
revoke all on function public.release_voice_seconds(bigint) from public, anon, authenticated;
