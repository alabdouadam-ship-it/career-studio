-- Read-only available balance, matching the wallet: unexpired lot remainder.
-- Do not call points_wallet here: viewing the directory must not grant points.
create or replace function public.admin_presence_members(p_ids uuid[] default '{}', p_emails text[] default '{}')
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('checkedAt',now(),'members',coalesce(jsonb_agg(jsonb_build_object(
  'id',u.id,'email',lower(trim(u.email)),
  'online',coalesce(a.presence_seen_at>=now()-interval '5 minutes',false),
  'balance',(select coalesce(sum(l.remaining),0) from public.points_lots l where l.user_id=u.id and l.expires_at>now())
 )),'[]'::jsonb))
 from auth.users u left join public.account_activity a on a.user_id=u.id
 where u.deleted_at is null and (u.id=any(p_ids) or lower(trim(u.email))=any(p_emails));
$$;
revoke all on function public.admin_presence_members(uuid[],text[]) from public,anon,authenticated;
grant execute on function public.admin_presence_members(uuid[],text[]) to service_role;
notify pgrst,'reload schema';
