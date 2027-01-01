-- Add free bonus points promotion type (`bonus_points`) and bilingual pack taglines
-- (`tagline_fr`, `tagline_en`) to `public.points_packs`.
-- Additive and idempotent only.

alter table public.points_packs
  add column if not exists promo_bonus_points integer
    check (promo_bonus_points is null or (promo_bonus_points between 1 and 1000000)),
  add column if not exists tagline_fr text not null default '',
  add column if not exists tagline_en text not null default '';

do $$
declare
  con record;
begin
  for con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'points_packs'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%promo_type%'
  loop
    execute format('alter table public.points_packs drop constraint if exists %I', con.conname);
  end loop;
end $$;

alter table public.points_packs
  add constraint points_packs_promo_type_check
  check (promo_type in ('none', 'percent', 'fixed_price', 'bonus_points'));

update public.points_packs
  set tagline_fr = 'Pour découvrir Career Studio.',
      tagline_en = 'To discover Career Studio.'
  where id = 'small' and tagline_fr = '';

update public.points_packs
  set tagline_fr = 'Idéal pour une recherche active.',
      tagline_en = 'Ideal for an active job search.'
  where id = 'medium' and tagline_fr = '';

update public.points_packs
  set tagline_fr = 'Le meilleur rapport qualité-prix.',
      tagline_en = 'Best value for money.'
  where id = 'large' and tagline_fr = '';
