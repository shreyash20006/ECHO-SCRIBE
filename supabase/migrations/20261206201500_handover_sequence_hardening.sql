-- Enforce the physical workflow before moving work to the next party.
create or replace function public.writer_update_order(p_order_id uuid,p_status public.order_status)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('in_progress','ready_for_collection') then raise exception 'Invalid writer status'; end if;
 if not exists(select 1 from public.order_assignments where order_id=p_order_id and writer_id=auth.uid()) then raise exception 'Order is not assigned to this writer'; end if;
 if p_status='in_progress' and not exists(select 1 from public.handover_events where order_id=p_order_id and stage='customer_to_runner') then raise exception 'Customer pickup must be verified before work starts'; end if;
 if p_status='ready_for_collection' and not exists(select 1 from public.handover_events where order_id=p_order_id and stage='runner_to_writer') then raise exception 'Runner delivery to writer must be verified before work is marked ready'; end if;
 update public.orders set status=p_status,updated_at=now() where id=p_order_id and status in ('assigned','in_progress');
 if not found then raise exception 'Order cannot be updated in its current state'; end if;
end $$;
revoke all on function public.writer_update_order(uuid,public.order_status) from public,anon;
grant execute on function public.writer_update_order(uuid,public.order_status) to authenticated;

create or replace function public.create_handover_code(p_order_id uuid,p_stage public.handover_stage)
returns text language plpgsql security definer set search_path='' as $$
declare v_code text; v_writer uuid; v_customer uuid; v_runner uuid; v_challenge uuid; v_bytes bytea; v_number bigint;
begin
 select customer_id into v_customer from public.orders where id=p_order_id;
 select writer_id into v_writer from public.order_assignments where order_id=p_order_id;
 select runner_id into v_runner from public.runner_tasks where order_id=p_order_id and stage=p_stage;
 if v_customer is null or v_writer is null or v_runner is null then raise exception 'This handover has not been assigned'; end if;
 if (p_stage='customer_to_runner' and auth.uid() not in (v_customer,v_runner))
    or (p_stage in ('runner_to_writer','writer_to_runner') and auth.uid() not in (v_writer,v_runner))
    or (p_stage='runner_to_customer' and auth.uid() not in (v_customer,v_runner)) then raise exception 'You are not part of this handover'; end if;
 if not exists(select 1 from public.runner_tasks where order_id=p_order_id and stage=p_stage and runner_id=v_runner and status<>'cancelled') then raise exception 'Runner task is inactive'; end if;
 if p_stage='runner_to_writer' and not exists(select 1 from public.handover_events where order_id=p_order_id and stage='customer_to_runner') then raise exception 'Customer pickup must be verified first'; end if;
 if p_stage='writer_to_runner' and not exists(select 1 from public.orders where id=p_order_id and status='ready_for_collection') then raise exception 'Writer must mark the work ready first'; end if;
 if p_stage='runner_to_customer' and not exists(select 1 from public.handover_events where order_id=p_order_id and stage='writer_to_runner') then raise exception 'Writer handover must be verified first'; end if;
 v_bytes:=extensions.gen_random_bytes(4);
 v_number:=(get_byte(v_bytes,0)::bigint*16777216)+(get_byte(v_bytes,1)::bigint*65536)+(get_byte(v_bytes,2)::bigint*256)+get_byte(v_bytes,3)::bigint;
 v_code:=lpad((v_number%1000000)::text,6,'0');
 update public.handover_challenges set expires_at=now() where order_id=p_order_id and stage=p_stage and verified_at is null and expires_at>now();
 insert into public.handover_challenges(order_id,stage,created_by,code_hash,expires_at)
 values(p_order_id,p_stage,auth.uid(),encode(extensions.digest(convert_to(v_code,'UTF8'),'sha256'),'hex'),now()+interval '10 minutes') returning id into v_challenge;
 return v_code;
end $$;
revoke all on function public.create_handover_code(uuid,public.handover_stage) from public,anon;
grant execute on function public.create_handover_code(uuid,public.handover_stage) to authenticated;
