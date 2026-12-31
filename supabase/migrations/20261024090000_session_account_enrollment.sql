-- Session-scoped enrollment: no user ID accepted from the caller.
create function public.enroll_my_account_kind(p_kind text) returns text
language plpgsql security definer set search_path='' as $$
declare caller uuid:=auth.uid();
begin
 if caller is null or not exists(
   select 1 from auth.users where id=caller and email_confirmed_at is not null
   and deleted_at is null and (banned_until is null or banned_until<=now())
 ) then raise exception 'Verified session required' using errcode='42501'; end if;
 if exists(select 1 from public.account_access where user_id=caller and mode='account')
 or exists(select 1 from public.account_deletion_requests where user_id=caller and cancelled_at is null)
 then raise exception 'Account unavailable' using errcode='42501'; end if;
 -- Existing helper locks by email and returns the immutable existing kind.
 return public.enroll_account_kind(caller,p_kind);
end $$;
revoke all on function public.enroll_my_account_kind(text) from public,anon,authenticated;
grant execute on function public.enroll_my_account_kind(text) to authenticated;

-- Keep all prior account restrictions; allow an untyped session to enroll itself.
create or replace function public.enforce_account_access() returns void language plpgsql stable security definer set search_path='' as $$
declare path text:=coalesce(current_setting('request.path',true),''); k text;
begin
 perform public.enforce_account_access_before_recruiter();
 if auth.uid() is null then return; end if;
 k:=public.my_account_kind();
 if path in ('/rpc/my_account_kind','/rpc/enroll_my_account_kind') then return; end if;
 if k is null then raise exception 'Account type required' using errcode='42501'; end if;
 if k='recruiter' and path not in ('/recruiter_jobs','/recruiter_candidates','/recruiter_events','/privacy_requests','/privacy_request_messages','/rpc/account_access_status','/rpc/ai_service_available','/rpc/reserve_ai_attempt','/rpc/reserve_voice_seconds','/rpc/return_voice_seconds','/rpc/export_my_personal_data','/rpc/submit_support_request','/rpc/reply_support_request','/rpc/my_account_deletion','/rpc/change_my_account_deletion','/rpc/touch_account_activity') then raise exception 'Candidate space unavailable' using errcode='42501'; end if;
end $$;

notify pgrst, 'reload schema';
