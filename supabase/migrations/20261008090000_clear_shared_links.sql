-- "Delete all saved data" also deletes the owner's sharing links, so a link
-- given to a recruiter stops showing the CV once the data is deleted.
-- Dismissed profile cleanup suggestions go too. Voice usage is kept: it is
-- the rolling daily limit, not career data.
-- Same as the definition in 20261004090000_calendar.sql, plus those two tables.

create or replace function public.clear_career_data()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  perform public.clear_calendar_data();
  delete from public.shared_cvs where user_id = uid;
  delete from public.profile_cleanup_dismissals where user_id = uid;
  delete from public.applications where user_id = uid;
  delete from public.experience_skills where user_id = uid;
  delete from public.experiences where user_id = uid;
  delete from public.education where user_id = uid;
  delete from public.skills where user_id = uid;
  delete from public.credentials where user_id = uid;
  delete from public.hobbies where user_id = uid;
  delete from public.cv_imports where user_id = uid;
  update public.career_profiles set
    name = '', title = '', email = '', phone = '', location = '', website = '', linkedin = '', summary = ''
  where user_id = uid;
  delete from public.document_versions where user_id = uid;
end;
$$;
revoke all on function public.clear_career_data() from public, anon;
grant execute on function public.clear_career_data() to authenticated;
