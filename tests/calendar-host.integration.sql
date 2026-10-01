-- Run against a disposable database with calendar migrations applied.
begin;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111');
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
insert into public.calendar_invitations(id,user_id,label)
 values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',auth.uid(),'Recruiter');
set local role authenticated;
do $$ declare p jsonb; tok text; guest jsonb; begin
 select to_jsonb(i),token into p,tok from public.calendar_invitations i where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 guest:=public.calendar_guest(tok,'read')->'invitation';
 if guest->>'host_name'<>'' or guest->>'host_email'<>'' then raise exception 'Legacy contact was published automatically'; end if;
 perform public.calendar_owner('save_invitation',p||'{"host_name":"Candidate","host_email":"contact@example.com"}'::jsonb);
 guest:=public.calendar_guest(tok,'read')->'invitation';
 if guest->>'host_name'<>'Candidate' or guest->>'host_email'<>'contact@example.com' then raise exception 'Explicit contact missing'; end if;
 if guest ? 'user_id' or guest ? 'token' or guest ? 'total_limit' then raise exception 'Private metadata leaked'; end if;
 -- Older clients can edit invitation settings without clearing the published contact.
 select to_jsonb(i)-'host_name'-'host_email' into p from public.calendar_invitations i where token=tok;
 perform public.calendar_owner('save_invitation',p||'{"active":false}'::jsonb);
 guest:=public.calendar_guest(tok,'read')->'invitation';
 if guest->>'host_email'<>'contact@example.com' then raise exception 'Old client erased contact'; end if;
 select to_jsonb(i) into p from public.calendar_invitations i where token=tok;
 begin
  perform public.calendar_owner('save_invitation',p||'{"host_email":"bad"}'::jsonb);
  raise exception 'Invalid contact accepted';
 exception when check_violation then null; end;
 -- Another owner must not edit the identity through the RPC.
 perform set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
 begin
  perform public.calendar_owner('save_invitation',p||'{"host_name":"Intruder"}'::jsonb);
  raise exception 'Other owner edited contact';
 exception when raise_exception then if sqlerrm<>'STALE' then raise; end if; end;
 perform set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
 -- Removing the optional email revokes its display without changing the link.
 perform public.calendar_owner('save_invitation',p||'{"host_email":""}'::jsonb);
 if public.calendar_guest(tok,'read')->'invitation'->>'host_email'<>'' then raise exception 'Contact removal failed'; end if;
end $$;
rollback;
