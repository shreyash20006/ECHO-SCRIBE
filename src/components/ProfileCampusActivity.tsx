import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Check, Clock3 } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { formatOrderLifecycleLabel } from '../lib/workflowState.js';

type OrderRow = {
  id: string;
  status?: string | null;
  created_at?: string | null;
  final_quote?: number | null;
  page_count?: number | null;
  pickup_location?: string | null;
};

export function ProfileCampusActivity() {
  const { user, roles } = useAuth();
  const [orders, setOrders] = useState<OrderRow[]>([]);

  useEffect(() => {
    if (!supabase || !user?.id) return;
    let active = true;
    void supabase
      .from('orders')
      .select('id,status,created_at,final_quote,page_count,pickup_location')
      .eq('customer_id', user.id)
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        if (active) setOrders((data ?? []) as OrderRow[]);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const activeOrders = orders.filter(order => !['completed', 'cancelled', 'expired'].includes(String(order.status || '')));
  const needsAction = orders.filter(order => ['submitted', 'quoted', 'quote_confirmed'].includes(String(order.status || '')));
  const completed = orders.filter(order => order.status === 'completed');
  const recent = orders.slice(0, 4);
  const hasWorkerRole = roles.includes('writer') || roles.includes('runner') || roles.includes('admin');

  return (
    <section className="dashboard-list flex flex-col gap-4">
      <div className="list-heading">
        <div>
          <div className="eyebrow">CAMPUS ACTIVITY</div>
          <h2>Orders &amp; shortcuts</h2>
        </div>
        <Link to="/app/orders" className="text-[13px] font-semibold text-[#B6F20D] no-underline hover:underline">
          All orders <ArrowUpRight size={14} />
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834]">
          <small className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#92978F]">Active orders</small>
          <b className="block text-[22px] text-[#F5F5F0] mt-1">{activeOrders.length}</b>
        </div>
        <div className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834]">
          <small className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#92978F]">Needs action</small>
          <b className="block text-[22px] text-[#F5F5F0] mt-1">{needsAction.length}</b>
        </div>
        <div className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834]">
          <small className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#92978F]">Completed</small>
          <b className="block text-[22px] text-[#F5F5F0] mt-1">{completed.length}</b>
        </div>
      </div>

      {recent.length > 0 ? (
        <div className="flex flex-col gap-2">
          {recent.map(order => (
            <Link className="activity-row" key={order.id} to="/app/orders">
              <span className="activity-icon"><Clock3 size={17} /></span>
              <div>
                <b className="font-mono-code">Order #{String(order.id).slice(0, 8).toUpperCase()}</b>
                <small>
                  {order.created_at ? new Date(order.created_at).toLocaleDateString('en-IN') : '—'}
                  {order.final_quote ? ` · ₹${order.final_quote}` : ''}
                  {order.status ? ` · ${formatOrderLifecycleLabel({ ...order, status: String(order.status) })}` : ''}
                </small>
              </div>
              <span className="status-tag">{String(order.status || 'submitted').replaceAll('_', ' ')}</span>
            </Link>
          ))}
        </div>
      ) : (
        <p className="text-[13px] text-[#92978F] m-0">No orders yet. Start a manual request from Campus Home.</p>
      )}

      <div className="flex flex-wrap gap-2.5">
        <Link className="button button-small" to="/app/orders/new">
          Create new order <ArrowUpRight size={15} />
        </Link>
        <Link className="subtle-button" to="/app/explore">
          Explore manuals
        </Link>
        <Link className="subtle-button" to="/app">
          Campus Home
        </Link>
      </div>

      {hasWorkerRole ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {roles.includes('writer') && (
            <Link className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline" to="/app/writer">
              <span className="text-[11px] font-semibold text-[#B6F20D]">WRITER</span>
              <h3 className="text-[16px] font-bold text-[#F5F5F0] mt-1 mb-0.5">Writer workspace</h3>
              <p className="text-[12px] text-[#92978F] m-0">Quotes, offers and assigned manuals.</p>
            </Link>
          )}
          {roles.includes('runner') && (
            <Link className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline" to="/app/runner">
              <span className="text-[11px] font-semibold text-[#B6F20D]">RUNNER</span>
              <h3 className="text-[16px] font-bold text-[#F5F5F0] mt-1 mb-0.5">Runner dispatch</h3>
              <p className="text-[12px] text-[#92978F] m-0">Pickups, handovers and returns.</p>
            </Link>
          )}
          {roles.includes('admin') && (
            <Link className="p-4 rounded-[14px] bg-[#263500] border border-[#B6F20D]/50 no-underline" to="/admin">
              <span className="text-[11px] font-semibold text-[#D7FF81]">ADMIN</span>
              <h3 className="text-[16px] font-bold text-[#F5F5F0] mt-1 mb-0.5">Admin console</h3>
              <p className="text-[12px] text-[#D7FF81]/80 m-0">Reviews, quotes, dispatch and payouts.</p>
            </Link>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2.5">
          <Link className="subtle-button" to="/join/writer">Apply as Writer <ArrowUpRight size={15} /></Link>
          <Link className="subtle-button" to="/join/delivery-partner">Apply as Runner <ArrowUpRight size={15} /></Link>
        </div>
      )}

      <p className="text-[12px] text-[#92978F] m-0 flex items-center gap-1.5">
        <Check size={14} aria-hidden="true" /> Saved addresses stay in the academic profile form below.
      </p>
    </section>
  );
}
