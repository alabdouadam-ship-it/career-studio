-- Appointment contact details are checked by the database too, not only by the
-- app: the public booking function can be called directly with an invitation
-- link, so the person and company must contain a visible character and the
-- email, when given, must look like an address. These rules are looser than
-- the app's own validation, so nothing the app accepts is refused here.
-- NOT VALID: existing rows are not rechecked (the app already validated them);
-- every new or changed appointment is.

alter table public.calendar_bookings
  add constraint calendar_bookings_person_visible check (person ~ '[^[:space:]]') not valid,
  add constraint calendar_bookings_company_visible check (company ~ '[^[:space:]]') not valid,
  add constraint calendar_bookings_email_format
    check (email = '' or email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') not valid;
