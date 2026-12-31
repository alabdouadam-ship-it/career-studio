\set ON_ERROR_STOP on
begin;
insert into auth.users(id,raw_app_meta_data) values ('11111111-1111-4111-8111-111111111111','{"role":"admin"}'),('22222222-2222-4222-8222-222222222222','{}'),('33333333-3333-4333-8333-333333333333','{}');
insert into public.privacy_requests(id,user_id,kind,subject,details) values('44444444-4444-4444-8444-444444444444','22222222-2222-4222-8222-222222222222','support','Question','Details');
set local role service_role;
do $$
declare u uuid:='22222222-2222-4222-8222-222222222222'; admin_id uuid:='11111111-1111-4111-8111-111111111111'; r uuid:='44444444-4444-4444-8444-444444444444'; first_seq bigint; last_seq bigint;
begin
 assert (public.support_notification_summary(admin_id)->>'waitingRequests')::int=1;
 assert public.support_notification_summary(u)->'waitingRequests'='null'::jsonb;
 perform public.admin_handle_request(admin_id,r,0,'processing',null,gen_random_uuid(),'First reply');
 select max(notification_seq) into first_seq from public.privacy_request_messages where request_id=r;
 assert jsonb_array_length(public.support_notification_summary(u)->'unreadIds')=1;
 assert (public.support_notification_summary(admin_id)->>'waitingRequests')::int=0;
 perform public.admin_handle_request(admin_id,r,1,'completed',null,gen_random_uuid(),'Final reply');
 select max(notification_seq) into last_seq from public.privacy_request_messages where request_id=r;
 -- Marking an older displayed response must not hide a concurrently arriving reply.
 perform public.support_mark_read(u,r,first_seq);
 assert jsonb_array_length(public.support_notification_summary(u)->'unreadIds')=1;
 begin perform public.support_mark_read('33333333-3333-4333-8333-333333333333',r,last_seq);raise exception 'Foreign read allowed';exception when insufficient_privilege then null;end;
 begin perform public.support_mark_read(u,r,last_seq+1000);raise exception 'Future watermark allowed';exception when invalid_parameter_value then null;end;
 perform public.support_mark_read(u,r,last_seq);
 perform public.support_mark_read(u,r,first_seq);
 assert jsonb_array_length(public.support_notification_summary(u)->'unreadIds')=0;
 assert (public.support_notification_summary(admin_id)->>'waitingRequests')::int=0;
end $$;
reset role;
set local role authenticated;
do $$ begin
 begin perform public.support_notification_summary('11111111-1111-4111-8111-111111111111');raise exception 'Direct admin access';exception when insufficient_privilege then null;end;
end $$;
rollback;
