-- Per-document appearance; existing documents retain their original layout.
alter table public.applications add column cv_layout jsonb check (cv_layout is null or (jsonb_typeof(cv_layout) = 'object' and octet_length(cv_layout::text) <= 2000));
create or replace function public.version_snapshot(entity text, source jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(key,value), '{}'::jsonb)
  from jsonb_each(case when entity = 'applications' then jsonb_build_object('cv_layout',null) || source else source end) where key = any(case entity
    when 'career_profiles' then array['name','title','email','phone','location','website','linkedin','summary']
    when 'experiences' then array['description']
    when 'applications' then array['tailored_cv','tailored_cv_key','letter_text','letter_generated','letter_key','cv_theme','cv_structure','show_linkedin_qr','document_language','cv_layout']
    else array[]::text[] end);
$$;
revoke all on function public.version_snapshot(text,jsonb) from public, anon;
grant execute on function public.version_snapshot(text,jsonb) to authenticated;
