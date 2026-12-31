-- Expand product_events check constraint to capture top-of-funnel (landing_viewed, signup_started)
-- and retention (session_started) events without third-party cookies.

do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.product_events'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%event_name%'
  loop
    execute format('alter table public.product_events drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.product_events
  add constraint product_events_event_name_check check (
    event_name in (
      'landing_viewed',
      'signup_started',
      'signup_completed',
      'session_started',
      'cv_import_succeeded',
      'cv_import_failed',
      'offer_analyzed',
      'documents_generated',
      'document_exported',
      'points_insufficient_seen',
      'checkout_started',
      'checkout_completed'
    )
  );
