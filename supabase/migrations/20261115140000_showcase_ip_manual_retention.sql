-- Preserve stored IPs until the owner deletes them; retain owner-only permissions.
do $$
declare job bigint;
begin
 for job in select jobid from cron.job where jobname='showcase-temporary-ip-retention' loop
  perform cron.unschedule(job);
 end loop;
end $$;
alter table public.showcase_temporary_ips alter column expires_at drop not null;
alter table public.showcase_temporary_ips alter column expires_at drop default;
update public.showcase_temporary_ips set expires_at=null;
create or replace function public.record_showcase_temporary_ip(p_profile uuid,p_receipt uuid,p_ip inet) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.showcase_audience_receipts where id=p_receipt and profile_id=p_profile and expires_at>now()) then return;end if;
 if not exists(select 1 from public.member_directory d where d.id=p_profile and d.kind='profile' and d.active and d.external_enabled and public.recruitment_actor_active(d.user_id)) then return;end if;
 insert into public.showcase_temporary_ips(receipt_id,profile_id,ip) values(p_receipt,p_profile,p_ip) on conflict do nothing;
end $$;
