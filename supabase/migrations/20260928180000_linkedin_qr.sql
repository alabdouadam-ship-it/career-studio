-- Whether the CV of this application shows a QR code for the LinkedIn profile.
alter table public.applications
  add column show_linkedin_qr boolean not null default false;
