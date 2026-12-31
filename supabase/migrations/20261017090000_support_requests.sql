alter table public.privacy_requests drop constraint privacy_requests_kind_check;
alter table public.privacy_requests add constraint privacy_requests_kind_check check(kind in ('access','rectification','erasure','restriction','objection','support'));
drop index public.privacy_request_open;
create unique index privacy_request_open on public.privacy_requests(user_id,kind) where status<>'completed' and kind<>'support';
drop policy privacy_create on public.privacy_requests;
create policy privacy_create on public.privacy_requests for insert to authenticated with check(user_id=(select auth.uid()) and kind<>'support');
alter table public.privacy_requests add column subject text not null default '' check(char_length(subject)<=160), add column details text not null default '' check(char_length(details)<=4000), add column revision integer not null default 0, add column assigned_to uuid references auth.users(id) on delete set null;
create table public.privacy_request_messages(
 id uuid primary key default gen_random_uuid(), request_id uuid not null references public.privacy_requests(id) on delete cascade,
 author_id uuid references auth.users(id) on delete set null, from_admin boolean not null,
 body text not null check(char_length(btrim(body)) between 3 and 4000), created_at timestamptz not null default now()
);
create table public.admin_request_actions(
 id bigint generated always as identity primary key,request_id uuid not null references public.privacy_requests(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null, previous_status text not null,status text not null,assigned_to uuid references auth.users(id) on delete set null,created_at timestamptz not null default now()
);
alter table public.privacy_request_messages enable row level security;
alter table public.admin_request_actions enable row level security;
revoke all on public.privacy_request_messages,public.admin_request_actions from public,anon,authenticated;
grant select(id,request_id,from_admin,body,created_at) on public.privacy_request_messages to authenticated;
grant select,insert on public.privacy_request_messages,public.admin_request_actions to service_role;
grant usage,select on sequence public.admin_request_actions_id_seq to service_role;
create policy own_request_messages on public.privacy_request_messages for select to authenticated using(exists(select 1 from public.privacy_requests r where r.id=request_id and r.user_id=(select auth.uid())));

create function public.submit_support_request(p_id uuid,p_subject text,p_details text) returns uuid
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); old public.privacy_requests;
begin
 if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_id is null or p_subject is null or char_length(btrim(p_subject)) not between 3 and 160 or p_details is null or char_length(btrim(p_details)) not between 3 and 4000 then raise exception 'Invalid request' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('support:'||uid::text,0));
 select * into old from public.privacy_requests where id=p_id;
 if found then
  if old.user_id<>uid or old.kind<>'support' or old.subject<>btrim(p_subject) or old.details<>btrim(p_details) then raise exception 'Changed retry' using errcode='22023'; end if;
  return p_id;
 end if;
 if (select count(*) from public.privacy_requests where user_id=uid and kind='support' and status<>'completed')>=5 then raise exception 'Five open requests maximum' using errcode='P0001'; end if;
 insert into public.privacy_requests(id,user_id,kind,subject,details) values(p_id,uid,'support',btrim(p_subject),btrim(p_details));
 return p_id;
end $$;
create function public.reply_support_request(p_id uuid,p_request uuid,p_body text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.privacy_requests; uid uuid:=auth.uid(); old public.privacy_request_messages;
begin
 if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_id is null or p_body is null or char_length(btrim(p_body)) not between 3 and 4000 then raise exception 'Invalid reply' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('support-replies:'||uid::text,0));
 select * into r from public.privacy_requests where id=p_request and user_id=uid for update;
 if not found then raise exception 'Request not found' using errcode='42501'; end if;
 select * into old from public.privacy_request_messages where id=p_id;
 if found then
  if old.request_id<>p_request or old.author_id is distinct from uid or old.from_admin or old.body<>btrim(p_body) then raise exception 'Changed retry' using errcode='22023'; end if;
  return;
 end if;
 if (select count(*) from public.privacy_request_messages where author_id=uid and created_at>now()-interval '1 hour')>=20 then raise exception 'Reply limit reached'; end if;
 insert into public.privacy_request_messages(id,request_id,author_id,from_admin,body) values(p_id,p_request,uid,false,btrim(p_body));
 -- Keep completed requests closed: a follow-up requires a new request.
 if r.status='completed' then raise exception 'Request completed' using errcode='22023'; end if;
 update public.privacy_requests set revision=revision+1 where id=p_request;
end $$;
revoke all on function public.submit_support_request(uuid,text,text),public.reply_support_request(uuid,uuid,text) from public,anon;
grant execute on function public.submit_support_request(uuid,text,text),public.reply_support_request(uuid,uuid,text) to authenticated;

create function public.admin_handle_request(p_actor uuid,p_request uuid,p_revision integer,p_status text,p_assign boolean,p_message uuid,p_body text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.privacy_requests;
begin
 if not exists(select 1 from auth.users where id=p_actor and raw_app_meta_data->>'role'='admin' and deleted_at is null and (banned_until is null or banned_until<=now())) or exists(select 1 from public.account_access where user_id=p_actor and mode='account') then raise exception 'Admin required' using errcode='42501'; end if;
 if p_status is null or p_status not in ('received','processing','completed') or p_revision is null or p_body is null or char_length(btrim(p_body))>4000 or (btrim(p_body)<>'' and char_length(btrim(p_body))<3) or (p_status='completed' and char_length(btrim(p_body))<3) then raise exception 'Response required to complete' using errcode='22023'; end if;
 select * into r from public.privacy_requests where id=p_request for update;
 if not found then raise exception 'Not found' using errcode='P0002'; end if;
 if r.revision<>p_revision then raise exception 'Refresh request' using errcode='40001'; end if;
 if btrim(p_body)<>'' then
  insert into public.privacy_request_messages(id,request_id,author_id,from_admin,body) values(p_message,p_request,p_actor,true,btrim(p_body));
 end if;
 update public.privacy_requests set status=p_status,assigned_to=case when p_assign is null then r.assigned_to when p_assign then p_actor else null end,revision=revision+1,completed_at=case when p_status='completed' then coalesce(completed_at,now()) else null end where id=p_request;
 insert into public.admin_request_actions(request_id,actor_id,previous_status,status,assigned_to) values(p_request,p_actor,r.status,p_status,case when p_assign is null then r.assigned_to when p_assign then p_actor else null end);
end $$;
revoke all on function public.admin_handle_request(uuid,uuid,integer,text,boolean,uuid,text) from public,anon,authenticated;
grant execute on function public.admin_handle_request(uuid,uuid,integer,text,boolean,uuid,text) to service_role;

-- Suspended accounts can still seek assistance and exercise privacy rights.
create or replace function public.enforce_account_access() returns void
language plpgsql stable security definer set search_path='' as $$
declare access_mode text; path text:=coalesce(current_setting('request.path',true),'');
begin
 if auth.uid() is null then return; end if;
 select mode into access_mode from public.account_access where user_id=auth.uid();
 if access_mode='account' and path not in ('/rpc/account_access_status','/rpc/export_my_personal_data','/privacy_requests','/privacy_request_messages','/rpc/submit_support_request','/rpc/reply_support_request') then raise exception 'Account access is suspended.' using errcode='42501'; end if;
 if access_mode in ('ai','account') and path in ('/rpc/reserve_ai_attempt','/rpc/reserve_voice_seconds','/rpc/claim_voice_seconds') then raise exception 'AI access is suspended.' using errcode='42501'; end if;
end $$;
-- Include user-visible messages in the personal data export.
alter function public.export_my_personal_data() rename to export_my_personal_data_before_support;
revoke all on function public.export_my_personal_data_before_support() from public,anon,authenticated;
create function public.export_my_personal_data() returns jsonb
language sql security definer set search_path='' as $$
 select public.export_my_personal_data_before_support()||jsonb_build_object('request_messages',coalesce((select jsonb_agg(to_jsonb(m)-'author_id') from public.privacy_request_messages m join public.privacy_requests r on r.id=m.request_id where r.user_id=auth.uid()),'[]'::jsonb));
$$;
revoke all on function public.export_my_personal_data() from public,anon;
grant execute on function public.export_my_personal_data() to authenticated;

create function public.admin_request_queue(p_status text default 'open',p_kind text default 'all',p_search text default '',p_page integer default 1)
returns jsonb language sql stable security definer set search_path='' as $$
 with filtered as (
  select r.id,r.user_id,r.kind,r.status,r.subject,r.created_at,r.assigned_to,r.revision,u.email,
   r.created_at+case when r.kind='support' then interval '7 days' else interval '1 month' end as due_at
  from public.privacy_requests r join auth.users u on u.id=r.user_id
  where (p_status='all' or (p_status='open' and r.status<>'completed') or r.status=p_status)
   and (p_kind='all' or (p_kind='privacy' and r.kind<>'support') or r.kind=p_kind)
   and (p_search='' or strpos(lower(coalesce(u.email,'')),lower(p_search))>0 or strpos(lower(r.subject),lower(p_search))>0 or r.id::text=p_search)
 ) select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(x) order by x.due_at,x.id) from (select * from filtered order by due_at,id limit 25 offset ((greatest(1,p_page)-1)*25)) x),'[]'::jsonb));
$$;
revoke all on function public.admin_request_queue(text,text,text,integer) from public,anon,authenticated;
grant execute on function public.admin_request_queue(text,text,text,integer) to service_role;
