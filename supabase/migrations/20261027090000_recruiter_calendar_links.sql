-- Private links: never exposed through the invitation/public calendar RPC.
create table public.recruiter_calendar_links (
 booking_id uuid primary key references public.calendar_bookings(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 job_id uuid not null references public.recruiter_jobs(id) on delete cascade,
 candidate_id uuid references public.recruiter_candidates(id) on delete cascade,
 revision integer not null default 1
);
alter table public.recruiter_calendar_links enable row level security;
revoke all on public.recruiter_calendar_links from public,anon,authenticated;
grant all on public.recruiter_calendar_links to service_role;
create function public.recruiter_link_booking(p_user uuid,p_booking uuid,p_job uuid,p_candidate uuid,p_revision integer) returns void language plpgsql security definer set search_path='' as $$
declare existing integer;
begin
 if not exists(select 1 from public.account_kinds where user_id=p_user and kind='recruiter') then raise insufficient_privilege; end if;
 perform 1 from public.calendar_bookings where id=p_booking and user_id=p_user for update;
 if not found then raise insufficient_privilege; end if;
 select revision into existing from public.recruiter_calendar_links where booking_id=p_booking;
 if coalesce(existing,0)<>p_revision then raise exception 'STALE' using errcode='40001'; end if;
 if p_job is null then delete from public.recruiter_calendar_links where booking_id=p_booking and user_id=p_user;return;end if;
 perform 1 from public.recruiter_jobs where id=p_job and user_id=p_user for key share;
 if not found then raise insufficient_privilege;end if;
 if p_candidate is not null then
  perform 1 from public.recruiter_candidates where id=p_candidate and job_id=p_job and user_id=p_user for key share;
  if not found then raise insufficient_privilege;end if;
 end if;
 insert into public.recruiter_calendar_links(booking_id,user_id,job_id,candidate_id,revision) values(p_booking,p_user,p_job,p_candidate,p_revision+1)
 on conflict(booking_id) do update set job_id=excluded.job_id,candidate_id=excluded.candidate_id,revision=excluded.revision;
end $$;
revoke all on function public.recruiter_link_booking(uuid,uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.recruiter_link_booking(uuid,uuid,uuid,uuid,integer) to service_role;
alter function public.export_my_personal_data() rename to export_my_personal_data_before_calendar_links;
revoke all on function public.export_my_personal_data_before_calendar_links() from public,anon,authenticated;
create function public.export_my_personal_data() returns jsonb language sql security definer set search_path='' as $$
 select public.export_my_personal_data_before_calendar_links()||jsonb_build_object('recruiter_calendar_links',coalesce((select jsonb_agg(to_jsonb(l)) from public.recruiter_calendar_links l where user_id=auth.uid()),'[]'::jsonb));
$$;
revoke all on function public.export_my_personal_data() from public,anon;
grant execute on function public.export_my_personal_data() to authenticated;
notify pgrst,'reload schema';
