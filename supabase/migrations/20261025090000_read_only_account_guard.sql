-- Older deployed versions updated account_activity inside this request guard.
-- PostgREST runs GETs and STABLE RPCs in read-only transactions. Guards must
-- only validate access. Activity is recorded by the dedicated authenticated
-- touch_account_activity RPC, called by the application.
create or replace function public.enforce_account_access_before_engine() returns void
language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); access_mode text; path text:=coalesce(current_setting('request.path',true),''); pending boolean;
begin
 if who is null then return; end if;
 select mode into access_mode from public.account_access where user_id=who;
 select exists(select 1 from public.account_deletion_requests where user_id=who and cancelled_at is null) into pending;
 if (access_mode='account' or pending) and path not in
 ('/rpc/account_access_status','/rpc/export_my_personal_data','/privacy_requests','/privacy_request_messages','/rpc/submit_support_request','/rpc/reply_support_request','/rpc/my_account_deletion','/rpc/change_my_account_deletion')
 then raise exception 'Account access is suspended.' using errcode='42501'; end if;
 if access_mode in ('ai','account') and path in ('/rpc/reserve_ai_attempt','/rpc/reserve_voice_seconds','/rpc/claim_voice_seconds') then raise exception 'AI access is suspended.' using errcode='42501'; end if;

end $$;


revoke all on function public.enforce_account_access_before_engine() from public,anon,authenticated;
notify pgrst, 'reload schema';
