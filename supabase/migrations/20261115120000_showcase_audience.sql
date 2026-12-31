-- Aggregate-only owner statistics. No IP, visitor account, fingerprint or exact visit time.
create table public.showcase_audience_daily (
 profile_id uuid not null references public.member_directory(id) on delete cascade,
 day date not null,event text not null check(event in ('view','pdf','message','booking')),
 country text not null default '' check(length(country)<=2),region text not null default '' check(length(region)<=100),city text not null default '' check(length(city)<=100),
 count bigint not null default 1 check(count>0),primary key(profile_id,day,event,country,region,city)
);
create index on public.showcase_audience_daily(day);
-- Single-use random receipts prevent replays. They contain no visitor identifier.
create table public.showcase_audience_receipts(id uuid primary key,profile_id uuid not null references public.member_directory(id) on delete cascade,expires_at timestamptz not null);
create index on public.showcase_audience_receipts(expires_at);
alter table public.showcase_audience_daily enable row level security;
alter table public.showcase_audience_receipts enable row level security;
revoke all on public.showcase_audience_daily,public.showcase_audience_receipts from public,anon,authenticated;
grant select,insert,update,delete on public.showcase_audience_daily,public.showcase_audience_receipts to service_role;
create function public.record_showcase_audience(p_profile uuid,p_receipt uuid,p_expires timestamptz,p_event text,p_country text default '',p_region text default '',p_city text default '') returns void language plpgsql security definer set search_path='' as $$
begin
 if p_expires<=now() or p_expires>now()+interval '16 minutes' or p_event not in ('view','pdf','message','booking') then return;end if;
 if not exists(select 1 from public.member_directory d where d.id=p_profile and d.kind='profile' and d.active and d.external_enabled and public.recruitment_actor_active(d.user_id)) then return;end if;
 delete from public.showcase_audience_receipts where expires_at<now();
 delete from public.showcase_audience_daily where day<(now() at time zone 'Europe/Paris')::date-89;
 insert into public.showcase_audience_receipts values(p_receipt,p_profile,p_expires) on conflict do nothing;
 if not found then return;end if;
 insert into public.showcase_audience_daily(profile_id,day,event,country,region,city) values(p_profile,(now() at time zone 'Europe/Paris')::date,p_event,p_country,p_region,p_city)
 on conflict(profile_id,day,event,country,region,city) do update set count=public.showcase_audience_daily.count+1;
end $$;
revoke all on function public.record_showcase_audience(uuid,uuid,timestamptz,text,text,text,text) from public,anon,authenticated;
grant execute on function public.record_showcase_audience(uuid,uuid,timestamptz,text,text,text,text) to service_role;
-- Scheduled retention also runs when no one visits. Supabase Cron must be available.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('showcase-audience-retention','*/15 * * * *',$job$delete from public.showcase_audience_receipts where expires_at<now(); delete from public.showcase_audience_daily where day<(now() at time zone 'Europe/Paris')::date-89;$job$);
