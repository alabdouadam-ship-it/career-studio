create table public.privacy_requests (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('access','rectification','erasure','restriction','objection')),
 status text not null default 'received' check(status in ('received','processing','completed')),
 created_at timestamptz not null default now(),
 completed_at timestamptz
);
create unique index privacy_request_open on public.privacy_requests(user_id,kind) where status <> 'completed';
alter table public.privacy_requests enable row level security;
revoke all on public.privacy_requests from anon, authenticated;
grant select on public.privacy_requests to authenticated;
grant insert (user_id,kind) on public.privacy_requests to authenticated;
grant all on public.privacy_requests to service_role;
create policy privacy_read on public.privacy_requests for select to authenticated using(user_id=(select auth.uid()));
create policy privacy_create on public.privacy_requests for insert to authenticated with check(user_id=(select auth.uid()));

-- One database snapshot; no client-selected table, owner or SQL identifier.
create function public.export_my_personal_data() returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); name text; rows jsonb; result jsonb:='{}';
begin
 if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
 foreach name in array array['career_profiles','cv_imports','experiences','education','skills','experience_skills','credentials','hobbies','applications','application_events','application_tracking','profile_cleanup_dismissals','document_versions','calendar_entries','calendar_invitations','calendar_bookings','shared_cvs','voice_usage','ai_usage','points_accounts','points_lots','points_operations','points_ledger','privacy_requests'] loop
  execute format('select coalesce(jsonb_agg(to_jsonb(t) - ''claim'' - ''release_key'' - ''refund_secret'' - ''token'' - ''request_hash''), ''[]''::jsonb) from public.%I t where user_id=$1',name) into rows using uid;
  result:=result||jsonb_build_object(name,rows);
 end loop;
 select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) into rows from public.points_allocations a join public.points_operations o on o.id=a.operation_id where o.user_id=uid;
 return result||jsonb_build_object('points_allocations',rows);
end $$;
revoke all on function public.export_my_personal_data() from public,anon;
grant execute on function public.export_my_personal_data() to authenticated;
