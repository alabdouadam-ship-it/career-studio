-- Partage & Vitrine v1 (Job-Seeker Release):
-- 1) Additive link expiration, hashed passcode + session version, and server-side passcode rate limiting on public.shared_cvs.
-- 2) Isolated per-link aggregate analytics for shared documents (separate from showcase_audience_daily; no raw token/IP stored).
-- 3) Showcase appearance & neutralSocialPreview allowed in directory_write.
-- 4) Optional short showcase aliases (/v/[alias]) with permanent retirement (never reassigned to another user, zero PII on delete).
-- 5) Legacy links remain untouched (expires_at IS NULL, passcode_hash IS NULL).

-- 1. Document share expiry & passcode fields
alter table public.shared_cvs add column if not exists expires_at timestamptz;
alter table public.shared_cvs add column if not exists passcode_hash text check (passcode_hash is null or char_length(passcode_hash) <= 256);
alter table public.shared_cvs add column if not exists passcode_version integer not null default 0 check (passcode_version >= 0);
alter table public.shared_cvs add column if not exists analytics_started_at timestamptz not null default now();

create table if not exists public.shared_cv_passcode_attempts (
  share_id uuid not null references public.shared_cvs(id) on delete cascade,
  bucket text not null check (char_length(bucket) between 1 and 128),
  failed_count integer not null default 0 check (failed_count >= 0),
  locked_until timestamptz,
  updated_at timestamptz not null default now(),
  primary key (share_id, bucket)
);
alter table public.shared_cv_passcode_attempts enable row level security;
revoke all on public.shared_cv_passcode_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.shared_cv_passcode_attempts to service_role;

-- Update legacy read_shared_cv: enforce expiry, passcode exclusion, account access, and deletion requests.
create or replace function public.read_shared_cv(share_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select s.snapshot from public.shared_cvs s
  where s.token = share_token
    and s.active = true
    and share_token ~ '^[a-f0-9]{64}$'
    and (s.expires_at is null or s.expires_at > now())
    and s.passcode_hash is null
    and not exists(select 1 from public.account_access a where a.user_id = s.user_id and a.links_blocked)
    and not exists(select 1 from public.account_deletion_requests d where d.user_id = s.user_id and d.cancelled_at is null)
  limit 1;
$$;
revoke all on function public.read_shared_cv(text) from public;
grant execute on function public.read_shared_cv(text) to anon, authenticated;

-- Update read_shared_cv_published: never return snapshot when passcode_hash is set!
create or replace function public.read_shared_cv_published(share_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when s.passcode_hash is not null then
      jsonb_build_object(
        'locked', true,
        'share_id', s.id,
        'passcode_version', s.passcode_version,
        'expires_at', s.expires_at
      )
    else
      jsonb_build_object(
        'locked', false,
        'share_id', s.id,
        'snapshot', s.snapshot,
        'published_at', s.published_at,
        'expires_at', s.expires_at
      )
  end
  from public.shared_cvs s
  where s.token = share_token
    and s.active = true
    and share_token ~ '^[a-f0-9]{64}$'
    and (s.expires_at is null or s.expires_at > now())
    and not exists(select 1 from public.account_access a where a.user_id = s.user_id and a.links_blocked)
    and not exists(select 1 from public.account_deletion_requests d where d.user_id = s.user_id and d.cancelled_at is null)
  limit 1;
$$;
revoke all on function public.read_shared_cv_published(text) from public;
grant execute on function public.read_shared_cv_published(text) to anon, authenticated;

-- Server-only reader for unlocked passcode verification & analytics owner exclusion.
create or replace function public.read_shared_cv_unlocked(share_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'share_id', s.id,
    'user_id', s.user_id,
    'snapshot', s.snapshot,
    'published_at', s.published_at,
    'expires_at', s.expires_at,
    'passcode_hash', s.passcode_hash,
    'passcode_version', s.passcode_version
  )
  from public.shared_cvs s
  where s.token = share_token
    and s.active = true
    and share_token ~ '^[a-f0-9]{64}$'
    and (s.expires_at is null or s.expires_at > now())
    and not exists(select 1 from public.account_access a where a.user_id = s.user_id and a.links_blocked)
    and not exists(select 1 from public.account_deletion_requests d where d.user_id = s.user_id and d.cancelled_at is null)
  limit 1;
$$;
revoke all on function public.read_shared_cv_unlocked(text) from public, anon, authenticated;
grant execute on function public.read_shared_cv_unlocked(text) to service_role;

-- 2. Isolated per-link aggregate analytics for shared documents (no raw tokens, no IP, 90d Europe/Paris)
create table if not exists public.shared_cv_audience_daily (
  share_id uuid not null references public.shared_cvs(id) on delete cascade,
  day date not null,
  event text not null check (event in ('view', 'pdf')),
  count bigint not null default 1 check (count > 0),
  primary key (share_id, day, event)
);
create index if not exists shared_cv_audience_daily_day_idx on public.shared_cv_audience_daily(day);

create table if not exists public.shared_cv_audience_receipts (
  id uuid primary key,
  share_id uuid not null references public.shared_cvs(id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists shared_cv_audience_receipts_exp_idx on public.shared_cv_audience_receipts(expires_at);

alter table public.shared_cv_audience_daily enable row level security;
alter table public.shared_cv_audience_receipts enable row level security;
revoke all on public.shared_cv_audience_daily, public.shared_cv_audience_receipts from public, anon, authenticated;
grant select, insert, update, delete on public.shared_cv_audience_daily, public.shared_cv_audience_receipts to service_role;

create or replace function public.record_shared_cv_audience(
  p_share_id uuid,
  p_receipt uuid,
  p_expires timestamptz,
  p_event text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_expires <= now() or p_expires > now() + interval '16 minutes' or p_event not in ('view', 'pdf') then
    return;
  end if;
  if not exists(
    select 1 from public.shared_cvs s
    where s.id = p_share_id
      and s.active = true
      and (s.expires_at is null or s.expires_at > now())
      and not exists(select 1 from public.account_access a where a.user_id = s.user_id and a.links_blocked)
      and not exists(select 1 from public.account_deletion_requests d where d.user_id = s.user_id and d.cancelled_at is null)
  ) then
    return;
  end if;
  delete from public.shared_cv_audience_receipts where expires_at < now();
  delete from public.shared_cv_audience_daily where day < (now() at time zone 'Europe/Paris')::date - 89;
  insert into public.shared_cv_audience_receipts(id, share_id, expires_at)
  values (p_receipt, p_share_id, p_expires)
  on conflict do nothing;
  if not found then
    return;
  end if;
  insert into public.shared_cv_audience_daily(share_id, day, event, count)
  values (p_share_id, (now() at time zone 'Europe/Paris')::date, p_event, 1)
  on conflict (share_id, day, event) do update
    set count = public.shared_cv_audience_daily.count + 1;
end $$;
revoke all on function public.record_shared_cv_audience(uuid, uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.record_shared_cv_audience(uuid, uuid, timestamptz, text) to service_role;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule(
  'shared-cv-audience-retention',
  '*/15 * * * *',
  $job$delete from public.shared_cv_audience_receipts where expires_at < now(); delete from public.shared_cv_audience_daily where day < (now() at time zone 'Europe/Paris')::date - 89; delete from public.shared_cv_passcode_attempts where updated_at < now() - interval '24 hours';$job$
);

-- 3. Update directory_write to allow optional appearance & neutralSocialPreview while preserving all existing checks
create or replace function public.directory_write(who uuid, action text, p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare k text; old public.member_directory; target uuid:=(p->>'id')::uuid; job uuid; body jsonb:=p->'body';
begin
 if not public.recruitment_actor_active(who) then raise insufficient_privilege;end if;
 select kind into k from public.account_kinds where user_id=who;
 if k not in ('candidate','recruiter') or k is null then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended(who::text,321));
 select * into old from public.member_directory where id=target for update;
 if old.id is not null and old.user_id<>who then raise insufficient_privilege;end if;
 if coalesce(old.revision,0) is distinct from (p->>'revision')::integer then raise exception 'STALE';end if;
 if action='withdraw' then
  if old.id is null then raise exception 'NOT_FOUND';end if;
  update public.member_directory set active=false,revision=revision+1,updated_at=now() where id=target;
 elsif action='publish' then
  if p->>'externalConsent' is distinct from 'true' or p->>'consent' is distinct from 'true' then raise exception 'CONSENT_REQUIRED';end if;
  if body is null or jsonb_typeof(body)<>'object' or octet_length(body::text)>200000
   or length(trim(body->>'title')) not between 2 and 200 or length(trim(body->>'displayName')) not between 1 and 200
   or jsonb_typeof(body->'sections') is distinct from 'array'
   or exists(select 1 from jsonb_object_keys(body) f where f not in ('title','displayName','location','summary','sections','contactEmail','website','attachment','compensation','contactPhone','linkedin','drivingLicense','appearance','neutralSocialPreview')) then raise exception 'INVALID';end if;
  if body ? 'drivingLicense' and (jsonb_typeof(body->'drivingLicense') is distinct from 'string' or length(body->>'drivingLicense')>80) then raise exception 'INVALID';end if;
  if body ? 'neutralSocialPreview' and jsonb_typeof(body->'neutralSocialPreview') is distinct from 'boolean' then raise exception 'INVALID';end if;
  if body ? 'appearance' and body->'appearance' is not null and body->'appearance' <> 'null'::jsonb then
   if jsonb_typeof(body->'appearance') is distinct from 'object'
    or exists(select 1 from jsonb_object_keys(body->'appearance') f where f not in ('template','accent'))
    or (body->'appearance'->>'template') not in ('classic','modern','minimal')
    or (body->'appearance'->>'accent') not in ('forest','cobalt','slate','burgundy','amber') then raise exception 'INVALID';end if;
  end if;
  if body ? 'contactPhone' and (jsonb_typeof(body->'contactPhone') is distinct from 'string' or length(body->>'contactPhone')>40
   or (body->>'contactPhone'<>'' and (body->>'contactPhone' !~ '^[+0-9(). -]+$' or length(regexp_replace(body->>'contactPhone','[^0-9]','','g'))<5))) then raise exception 'INVALID';end if;
  if body ? 'linkedin' and (jsonb_typeof(body->'linkedin') is distinct from 'string' or length(body->>'linkedin')>500
   or (body->>'linkedin'<>'' and body->>'linkedin' !~* '^https://([a-z0-9-]+\.)*linkedin\.com([/?#]|$)')) then raise exception 'INVALID';end if;
  -- Candidate showcases stand alone; CV shares remain independent.
  if k='candidate' then body:=jsonb_set(body,'{attachment}','null'::jsonb);end if;
  if k='recruiter' then
   job:=(p->>'jobId')::uuid;
   perform 1 from public.recruiter_jobs where id=job and user_id=who and data->>'status'='open' for share;
   if not found then raise exception 'JOB_CLOSED';end if;
  elsif p->>'jobId' is not null then raise insufficient_privilege;end if;
  if body->'attachment' is not null and body->'attachment'<>'null'::jsonb then
   if k='candidate' then
    if body->'attachment'->>'kind' is distinct from 'cv' or not exists(select 1 from public.shared_cvs where user_id=who and token=body->'attachment'->>'token' and active and (expires_at is null or expires_at>now()) and coalesce(snapshot->>'documentMode','cv')<>'letter') then raise exception 'INVALID_ATTACHMENT';end if;
   else
    if body->'attachment'->>'kind' is distinct from 'job' or not exists(select 1 from public.recruiter_job_shares where user_id=who and job_id=job and token=body->'attachment'->>'token' and active and (expires_at is null or expires_at>now())) then raise exception 'INVALID_ATTACHMENT';end if;
   end if;
  end if;
  if old.id is not null and old.job_id is distinct from job then raise exception 'INVALID';end if;
  insert into public.member_directory(id,user_id,kind,job_id,body,active,external_enabled) values(target,who,case k when 'candidate' then 'profile' else 'job' end,job,body,true,true)
   on conflict(id) do update set body=excluded.body,active=true,external_enabled=true,revision=member_directory.revision+1,updated_at=now();
 else raise exception 'INVALID';end if;
 return target;
end $$;
revoke all on function public.directory_write(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.directory_write(uuid,text,jsonb) to service_role;

-- 4. Optional short showcase aliases (/v/[alias]) with permanent retirement (never reassigned, zero PII on delete)
create table if not exists public.showcase_aliases (
  alias text primary key check (alias ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' and position('--' in alias) = 0),
  profile_id uuid references public.member_directory(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  retired_at timestamptz
);
create unique index if not exists showcase_aliases_active_profile_idx on public.showcase_aliases(profile_id) where active = true and profile_id is not null;
create index if not exists showcase_aliases_user_idx on public.showcase_aliases(user_id) where user_id is not null;

alter table public.showcase_aliases enable row level security;
revoke all on public.showcase_aliases from public, anon, authenticated;
grant select, insert, update, delete on public.showcase_aliases to service_role;

create or replace function public.retire_showcase_aliases_on_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'member_directory' then
    update public.showcase_aliases
      set active = false, profile_id = null, retired_at = coalesce(retired_at, now())
    where profile_id = old.id;
  elsif tg_table_name = 'users' then
    update public.showcase_aliases
      set active = false, profile_id = null, user_id = null, retired_at = coalesce(retired_at, now())
    where user_id = old.id;
  end if;
  return old;
end $$;

drop trigger if exists retire_aliases_on_directory_delete on public.member_directory;
create trigger retire_aliases_on_directory_delete
  before delete on public.member_directory
  for each row execute function public.retire_showcase_aliases_on_delete();

drop trigger if exists retire_aliases_on_user_delete on auth.users;
create trigger retire_aliases_on_user_delete
  before delete on auth.users
  for each row execute function public.retire_showcase_aliases_on_delete();

-- Server-only publication readers (for analytics ticket signing & /v/[alias] resolution)
create or replace function public.read_public_publication_server(share_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', d.id,
    'user_id', d.user_id,
    'share_token', d.share_token,
    'kind', d.kind,
    'updated_at', d.updated_at,
    'body', d.body,
    'contact', jsonb_build_object(
      'enabled', coalesce(s.enabled, false),
      'booking', case
        when s.booking_scope in ('all', 'group') then true
        when s.booking_scope = 'legacy' then exists(
          select 1 from public.calendar_invitations i
          where i.id = s.invitation_id and i.user_id = d.user_id and i.active and (i.expires_at is null or i.expires_at > now())
        )
        else false
      end
    )
  )
  from public.member_directory d
  left join public.profile_contact_settings s on s.profile_id = d.id
  where d.share_token = $1
    and length($1) = 64
    and d.active = true
    and d.external_enabled = true
    and public.recruitment_actor_active(d.user_id)
    and (d.job_id is null or exists(select 1 from public.recruiter_jobs j where j.id = d.job_id and j.data->>'status' = 'open'))
  limit 1;
$$;
revoke all on function public.read_public_publication_server(text) from public, anon, authenticated;
grant execute on function public.read_public_publication_server(text) to service_role;

create or replace function public.read_public_publication_by_alias(p_alias text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.read_public_publication_server(d.share_token)
  from public.showcase_aliases a
  join public.member_directory d on d.id = a.profile_id
  where a.alias = lower(trim($1))
    and a.active = true
    and d.kind = 'profile'
    and d.active = true
    and d.external_enabled = true
    and public.recruitment_actor_active(d.user_id)
  limit 1;
$$;
revoke all on function public.read_public_publication_by_alias(text) from public, anon, authenticated;
grant execute on function public.read_public_publication_by_alias(text) to service_role;

notify pgrst, 'reload schema';
