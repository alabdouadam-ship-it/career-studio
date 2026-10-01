-- Disposable local database only, after all calendar migrations. Rolled back.
begin;
insert into auth.users(id) values ('99999999-1111-4111-8111-111111111111');
insert into public.calendar_invitations(id,user_id,label)
values ('99999999-2222-4222-8222-222222222222','99999999-1111-4111-8111-111111111111','Legacy');
-- Reproduce a row saved before contact validation existed.
alter table public.calendar_bookings disable trigger calendar_booking_contacts;
insert into public.calendar_bookings(id,user_id,invitation_id,starts_at,ends_at,person,company,email,status)
values ('99999999-3333-4333-8333-333333333333','99999999-1111-4111-8111-111111111111',
 '99999999-2222-4222-8222-222222222222',now()+interval '7 days',now()+interval '7 days 30 minutes',E'\t',E'\n','invalid','confirmed');
alter table public.calendar_bookings enable trigger calendar_booking_contacts;
do $$ begin
 begin
  insert into public.calendar_bookings(user_id,starts_at,ends_at,person,company,email,status)
  values ('99999999-1111-4111-8111-111111111111',now(),now()+interval '30 minutes','Alice','Acme','invalid','confirmed');
  raise exception 'Invalid new contact accepted';
 exception when check_violation then null; end;
 begin
  update public.calendar_bookings set person='Alice' where id='99999999-3333-4333-8333-333333333333';
  raise exception 'Partial invalid correction accepted';
 exception when check_violation then null; end;
end $$;
select set_config('test.invitation_token',token,true) from public.calendar_invitations where id='99999999-2222-4222-8222-222222222222';
set local role anon;
do $$ declare result jsonb; begin
 result := public.calendar_guest(current_setting('test.invitation_token'),'cancel',
  '{"id":"99999999-3333-4333-8333-333333333333","revision":0}'::jsonb);
 if result->>'ok' is distinct from 'true' then raise exception 'Legacy guest cancellation failed: %',result; end if;
end $$;
reset role;
do $$ begin
 if not exists(select 1 from public.calendar_bookings where id='99999999-3333-4333-8333-333333333333' and status='cancelled') then
  raise exception 'Cancellation not persisted';
 end if;
end $$;
rollback;
