-- Private directory: no direct browser grant and no secrets/profile documents.
create function public.admin_user_directory(p_search text default '', p_page integer default 1, p_user uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; total bigint; search text:=btrim(coalesce(p_search,''));
begin
 if p_page is null or p_page<1 or p_page>100000 or char_length(search)>200 then
  raise exception 'Invalid query' using errcode='22023';
 end if;
 select count(*) into total from auth.users u where u.deleted_at is null
 and (p_user is null or u.id=p_user)
 and (search='' or strpos(lower(coalesce(u.email,'')),lower(search))>0
 or strpos(lower(coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name','')),lower(search))>0 or u.id::text=search);
 select coalesce(jsonb_agg(to_jsonb(page) order by page.created_at desc,page.id),'[]') into result from (
  select u.id,u.email,coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name','') as name,
   u.created_at,u.last_sign_in_at,u.banned_until,
   coalesce(u.banned_until>now(),false) as suspended,
   coalesce(u.raw_app_meta_data->>'role','user') as role
  from auth.users u where u.deleted_at is null and (p_user is null or u.id=p_user)
  and (search='' or strpos(lower(coalesce(u.email,'')),lower(search))>0
   or strpos(lower(coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name','')),lower(search))>0 or u.id::text=search)
  order by u.created_at desc,u.id limit 25 offset ((p_page-1)*25)
 ) page;
 if p_user is null then return jsonb_build_object('users',result,'total',total,'page',p_page,'pageSize',25); end if;
 if total=0 then return null; end if;
 return jsonb_build_object('user',result->0,'wallet',jsonb_build_object(
  'initialized',exists(select 1 from public.points_accounts where user_id=p_user),
  'balance',(select coalesce(sum(remaining),0) from public.points_lots where user_id=p_user and expires_at>now()),
  'reserved',(select coalesce(sum(price),0) from public.points_operations where user_id=p_user and state='reserved'),
  'operations',(select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc,o.id),'[]') from (select id,action,price,state,created_at from public.points_operations where user_id=p_user order by created_at desc,id limit 25)o),
  'history',(select coalesce(jsonb_agg(to_jsonb(h) order by h.id desc),'[]') from (select id,kind,amount,description,created_at from public.points_ledger where user_id=p_user order by id desc limit 25)h)
 ));
end $$;
revoke all on function public.admin_user_directory(text,integer,uuid) from public,anon,authenticated;
grant execute on function public.admin_user_directory(text,integer,uuid) to service_role;
