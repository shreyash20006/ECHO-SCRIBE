alter table public.orders add column if not exists writer_started_at timestamptz;

create or replace function public.verify_handover_code(p_order_id uuid,p_stage public.handover_stage,p_code text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_challenge public.handover_challenges%rowtype; v_customer uuid; v_writer uuid; v_runner uuid;
begin
 select customer_id into v_customer from public.orders where id=p_order_id;
 select writer_id into v_writer from public.order_assignments where order_id=p_order_id;
 select runner_id into v_runner from public.runner_tasks where order_id=p_order_id and stage=p_stage and status<>'cancelled';
 if v_customer is null or v_writer is null or v_runner is null then raise exception 'This handover has not been assigned'; end if;
 if (p_stage='customer_to_runner' and auth.uid() not in (v_customer,v_runner))
    or (p_stage in ('runner_to_writer','writer_to_runner') and auth.uid() not in (v_writer,v_runner))
    or (p_stage='runner_to_customer' and auth.uid() not in (v_customer,v_runner)) then raise exception 'You are not part of this handover'; end if;
 select * into v_challenge from public.handover_challenges where order_id=p_order_id and stage=p_stage and verified_at is null order by created_at desc limit 1 for update;
 if not found or v_challenge.expires_at<now() or v_challenge.created_by=auth.uid() then raise exception 'Ask the other participant for a current handover code'; end if;
 if v_challenge.attempts>=5 then raise exception 'Too many code attempts; request a new code'; end if;
 if v_challenge.code_hash<>encode(extensions.digest(convert_to(coalesce(p_code,''),'UTF8'),'sha256'),'hex') then
   update public.handover_challenges set attempts=attempts+1 where id=v_challenge.id;
   return false;
 end if;
 update public.handover_challenges set verified_at=now() where id=v_challenge.id;
 insert into public.handover_events(order_id,customer_id,stage,actor_id,verification_method) values(p_order_id,v_customer,p_stage,auth.uid(),'qr_otp');
 update public.runner_tasks set status='completed',completed_at=now() where order_id=p_order_id and stage=p_stage;
 if p_stage='writer_to_runner' then update public.orders set status='out_for_delivery',updated_at=now() where id=p_order_id and status='ready_for_collection'; end if;
 if p_stage='runner_to_customer' then update public.orders set status='completed',updated_at=now() where id=p_order_id and status='out_for_delivery'; end if;
 return true;
end $$;
revoke all on function public.verify_handover_code(uuid,public.handover_stage,text) from public,anon;
grant execute on function public.verify_handover_code(uuid,public.handover_stage,text) to authenticated;

create or replace function public.writer_update_order(p_order_id uuid,p_status public.order_status)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('in_progress','ready_for_collection') then raise exception 'Invalid writer status'; end if;
 if not exists(select 1 from private.user_roles where user_id=auth.uid() and role='writer')
    or not exists(select 1 from public.writer_applications where user_id=auth.uid() and status='approved') then raise exception 'Approved writer access required'; end if;
 if not exists(select 1 from public.order_assignments where order_id=p_order_id and writer_id=auth.uid()) then raise exception 'Order is not assigned to this writer'; end if;
 if not exists(select 1 from public.handover_events where order_id=p_order_id and stage='runner_to_writer') then raise exception 'Runner must complete the writer pickup before work starts'; end if;
 if p_status='in_progress' then
   update public.orders set status='in_progress',writer_started_at=coalesce(writer_started_at,now()),updated_at=now() where id=p_order_id and status='assigned';
 else
   update public.orders set status='ready_for_collection',updated_at=now() where id=p_order_id and status='in_progress' and writer_started_at is not null;
 end if;
 if not found then raise exception 'Order cannot be updated in its current state'; end if;
end $$;
revoke all on function public.writer_update_order(uuid,public.order_status) from public,anon;
grant execute on function public.writer_update_order(uuid,public.order_status) to authenticated;
