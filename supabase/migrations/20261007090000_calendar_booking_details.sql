-- Correcting an appointment's information without cancelling it.
-- The owner can change the person, company, contact details, job title, offer
-- link and practical details of an open appointment (awaiting approval,
-- confirmed, or completed). The time and status do not change. The change is
-- recorded in the appointment history (which the recruiter can see) and bumps
-- the revision, so a recruiter working on an older copy is asked to refresh.
-- Additive: a new function only; no data changes.

create or replace function public.calendar_update_booking(booking uuid, expected_revision integer, p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); b public.calendar_bookings;
begin
 if uid is null then raise exception 'AUTH_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,771));
 select * into b from public.calendar_bookings where id=booking and user_id=uid for update;
 if not found then raise exception 'BOOKING_UNAVAILABLE'; end if;
 if b.revision is distinct from expected_revision then raise exception 'STALE'; end if;
 if b.status not in ('pending','confirmed','completed') then raise exception 'BOOKING_CLOSED'; end if;
 -- Table constraints check the lengths; required names must not be blank.
 if coalesce(btrim(p->>'person'),'')='' or coalesce(btrim(p->>'company'),'')='' then raise exception 'INVALID'; end if;
 update public.calendar_bookings set
   person=btrim(p->>'person'), company=btrim(p->>'company'), email=btrim(coalesce(p->>'email','')),
   job_title=btrim(coalesce(p->>'job_title','')), offer_url=btrim(coalesce(p->>'offer_url','')), details=coalesce(p->>'details',''),
   revision=revision+1,
   history=history||jsonb_build_array(jsonb_build_object('at',clock_timestamp(),'action','edit','by','owner'))
 where id=booking returning * into b;
 return jsonb_build_object('ok',true,'revision',b.revision);
end; $$;
revoke all on function public.calendar_update_booking(uuid,integer,jsonb) from public, anon;
grant execute on function public.calendar_update_booking(uuid,integer,jsonb) to authenticated;
