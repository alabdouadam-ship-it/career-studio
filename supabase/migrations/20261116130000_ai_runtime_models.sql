-- Live no-redeploy AI model overrides managed from /admin/budget.
-- Empty string means "inherit default from Cloud Run environment variables".

alter table public.ai_gemini_key_policy
  add column if not exists ai_model text not null default '',
  add column if not exists ai_fallback_model text not null default '',
  add column if not exists ai_fast_model text not null default '',
  add column if not exists transcription_model text not null default '',
  add column if not exists transcription_fallback_model text not null default '';
