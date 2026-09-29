-- Disposable local database only; all migrations applied. Test data rolls back.
begin;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$
declare a timestamptz:=date_trunc('day',now())+interval '7 days 14 hours'; e uuid; fixed uuid; iid uuid; iid2 uuid; tok text; tok2 text; oldtok text;
 bid uuid:=gen_random_uuid(); bid2 uuid:=gen_random_uuid(); r jsonb; p jsonb; invp jsonb; n integer; b public.calendar_bookings;
begin
 perform public.calendar_owner('save_entry',jsonb_build_object('category','availability','title','Private availability title','starts_at',a,'ends_at',a+interval '2 hours','mode','range','duration',30,'notes','PRIVATE_SECRET'));
 select id into e from public.calendar_entries limit 1;
 perform public.calendar_owner('save_entry',jsonb_build_object('category','availability','title','Fixed time','starts_at',a+interval '1 day','ends_at',a+interval '1 day 30 minutes','mode','fixed','duration',30,'notes',''));
 select id into fixed from public.calendar_entries where mode='fixed';
 perform public.calendar_owner('save_entry',jsonb_build_object('category','learning','title','PRIVATE_LEARNING','starts_at',a+interval '1 hour','ends_at',a+interval '90 minutes','mode','range','duration',30,'notes','PRIVATE_NOTES'));
 invp:=jsonb_build_object('label','Recruiter A','company','Acme','active',true,'expires_at',null,'total_limit',3,'active_limit',1,'approval',false,'cutoff_hours',4,'slot_ids',null);
 perform public.calendar_owner('save_invitation',invp);
 select id,token into iid,tok from public.calendar_invitations;
 r:=public.calendar_guest(tok,'read');
 if (r->'invitation') ? 'total_limit' or (r->'invitation') ? 'active_limit' then raise exception 'Quota metadata leak'; end if;
 if (r->>'reservation_limit_reached')::boolean is distinct from false then raise exception 'Empty invitation quota flag'; end if;
 if r::text like '%PRIVATE%' or r::text like '%Private availability%' then raise exception 'Private calendar leak'; end if;
 if exists(select 1 from jsonb_array_elements(r->'slots') s where (s->>'starts_at')::timestamptz=a+interval '1 hour') then raise exception 'Private event did not block availability'; end if;
 p:=jsonb_build_object('id',bid,'slot_id',e,'starts_at',a,'ends_at',a+interval '30 minutes','person','Recruiter','company','Acme','email','','job_title','Engineer','offer_url','','details','Discussion');
 r:=public.calendar_guest(tok,'book',p);
 if r->>'ok'<>'true' then raise exception 'Initial booking failed %',r; end if;
 select * into b from public.calendar_bookings where id=bid;
 if (public.calendar_guest(tok,'read')->>'reservation_limit_reached')::boolean is distinct from true then raise exception 'Full invitation quota flag'; end if;
 if b.status<>'confirmed' then raise exception 'Immediate confirmation failed'; end if;
 r:=public.calendar_guest(tok,'book',p||jsonb_build_object('id',bid2,'starts_at',a+interval '30 minutes','ends_at',a+interval '1 hour'));
 if r->>'error'<>'QUOTA' then raise exception 'Active quota not enforced %',r; end if;
 -- Another invitation cannot overlap a confirmed booking or mutate it.
 perform public.calendar_owner('save_invitation',invp||jsonb_build_object('label','Recruiter B','active_limit',3));
 select id,token into iid2,tok2 from public.calendar_invitations where id<>iid;
 r:=public.calendar_guest(tok2,'book',p||jsonb_build_object('id',bid2));
 if r->>'error'<>'CONFLICT' then raise exception 'Cross-invitation conflict not blocked %',r; end if;
 r:=public.calendar_guest(tok2,'cancel',jsonb_build_object('id',bid,'revision',0));
 if r->>'ok'='true' then raise exception 'Other invitation cancelled booking'; end if;
 if jsonb_array_length(public.calendar_guest(tok2,'read')->'bookings')<>0 then raise exception 'Other bookings leaked'; end if;
 -- Fixed start and duration cannot be changed by recruiter.
 r:=public.calendar_guest(tok,'move',jsonb_build_object('id',bid,'revision',0,'slot_id',fixed,'starts_at',a+interval '1 day 15 minutes','ends_at',a+interval '1 day 45 minutes'));
 if r->>'error'<>'SLOT_UNAVAILABLE' then raise exception 'Fixed start bypass %',r; end if;
 r:=public.calendar_guest(tok,'move',jsonb_build_object('id',bid,'revision',0,'slot_id',fixed,'starts_at',a+interval '1 day','ends_at',a+interval '1 day 30 minutes'));
 if r->>'ok'<>'true' then raise exception 'Move failed %',r; end if;
 if (select count(*) from public.calendar_bookings where invitation_id=iid)<>1 then raise exception 'Move consumed extra quota'; end if;
 if (select jsonb_array_length(history) from public.calendar_bookings where id=bid)<>2 then raise exception 'Move history missing'; end if;
 -- Edits keep the link; inactive links allow timely cancellation but no booking.
 invp:=invp||jsonb_build_object('id',iid,'revision',0,'active',false,'expires_at',a+interval '40 days');
 perform public.calendar_owner('save_invitation',invp);
 if (select token from public.calendar_invitations where id=iid)<>tok then raise exception 'Edit changed token'; end if;
 r:=public.calendar_guest(tok,'book',p||jsonb_build_object('id',bid2));
 if r->>'error'<>'INVITATION_INACTIVE' then raise exception 'Inactive invitation booked'; end if;
 r:=public.calendar_guest(tok,'cancel',jsonb_build_object('id',bid,'revision',1));
 if r->>'ok'<>'true' then raise exception 'Cancellation on inactive link failed %',r; end if;
 perform public.calendar_owner('save_invitation',invp||jsonb_build_object('revision',1,'active',true,'approval',true,'total_limit',1));
 r:=public.calendar_guest(tok,'book',p||jsonb_build_object('id',bid2));
 if r->>'ok'<>'true' then raise exception 'Cancellation did not release quota %',r; end if;
 if (select status from public.calendar_bookings where id=bid2)<>'pending' then raise exception 'Approval option ignored'; end if;
 -- Pending requests don't hold a time; accepting rechecks conflicts.
 r:=public.calendar_guest(tok2,'book',p||jsonb_build_object('id',gen_random_uuid()));
 if r->>'ok'<>'true' then raise exception 'Pending request held time %',r; end if;
 begin
  perform public.calendar_owner('approve',jsonb_build_object('id',bid2,'revision',0));
  raise exception 'Accepted conflicting request';
 exception when raise_exception then if sqlerrm<>'CONFLICT' then raise; end if; end;
 perform public.calendar_owner('decline',jsonb_build_object('id',bid2,'revision',0));
 -- Selected-slot restrictions and expired invitation.
 select revision into n from public.calendar_invitations where id=iid;
 perform public.calendar_owner('save_invitation',invp||jsonb_build_object('revision',n,'active',true,'slot_ids',jsonb_build_array(fixed),'approval',false));
 r:=public.calendar_guest(tok,'book',p||jsonb_build_object('id',gen_random_uuid(),'starts_at',a+interval '30 minutes','ends_at',a+interval '1 hour'));
 if r->>'error'<>'SLOT_UNAVAILABLE' then raise exception 'Selected availability bypass %',r; end if;
 -- Owner scheduling near now bypasses notice; guest modification does not.
 perform public.calendar_owner('book',p||jsonb_build_object('id',gen_random_uuid(),'invitation_id',iid,'slot_id',null,'starts_at',now()+interval '2 hours','ends_at',now()+interval '150 minutes'));
 select * into b from public.calendar_bookings where invitation_id=iid and status='confirmed' order by starts_at limit 1;
 r:=public.calendar_guest(tok,'cancel',jsonb_build_object('id',b.id,'revision',b.revision));
 if r->>'error'<>'DEADLINE' then raise exception 'Cancellation deadline bypass %',r; end if;
 -- Rotating revokes the old capability without deleting linked interviews.
 select revision into n from public.calendar_invitations where id=iid;
 perform public.calendar_owner('rotate',jsonb_build_object('id',iid,'revision',n));
 oldtok:=tok;select token into tok from public.calendar_invitations where id=iid;
 if tok=oldtok then raise exception 'Rotation failed'; end if;
 begin perform public.calendar_guest(oldtok,'read');raise exception 'Old token still works';
 exception when raise_exception then if sqlerrm<>'INVITATION_UNAVAILABLE' then raise; end if;end;
 if jsonb_array_length(public.calendar_guest(tok,'read')->'bookings')<3 then raise exception 'Rotation lost history'; end if;
 -- Ownership and direct RPC helper protections.
 perform set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
 if exists(select 1 from public.calendar_bookings) then raise exception 'Owner RLS leak'; end if;
 begin perform public.calendar_owner('rotate',jsonb_build_object('id',iid,'revision',n+1));raise exception 'Cross-owner edit';
 exception when raise_exception then if sqlerrm<>'STALE' then raise;end if;end;
 perform set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
 -- Attempt throttling persists on invalid mutations too.
 for n in 1..21 loop r:=public.calendar_guest(tok2,'book',p||jsonb_build_object('id',gen_random_uuid(),'person',''));end loop;
 if r->>'error'<>'RATE_LIMIT' then raise exception 'No rate limit %',r;end if;
 perform public.clear_career_data();
 if exists(select 1 from public.calendar_entries) or exists(select 1 from public.calendar_invitations) or exists(select 1 from public.calendar_bookings) then raise exception 'Clear-all retained calendar';end if;
end;$$;
set local role anon;
do $$ begin
 begin perform count(*) from public.calendar_bookings;raise exception 'Anon table read';exception when insufficient_privilege then null;end;
 begin perform public.calendar_owner('read');raise exception 'Anon owner RPC';exception when insufficient_privilege then null;end;
 begin perform public.calendar_change_booking(null,null,true,'book','{}');raise exception 'Helper exposed';exception when insufficient_privilege then null;end;
end;$$;
rollback;
\echo 'Calendar integration tests passed.'
