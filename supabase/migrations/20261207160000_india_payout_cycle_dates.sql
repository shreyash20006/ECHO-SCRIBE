-- Payout day and recorded transfer dates use the business timezone, Asia/Kolkata.
create or replace function public.admin_generate_worker_payouts(p_cycle_monday date)
returns integer language plpgsql security definer set search_path='' as $$
declare v_min numeric(12,2); v_count integer; v_local_date date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 if extract(isodow from p_cycle_monday)<>1 or p_cycle_monday>v_local_date or p_cycle_monday<v_local_date-6 then raise exception 'Generate payouts for this week’s Monday cycle'; end if;
 select minimum_payout_amount into v_min from public.payout_settings where id=true;
 with eligible as (
  select e.worker_id,e.worker_role,sum(e.net_amount)::numeric(12,2) amount,
    (select a.id from public.payout_accounts a where a.user_id=e.worker_id and a.verification_status='verified' order by a.updated_at desc limit 1) account_id,
    array_agg(e.id) earning_ids
  from public.worker_earnings e join public.orders o on o.id=e.order_id
  where e.status='available' and e.payout_id is null and o.status='completed'
  group by e.worker_id,e.worker_role having sum(e.net_amount)>=v_min
 ), created as (
  insert into public.worker_payouts(worker_id,worker_role,cycle_monday,amount,payout_account_id)
  select worker_id,worker_role,p_cycle_monday,amount,account_id from eligible
  where account_id is not null on conflict(worker_id,worker_role,cycle_monday) do nothing returning id,worker_id,worker_role
 ), attached as (
  update public.worker_earnings e set payout_id=c.id,status='available'
  from created c join eligible x using(worker_id,worker_role)
  where e.id=any(x.earning_ids) and e.payout_id is null returning e.id
 ) select count(*)::int into v_count from created;
 insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details)
 select auth.uid(),'payout_batch_created','worker_payout',p.id,jsonb_build_object('cycle_monday',p.cycle_monday,'amount',p.amount,'worker_role',p.worker_role)
 from public.worker_payouts p where p.cycle_monday=p_cycle_monday and p.created_at>=now()-interval '1 minute' and p.status='pending_review';
 return coalesce(v_count,0);
end $$;
revoke all on function public.admin_generate_worker_payouts(date) from public,anon;
grant execute on function public.admin_generate_worker_payouts(date) to authenticated;

create or replace function public.admin_record_worker_transfer(p_payout_id uuid,p_utr_reference text,p_transfer_date date)
returns void language plpgsql security definer set search_path='' as $$
declare v public.worker_payouts%rowtype; v_local_date date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 select * into v from public.worker_payouts where id=p_payout_id for update;
 if not found or v.status not in ('approved','processing','failed') then raise exception 'Only an approved or failed payout can be confirmed'; end if;
 if nullif(trim(p_utr_reference),'') is null or length(trim(p_utr_reference))>120 or p_transfer_date is null or p_transfer_date>v_local_date then raise exception 'Enter the actual transfer date and UTR/reference'; end if;
 update public.worker_payouts set status='paid',utr_reference=trim(p_utr_reference),transfer_date=p_transfer_date,paid_at=now(),failure_reason=null where id=p_payout_id;
 update public.worker_earnings set status='paid' where payout_id=p_payout_id;
 insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'transfer_confirmed','worker_payout',p_payout_id,jsonb_build_object('amount',v.amount,'reference',trim(p_utr_reference),'transfer_date',p_transfer_date));
end $$;
revoke all on function public.admin_record_worker_transfer(uuid,text,date) from public,anon;
grant execute on function public.admin_record_worker_transfer(uuid,text,date) to authenticated;
