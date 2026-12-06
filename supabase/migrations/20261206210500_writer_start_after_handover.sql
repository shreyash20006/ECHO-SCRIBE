create or replace function public.writer_update_order(p_order_id uuid,p_status public.order_status)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('in_progress','ready_for_collection') then raise exception 'Invalid writer status'; end if;
 if not exists(select 1 from private.user_roles where user_id=auth.uid() and role='writer')
    or not exists(select 1 from public.writer_applications where user_id=auth.uid() and status='approved') then raise exception 'Approved writer access required'; end if;
 if not exists(select 1 from public.order_assignments where order_id=p_order_id and writer_id=auth.uid()) then raise exception 'Order is not assigned to this writer'; end if;
 if p_status='in_progress' and not exists(select 1 from public.handover_events where order_id=p_order_id and stage='runner_to_writer') then raise exception 'Runner must complete the writer pickup before work starts'; end if;
 if p_status='ready_for_collection' and not exists(select 1 from public.handover_events where order_id=p_order_id and stage='runner_to_writer') then raise exception 'Runner delivery to writer must be verified before work is marked ready'; end if;
 update public.orders set status=p_status,updated_at=now() where id=p_order_id and status in ('assigned','in_progress');
 if not found then raise exception 'Order cannot be updated in its current state'; end if;
end $$;
revoke all on function public.writer_update_order(uuid,public.order_status) from public,anon;
grant execute on function public.writer_update_order(uuid,public.order_status) to authenticated;
