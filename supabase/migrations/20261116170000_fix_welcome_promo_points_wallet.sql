-- Restore welcomePoints calculation in points_wallet so launch promo lots ('welcome_promo') are included alongside 'welcome'.
-- Additive / idempotent only.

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
    'packs', coalesce((select jsonb_agg(x order by x.sort_order, x.points) from (select * from public.points_packs where active) x), '[]'::jsonb),
    'policy', (select to_jsonb(p) from public.points_policy p where id)
  );
end;
$$;

revoke all on function public.points_wallet(uuid, bigint) from public, anon, authenticated;
grant execute on function public.points_wallet(uuid, bigint) to service_role;
