-- Configurable Launch Welcome Offer:
-- - promo_enabled: toggle launch bonus ON/OFF anytime without closing site registration.
-- - promo_welcome: points granted during the launch offer (default 100).
-- - promo_limit: maximum number of new accounts eligible for the launch offer (default 100).
-- - promo_claimed: atomic counter incremented on each launch-offer grant (resettable by admin).
-- - welcome: standard post-promo welcome points (default 30, enough for CV import + job analysis + tailored CV).
-- Additive only: existing wallets and point lots are untouched.

alter table public.points_policy
  add column if not exists promo_enabled boolean not null default true,
  add column if not exists promo_welcome integer not null default 100 check (promo_welcome between 0 and 100000),
  add column if not exists promo_limit integer not null default 100 check (promo_limit between 1 and 1000000),
  add column if not exists promo_claimed integer not null default 0 check (promo_claimed >= 0);

-- Set post-promo standard welcome to 30 while launch offer stays 100 for the first promo_limit members.
update public.points_policy
  set welcome = 30
  where id = true and welcome = 100;

create or replace function public.points_initialize(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  policy public.points_policy;
  lot uuid;
  grant_amount integer;
  lot_source text;
begin
  perform pg_advisory_xact_lock(hashtextextended('points:' || p_user::text, 0));
  insert into public.points_accounts(user_id) values(p_user) on conflict do nothing;
  if not found then return; end if;

  -- Lock the singleton policy row so concurrent sign-ups never exceed promo_limit.
  select * into strict policy from public.points_policy where id for update;

  if policy.promo_enabled and policy.promo_claimed < policy.promo_limit and policy.promo_welcome > 0 then
    update public.points_policy set promo_claimed = promo_claimed + 1 where id;
    grant_amount := policy.promo_welcome;
    lot_source := 'welcome_promo';
  else
    grant_amount := policy.welcome;
    lot_source := 'welcome';
  end if;

  if grant_amount > 0 then
    insert into public.points_lots(user_id, source, original, remaining, expires_at, reference)
    values(p_user, lot_source, grant_amount, grant_amount, now() + make_interval(days => policy.validity_days), 'welcome:' || p_user)
    returning id into lot;
    insert into public.points_ledger(user_id, kind, amount, description, lot_id)
    values(p_user, 'grant', grant_amount, 'welcome', lot);
  end if;
end;
$$;

create or replace function public.points_wallet(p_user uuid, p_before bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.points_sweep(p_user);
  return jsonb_build_object(
    'balance', (select coalesce(sum(remaining), 0) from public.points_lots where user_id = p_user and expires_at > now()),
    'reserved', (select coalesce(sum(price), 0) from public.points_operations where user_id = p_user and state = 'reserved'),
    'welcomeSeen', (select welcome_seen from public.points_accounts where user_id = p_user),
    'welcomePoints', (select coalesce(sum(original), 0) from public.points_lots where user_id = p_user and source in ('welcome', 'welcome_promo')),
    'voiceFree', public.voice_free_summary(p_user),
    'lots', coalesce((select jsonb_agg(x order by x.expires_at) from (select id, source, original, remaining, created_at, expires_at from public.points_lots where user_id = p_user and expires_at > now() and remaining > 0) x), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(x order by x.id desc) from (select * from public.points_ledger where user_id = p_user and (p_before is null or id < p_before) order by id desc limit 50) x), '[]'::jsonb),
    'prices', (select jsonb_object_agg(action, points) from public.points_prices),
    'packs', (select jsonb_agg(x order by x.points) from (select * from public.points_packs where active) x),
    'policy', (select to_jsonb(p) from public.points_policy p where id)
  );
end;
$$;

revoke all on function public.points_initialize(uuid), public.points_wallet(uuid, bigint) from public, anon, authenticated;
grant execute on function public.points_initialize(uuid), public.points_wallet(uuid, bigint) to service_role;
