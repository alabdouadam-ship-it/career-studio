-- Shared links: when the current version was published, with which settings,
-- and a fingerprint of the published documents, so the owner can see whether
-- the documents changed since and update the same link.
-- Additive: existing links get their last change as publication date.

alter table public.shared_cvs add column published_at timestamptz;
update public.shared_cvs set published_at = updated_at where published_at is null;
alter table public.shared_cvs alter column published_at set default now();
alter table public.shared_cvs alter column published_at set not null;
-- Documents to share, CV version, shown fields, display, source application (no document content).
alter table public.shared_cvs add column settings jsonb not null default '{}'
  check (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 10000);
alter table public.shared_cvs add column fingerprint text not null default ''
  check (char_length(fingerprint) <= 64);

-- Public read with the publication date, for "Version of <date>" on the shared page.
-- read_shared_cv stays unchanged for older deployments.
create function public.read_shared_cv_published(share_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('snapshot', snapshot, 'published_at', published_at) from public.shared_cvs
  where token = share_token and active = true and share_token ~ '^[a-f0-9]{64}$'
  limit 1;
$$;
revoke all on function public.read_shared_cv_published(text) from public;
grant execute on function public.read_shared_cv_published(text) to anon, authenticated;
