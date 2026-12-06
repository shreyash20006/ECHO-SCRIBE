create or replace function public.admin_assign_runner(p_order_id uuid,p_runner_id uuid,p_stage public.handover_stage)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_task uuid; v_customer uuid; v_status public.order_status;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 if not exists(select 1 from private.user_roles where user_id=p_runner_id and role='runner')
    or not exists(select 1 from public.delivery_partner_applications where user_id=p_runner_id and status='approved') then raise exception 'Runner is not approved'; end if;
 select customer_id,status into v_customer,v_status from public.orders where id=p_order_id;
 if v_customer is null then raise exception 'Order not found'; end if;
 if p_stage='customer_to_runner' and (v_status not in ('assigned','in_progress') or not exists(select 1 from public.order_assignments where order_id=p_order_id)) then raise exception 'Writer assignment must be accepted before customer pickup'; end if;
 if p_stage='runner_to_writer' and not exists(select 1 from public.handover_events where order_id=p_order_id and stage='customer_to_runner') then raise exception 'Customer-to-runner pickup must be verified first'; end if;
 if p_stage='writer_to_runner' and v_status<>'ready_for_collection' then raise exception 'Writer must mark the manual ready first'; end if;
 if p_stage='runner_to_customer' and not exists(select 1 from public.handover_events where order_id=p_order_id and stage='writer_to_runner') then raise exception 'Writer-to-runner handover must be verified first'; end if;
 insert into public.runner_tasks(order_id,customer_id,runner_id,stage) values(p_order_id,v_customer,p_runner_id,p_stage)
 on conflict(order_id,stage) do update set runner_id=excluded.runner_id,status='assigned',assigned_at=now(),completed_at=null returning id into v_task;
 return v_task;
end $$;
revoke all on function public.admin_assign_runner(uuid,uuid,public.handover_stage) from public,anon;
grant execute on function public.admin_assign_runner(uuid,uuid,public.handover_stage) to authenticated;
