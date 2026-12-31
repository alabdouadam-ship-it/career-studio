-- Separate temporary diagnostic data. Aggregated audience counters stay unchanged.
create table public.showcase_temporary_ips (
 receipt_id uuid primary key,
 profile_id uuid not null references public.member_directory(id) on delete cascade,
 ip inet not null check(masklen(ip)=case family(ip) when 4 then 32 else 128 end),
 collected_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '24 hours'
);
create index on public.showcase_temporary_ips(profile_id,expires_at);
create index on public.showcase_temporary_ips(expires_at);
alter table public.showcase_temporary_ips enable row level security;
revoke all on public.showcase_temporary_ips from public,anon,authenticated;
grant select,delete on public.showcase_temporary_ips to service_role;
create function public.record_showcase_temporary_ip(p_profile uuid,p_receipt uuid,p_ip inet) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.showcase_audience_receipts where id=p_receipt and profile_id=p_profile and expires_at>now()) then return;end if;
 if not exists(select 1 from public.member_directory d where d.id=p_profile and d.kind='profile' and d.active and d.external_enabled and public.recruitment_actor_active(d.user_id)) then return;end if;
 delete from public.showcase_temporary_ips where expires_at<=now();
 insert into public.showcase_temporary_ips(receipt_id,profile_id,ip) values(p_receipt,p_profile,p_ip) on conflict do nothing;
end $$;
revoke all on function public.record_showcase_temporary_ip(uuid,uuid,inet) from public,anon,authenticated;
grant execute on function public.record_showcase_temporary_ip(uuid,uuid,inet) to service_role;
select cron.schedule('showcase-temporary-ip-retention','* * * * *',$job$delete from public.showcase_temporary_ips where expires_at<=now();$job$);
