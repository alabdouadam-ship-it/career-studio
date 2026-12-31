-- One transaction and the same owner lock as bookings. Retries skip duplicates.
create function public.calendar_create_series(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); item jsonb; a timestamptz; b timestamptz; minutes integer;
 created integer:=0; skipped integer:=0; earliest timestamptz; latest timestamptz;
begin
 if who is null or not public.account_is_active() then raise exception 'AUTH_REQUIRED'; end if;
 if jsonb_typeof(p->'entries') is distinct from 'array' then raise exception 'INVALID_INPUT'; end if;
 if jsonb_array_length(p->'entries') not between 1 and 180 then raise exception 'INVALID_INPUT'; end if;
 perform pg_advisory_xact_lock(hashtextextended(who::text,771));
 for item in select value from jsonb_array_elements(p->'entries') loop
  if item ? 'id' or item ? 'revision' or item->>'category' is distinct from 'availability' or item->>'mode' is distinct from 'fixed' then raise exception 'INVALID_INPUT'; end if;
  a:=(item->>'starts_at')::timestamptz; b:=(item->>'ends_at')::timestamptz; minutes:=(item->>'duration')::integer;
  if a is null or b is null or not isfinite(a) or not isfinite(b) or a<=now() or minutes is null or minutes not between 15 and 240 or minutes%5<>0 or b<>a+minutes*interval '1 minute' then raise exception 'INVALID_TIME'; end if;
  earliest:=least(earliest,a);latest:=greatest(latest,a);
  if latest-earliest>interval '367 days' then raise exception 'INVALID_TIME';end if;
  if exists(select 1 from public.calendar_entries e where e.user_id=who and e.category='availability' and e.mode='fixed'
   and e.starts_at=a and e.ends_at=b and e.duration=minutes and e.title=trim(item->>'title')
   and e.notes=coalesce(item->>'notes','') and e.availability_group=coalesce(trim(item->>'availability_group'),'')) then
   skipped:=skipped+1;continue;
  end if;
  if public.calendar_conflict(who,a,b,null,null) or exists(select 1 from public.calendar_entries e where e.user_id=who and e.starts_at<b and e.ends_at>a) then raise exception 'SERIES_CONFLICT';end if;
  perform public.calendar_owner('save_entry',item);
  created:=created+1;
 end loop;
 return jsonb_build_object('created',created,'skipped',skipped);
end $$;
revoke all on function public.calendar_create_series(jsonb) from public,anon;
grant execute on function public.calendar_create_series(jsonb) to authenticated;
notify pgrst,'reload schema';
