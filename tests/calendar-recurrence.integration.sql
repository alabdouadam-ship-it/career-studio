-- Isolated migrated database only. No data survives rollback.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at) values('90444444-4444-4444-8444-444444444444','calendar-series@example.invalid',now());
insert into public.private_signup_invitations(email) values('calendar-series@example.invalid');
select public.enroll_account_kind('90444444-4444-4444-8444-444444444444','candidate');
select set_config('request.jwt.claim.sub','90444444-4444-4444-8444-444444444444',true);
set local role authenticated;
do $$
declare base timestamptz:=date_trunc('day',now())+interval '2 days 14 hours';
 common jsonb:='{"category":"availability","mode":"fixed","duration":60,"title":"Interview","notes":"","availability_group":"Initial chat"}';
 first_slot jsonb; second_slot jsonb; result jsonb;
begin
 first_slot:=common||jsonb_build_object('starts_at',base,'ends_at',base+interval '1 hour');
 second_slot:=common||jsonb_build_object('starts_at',base+interval '1 day','ends_at',base+interval '1 day 1 hour');
 result:=public.calendar_create_series(jsonb_build_object('entries',jsonb_build_array(first_slot,second_slot)));
 assert (result->>'created')::int=2;
 result:=public.calendar_create_series(jsonb_build_object('entries',jsonb_build_array(first_slot,second_slot)));
 assert (result->>'created')::int=0 and (result->>'skipped')::int=2,'Retry duplicated slots';
 begin
  perform public.calendar_create_series(jsonb_build_object('entries',jsonb_build_array(
   common||jsonb_build_object('starts_at',base+interval '2 days','ends_at',base+interval '2 days 1 hour'),
   common||jsonb_build_object('starts_at',base+interval '30 minutes','ends_at',base+interval '90 minutes')
  )));
  raise exception 'Expected overlap rejection';
 exception when raise_exception then
  if SQLERRM<>'SERIES_CONFLICT' then raise;end if;
 end;
 assert jsonb_array_length(public.calendar_owner('read')->'entries')=2,'Partial series was saved';
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.calendar_create_series('{"entries":[]}');raise exception 'Anonymous series allowed';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
