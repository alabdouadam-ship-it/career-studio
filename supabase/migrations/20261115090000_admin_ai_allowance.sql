-- Internal per-user rolling allowance; independent of provider billing.
alter table public.ai_budget_policy
 alter column daily_attempts set default 200,
 alter column daily_output_tokens set default 1000000,
 add column revision bigint not null default 1;
update public.ai_budget_policy set daily_attempts=200,daily_output_tokens=1000000 where id;
grant select on public.ai_budget_policy to service_role;

create function public.admin_ai_allowance_update(p_actor uuid,p_revision bigint,p_attempts integer,p_tokens integer,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare previous jsonb;
begin
 if not exists(select 1 from auth.users where id=p_actor and raw_app_meta_data->>'role'='admin' and deleted_at is null and (banned_until is null or banned_until<=now())) or exists(select 1 from public.account_access where user_id=p_actor and mode='account') then raise exception 'Admin required' using errcode='42501'; end if;
 if p_attempts is null or p_attempts not between 1 and 10000 or p_tokens is null or p_tokens not between 32768 and 100000000 or p_reason is null or length(trim(p_reason)) not between 3 and 300 then raise exception 'Invalid settings' using errcode='22023'; end if;
 select to_jsonb(p) into previous from public.ai_budget_policy p where id and revision=p_revision for update;
 if not found then raise exception 'Settings changed' using errcode='40001'; end if;
 update public.ai_budget_policy set daily_attempts=p_attempts,daily_output_tokens=p_tokens,revision=revision+1 where id;
 insert into public.admin_settings_actions(actor_id,kind,summary) values(p_actor,'ai_allowance',jsonb_build_object('before',previous,'after',jsonb_build_object('daily_attempts',p_attempts,'daily_output_tokens',p_tokens),'reason',trim(p_reason)));
end $$;
revoke all on function public.admin_ai_allowance_update(uuid,bigint,integer,integer,text) from public,anon,authenticated;
grant execute on function public.admin_ai_allowance_update(uuid,bigint,integer,integer,text) to service_role;
