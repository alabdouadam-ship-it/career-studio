-- Language of an application's documents (CV and letter), independent of the
-- interface language. Existing applications keep French, the previous default.
-- Additive: one column with a default; existing rows are not otherwise changed.

alter table public.applications add column document_language text not null default 'fr'
  check (document_language in ('fr','en'));

-- Versions of an application also keep the language its documents were written in.
-- Same as 20261002090000_document_versions.sql, plus document_language.
create or replace function public.version_snapshot(entity text, source jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(key,value), '{}'::jsonb)
  from jsonb_each(source) where key = any(case entity
    when 'career_profiles' then array['name','title','email','phone','location','website','linkedin','summary']
    when 'experiences' then array['description']
    when 'applications' then array['tailored_cv','tailored_cv_key','letter_text','letter_generated','letter_key','cv_theme','cv_structure','show_linkedin_qr','document_language']
    else array[]::text[] end);
$$;
revoke all on function public.version_snapshot(text,jsonb) from public, anon;
grant execute on function public.version_snapshot(text,jsonb) to authenticated;
