-- Persist structured cover-letter confirmation questions alongside each application
-- and its document_versions snapshot so unresolved questions survive reload, reopen,
-- tab switching, and version restore without injecting markers into letter_text.
alter table public.applications
  add column if not exists letter_confirmations jsonb not null default '[]'::jsonb
  check (jsonb_typeof(letter_confirmations) = 'array' and octet_length(letter_confirmations::text) <= 8000);

create or replace function public.version_snapshot(entity text, source jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
  from jsonb_each(
    case
      when entity = 'applications' then jsonb_build_object('cv_layout', null, 'letter_confirmations', '[]'::jsonb) || source
      else source
    end
  )
  where key = any(case entity
    when 'career_profiles' then array['name','title','email','phone','location','website','linkedin','summary','driving_license']
    when 'experiences' then array['description']
    when 'applications' then array['tailored_cv','tailored_cv_key','letter_text','letter_generated','letter_key','letter_confirmations','cv_theme','cv_structure','show_linkedin_qr','document_language','cv_layout']
    else array[]::text[] end);
$$;

revoke all on function public.version_snapshot(text, jsonb) from public, anon;
grant execute on function public.version_snapshot(text, jsonb) to authenticated;

notify pgrst, 'reload schema';
