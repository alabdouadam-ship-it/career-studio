-- Private preparation is separate from the publicly shared snapshot.
create table public.showcase_drafts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 body jsonb not null,
 sections jsonb not null,
 revision bigint not null default 1,
 updated_at timestamptz not null default now()
);
alter table public.showcase_drafts enable row level security;
revoke all on public.showcase_drafts from anon, authenticated;
grant select,insert,update,delete on public.showcase_drafts to service_role;

alter function public.clear_career_data() rename to clear_career_data_before_showcase_draft;
revoke all on function public.clear_career_data_before_showcase_draft() from public,anon,authenticated;
create function public.clear_career_data() returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.clear_career_data_before_showcase_draft();
 delete from public.showcase_drafts where user_id=auth.uid();
end $$;
revoke all on function public.clear_career_data() from public,anon;
grant execute on function public.clear_career_data() to authenticated;
alter function public.export_my_personal_data() rename to export_my_personal_data_before_showcase_draft;
revoke all on function public.export_my_personal_data_before_showcase_draft() from public,anon,authenticated;
create function public.export_my_personal_data() returns jsonb language sql security definer set search_path='' as $$
 select public.export_my_personal_data_before_showcase_draft()||jsonb_build_object('showcase_draft',(select to_jsonb(d)-'user_id' from public.showcase_drafts d where user_id=auth.uid()));
$$;
revoke all on function public.export_my_personal_data() from public,anon;
grant execute on function public.export_my_personal_data() to authenticated;
