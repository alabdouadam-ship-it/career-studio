-- Disposable local database; all test records roll back.
begin;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111');
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
insert into public.calendar_entries(id,user_id,category,title,starts_at,ends_at,duration)
 values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',auth.uid(),'availability','Slot',date_trunc('day',now())+interval '7 days 14 hours',date_trunc('day',now())+interval '7 days 16 hours',30);
insert into public.calendar_invitations(id,user_id,label,approval,total_limit,active_limit)
 values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',auth.uid(),'Recruiter',true,1,1);
insert into public.calendar_bookings(id,user_id,invitation_id,starts_at,ends_at,person,company,status)
 values('cccccccc-cccc-4ccc-8ccc-cccccccccccc',auth.uid(),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',now()-interval '2 days',now()-interval '2 days'+interval '30 minutes','Alice','Acme','pending');
set local role authenticated;
do $$ declare tok text; r jsonb; a timestamptz; fresh uuid:=gen_random_uuid(); oldid uuid:='cccccccc-cccc-4ccc-8ccc-cccccccccccc'; begin
 select token into tok from public.calendar_invitations limit 1;
 select starts_at into a from public.calendar_entries limit 1;
 if (public.calendar_guest(tok,'read')->>'reservation_limit_reached')::boolean then raise exception 'Past request consumed quota'; end if;
 begin
  perform public.calendar_owner('approve',jsonb_build_object('id',oldid,'revision',0));
  raise exception 'Past approval allowed';
 exception when raise_exception then if sqlerrm<>'REQUEST_PASSED' then raise; end if; end;
 begin
  perform public.calendar_owner('complete',jsonb_build_object('id',oldid,'revision',0));
  raise exception 'Pending completion allowed';
 exception when raise_exception then if sqlerrm<>'NOT_CONFIRMED' then raise; end if; end;
 r:=public.calendar_guest(tok,'book',jsonb_build_object('id',fresh,'slot_id','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','starts_at',a,'ends_at',a+interval '30 minutes','person','Bob','company','Acme'));
 if r->>'ok' is distinct from 'true' then raise exception 'New booking blocked %',r; end if;
 begin
  perform public.calendar_owner('move',jsonb_build_object('id',oldid,'revision',0,'slot_id',null,'starts_at',a+interval '1 hour','ends_at',a+interval '90 minutes'));
  raise exception 'Past request bypassed quota on move';
 exception when raise_exception then if sqlerrm<>'QUOTA' then raise; end if; end;
 perform public.calendar_owner('cancel',jsonb_build_object('id',fresh,'revision',0));
 perform public.calendar_owner('move',jsonb_build_object('id',oldid,'revision',0,'slot_id',null,'starts_at',a,'ends_at',a+interval '30 minutes'));
 if (select status from public.calendar_bookings where id=oldid)<>'pending' then raise exception 'Move approved request'; end if;
 perform public.calendar_owner('approve',jsonb_build_object('id',oldid,'revision',1));
 if (select status from public.calendar_bookings where id=oldid)<>'confirmed' then raise exception 'Explicit approval failed'; end if;
end $$;
reset role;
-- A selected availability is deleted, then the invitation is disabled with the same link.
insert into public.calendar_entries(id,user_id,category,title,starts_at,ends_at,duration)
 values('dddddddd-dddd-4ddd-8ddd-dddddddddddd',auth.uid(),'availability','Removed slot',now()+interval '10 days',now()+interval '10 days 1 hour',30);
insert into public.calendar_invitations(id,user_id,label,slot_ids)
 values('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',auth.uid(),'Restricted',array['dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid]);
set local role authenticated;
do $$ declare p jsonb; tok text; begin
 select to_jsonb(i),token into p,tok from public.calendar_invitations i where id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 perform public.calendar_owner('delete_entry','{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","revision":0}');
 perform public.calendar_owner('save_invitation',p||'{"active":false}'::jsonb);
 if not exists(select 1 from public.calendar_invitations where id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' and not active and token=tok and slot_ids='{}'::uuid[]) then raise exception 'Obsolete restriction was not safely removed'; end if;
end $$;
rollback;
