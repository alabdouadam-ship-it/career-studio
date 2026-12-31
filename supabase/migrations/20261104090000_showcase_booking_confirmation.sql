-- Public showcase invitations always confirm available slots immediately.
-- Ordinary calendar invitations keep their own approval settings.
create function public.showcase_invitation_auto_confirm() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.profile_source is not null then new.approval:=false;end if;
 return new;
end $$;
revoke all on function public.showcase_invitation_auto_confirm() from public,anon,authenticated;
create trigger showcase_invitation_auto_confirm before insert or update on public.calendar_invitations
for each row execute function public.showcase_invitation_auto_confirm();
update public.calendar_invitations set approval=false,revision=revision+1 where profile_source is not null and approval;
