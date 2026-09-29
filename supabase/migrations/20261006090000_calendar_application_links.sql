-- Interviews linked to applications.
-- An appointment (calendar_bookings row) can point to one of the owner's
-- applications. The link is private: recruiters never see it (calendar_guest
-- below removes it), it is not written to the appointment history (which
-- recruiters can read), and it does not change the appointment's revision, so
-- a recruiter's pending move is not made stale by it.
-- Additive: existing appointments start unlinked; no other data changes.

alter table public.calendar_bookings add column application_id uuid;
-- Same owner only (composite key); deleting the application only removes the link.
alter table public.calendar_bookings
  add constraint calendar_bookings_application_fk
  foreign key (application_id, user_id) references public.applications (id, user_id)
  on delete set null (application_id);
create index calendar_bookings_application on public.calendar_bookings (application_id) where application_id is not null;

-- Links (or unlinks, with application = null) an appointment of the caller.
create or replace function public.calendar_link_application(booking uuid, application uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid();
begin
 if uid is null then raise exception 'AUTH_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,771));
 if application is not null and not exists(select 1 from public.applications where id=application and user_id=uid) then
  raise exception 'APPLICATION_UNAVAILABLE';
 end if;
 update public.calendar_bookings set application_id=application where id=booking and user_id=uid;
 if not found then raise exception 'BOOKING_UNAVAILABLE'; end if;
 return jsonb_build_object('ok',true);
end; $$;
revoke all on function public.calendar_link_application(uuid,uuid) from public, anon;
grant execute on function public.calendar_link_application(uuid,uuid) to authenticated;

-- Same as 20261005090000_calendar_private_quotas.sql, except that the private
-- application link is removed from the appointments returned to recruiters.
create or replace function public.calendar_guest(token_value text, action text default 'read', p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare inv public.calendar_invitations; ex uuid; result jsonb;
begin
 if token_value !~ '^[a-f0-9]{64}$' then raise exception 'INVITATION_UNAVAILABLE'; end if;
 select * into inv from public.calendar_invitations where token=token_value;
 if not found then raise exception 'INVITATION_UNAVAILABLE'; end if;
 perform pg_advisory_xact_lock(hashtextextended(inv.user_id::text,771));
 -- Recheck the capability after waiting for a concurrent rotation/edit.
 select * into inv from public.calendar_invitations where token=token_value;
 if not found then raise exception 'INVITATION_UNAVAILABLE'; end if;
 if action='read' then
  ex:=(p->>'booking_id')::uuid;
  if ex is not null and not exists(select 1 from public.calendar_bookings where id=ex and invitation_id=inv.id) then raise exception 'BOOKING_UNAVAILABLE'; end if;
  return jsonb_build_object('reservation_limit_reached', (select count(*) filter(where status in ('pending','confirmed','completed')) >= inv.total_limit or count(*) filter(where status='pending' or (status='confirmed' and ends_at>now())) >= inv.active_limit from public.calendar_bookings where invitation_id=inv.id), 'invitation',jsonb_build_object('label',inv.label,'company',inv.company,'active',inv.active,'expires_at',inv.expires_at,'approval',inv.approval,'cutoff_hours',inv.cutoff_hours),
   'slots',public.calendar_available(inv,ex),
   'bookings',coalesce((select jsonb_agg(to_jsonb(b)-'user_id'-'invitation_id'-'application_id' order by starts_at) from public.calendar_bookings b where invitation_id=inv.id),'[]'));
 end if;
 if action not in ('book','move','cancel') then raise exception 'INVALID'; end if;
 if inv.rate_since<now()-interval '10 minutes' then
  update public.calendar_invitations set rate_since=now(),rate_count=1 where id=inv.id;
 elsif inv.rate_count>=20 then return jsonb_build_object('error','RATE_LIMIT');
 else update public.calendar_invitations set rate_count=rate_count+1 where id=inv.id; end if;
 -- Count unsuccessful attempts too, without committing a partially written booking.
 begin
  result:=public.calendar_change_booking(inv.user_id,inv.id,false,action,p);
  return jsonb_build_object('ok',true);
 exception when others then
  return jsonb_build_object('error',case when sqlerrm in ('STALE','QUOTA','CONFLICT','DEADLINE','INVALID_TIME','SLOT_UNAVAILABLE','INVITATION_INACTIVE','BOOKING_CLOSED','DUPLICATE') then sqlerrm else 'INVALID' end);
 end;
end; $$;
revoke all on function public.calendar_guest(text,text,jsonb) from public;
grant execute on function public.calendar_guest(text,text,jsonb) to anon,authenticated;
