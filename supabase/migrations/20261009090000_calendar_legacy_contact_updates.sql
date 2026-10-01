-- Validate contacts on creation or contact edits, while allowing legacy rows
-- to be cancelled, moved or approved without rewriting their contact details.
alter table public.calendar_bookings
  drop constraint calendar_bookings_person_visible,
  drop constraint calendar_bookings_company_visible,
  drop constraint calendar_bookings_email_format;

create function public.calendar_check_booking_contacts()
returns trigger language plpgsql set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' then
    if row(new.person, new.company, new.email) is not distinct from row(old.person, old.company, old.email) then
      return new;
    end if;
  end if;
  if new.person !~ '[^[:space:]]' or new.company !~ '[^[:space:]]'
     or (new.email <> '' and new.email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'Invalid booking contact details' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.calendar_check_booking_contacts() from public, anon, authenticated;
create trigger calendar_booking_contacts
  before insert or update on public.calendar_bookings
  for each row execute function public.calendar_check_booking_contacts();
