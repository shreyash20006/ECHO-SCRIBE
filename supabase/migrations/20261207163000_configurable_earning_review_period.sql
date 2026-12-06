alter table public.payout_settings add column if not exists earning_review_period_days integer;
alter table public.payout_settings drop constraint if exists payout_settings_earning_review_period_days_check;
alter table public.payout_settings add constraint payout_settings_earning_review_period_days_check check(earning_review_period_days is null or earning_review_period_days between 0 and 90);

create or replace function public.admin_generate_worker_payouts(p_cycle_monday date)
returns integer language plpgsql security definer set search_path='' as $$
declare v_min numeric(12,2); v_count integer; v_review_days integer; v_local_date date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 if not private.is_admin() then raise exception 'Administrator access required'; end if;
 if extract(isodow from p_cycle_monday)<>1 or p_cycle_monday>v_local_date or p_cycle_monday<v_local_date-6 then raise exception 'Generate payouts for this week’s Monday cycle'; end if;
 select minimum_payout_amount,earning_review_period_days into v_min,v_review_days from public.payout_settings where id=true;
 if v_review_days is not null then
  with released as (
   update public.worker_earnings e set status='available',released_at=now()
   from public.orders o where o.id=e.order_id and o.status='completed' and e.status='pending'
   and e.created_at<=now()-make_interval(days=>v_review_days)
   returning e.id
  ) insert into public.worker_payout_audit(actor_id,action,entity_type,entity_id,details)
    select auth.uid(),'earning_review_period_elapsed','worker_earning',r.id,jsonb_build_object('review_period_days',v_review_days) from released r;
 end if;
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
