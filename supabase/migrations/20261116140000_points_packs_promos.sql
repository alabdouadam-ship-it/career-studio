-- Dynamic point packs & promotions (percentage or fixed promotional price, labels, expiry, ordering).
-- Additive only: preserves existing seeded packs and upgrades points_wallet JSON ordering.

alter table public.points_packs
  add column if not exists name_fr text not null default '',
  add column if not exists name_en text not null default '',
  add column if not exists sort_order integer not null default 100,
  add column if not exists featured boolean not null default false,
  add column if not exists promo_type text not null default 'none'
    check (promo_type in ('none', 'percent', 'fixed_price')),
  add column if not exists promo_percent integer
    check (promo_percent is null or (promo_percent between 1 and 95)),
  add column if not exists promo_usd_cents integer
    check (promo_usd_cents is null or (promo_usd_cents between 1 and 10000000)),
  add column if not exists promo_label_fr text not null default '',
  add column if not exists promo_label_en text not null default '',
  add column if not exists promo_ends_at timestamptz;

update public.points_packs
  set name_fr = 'Découverte', name_en = 'Starter', sort_order = 10
  where id = 'small' and name_fr = '';

update public.points_packs
  set name_fr = 'Essentiel', name_en = 'Essential', sort_order = 20, featured = true
  where id = 'medium' and name_fr = '';

update public.points_packs
  set name_fr = 'Pro', name_en = 'Pro', sort_order = 30
  where id = 'large' and name_fr = '';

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
    'welcomePoints', (select coalesce(sum(original), 0) from public.points_lots where user_id = p_user and source = 'welcome'),
    'voiceFree', public.voice_free_summary(p_user),
    'lots', coalesce((select jsonb_agg(x order by x.expires_at) from (select id, source, original, remaining, created_at, expires_at from public.points_lots where user_id = p_user and expires_at > now() and remaining > 0) x), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(x order by x.id desc) from (select * from public.points_ledger where user_id = p_user and (p_before is null or id < p_before) order by id desc limit 50) x), '[]'::jsonb),
    'prices', (select jsonb_object_agg(action, points) from public.points_prices),
    'packs', coalesce((select jsonb_agg(x order by x.sort_order, x.points) from (select * from public.points_packs where active) x), '[]'::jsonb),
    'policy', (select to_jsonb(p) from public.points_policy p where id)
  );
end;
$$;

revoke all on function public.points_wallet(uuid, bigint) from public, anon, authenticated;
grant execute on function public.points_wallet(uuid, bigint) to service_role;
