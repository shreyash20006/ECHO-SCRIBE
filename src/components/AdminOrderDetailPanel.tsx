import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock3, IndianRupee, Package, RotateCcw, ShieldAlert, Truck, UserRound, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { AdminCodControls } from './AdminCodControls';
import { AdminRefundModal, type RefundModalTarget } from './AdminRefundModal';
import { OrderReferenceFilesList } from './StudentReferenceUploader';
import { formatMoneyInr } from '../lib/workflowState';

const STAGES = ['customer_to_runner', 'runner_to_writer', 'writer_to_runner', 'runner_to_customer'] as const;
const STAGE_LABELS: Record<string, string> = {
  customer_to_runner: 'Customer → Runner',
  runner_to_writer: 'Runner → Writer',
  writer_to_runner: 'Writer → Runner',
  runner_to_customer: 'Runner → Customer',
};

export function orderStatusBadgeClass(status: string): string {
  if (status === 'completed') return 'adm-badge adm-badge-success';
  if (['disputed', 'cancelled', 'cancellation_requested', 'expired'].includes(status)) return 'adm-badge adm-badge-error';
  if (['submitted', 'quoted'].includes(status)) return 'adm-badge adm-badge-warning';
  if (['in_progress', 'ready_for_collection', 'out_for_delivery'].includes(status)) return 'adm-badge adm-badge-lime';
  return 'adm-badge adm-badge-info';
}

interface AdminOrderDetailPanelProps {
  order: any;
  customerProfile: any;
  paidPaise: number;
  approvedWriters: any[];
  approvedRunners: any[];
  orderAssignments: any[];
  runnerTasks: any[];
  handovers: any[];
  timelineEvents: any[];
  quoteValue: string;
  offerWriterId: string;
  runnerId: string;
  onQuoteChange: (val: string) => void;
  onOfferWriterChange: (val: string) => void;
  onRunnerIdChange: (val: string) => void;
  onSaveQuote: () => void;
  onOfferWriter: () => void;
  onAssignRunner: (stage: string) => void;
  onFlagDispute: () => void;
  onClose: () => void;
  onMessage: (msg: string) => void;
  onReload: () => void;
}

export function AdminOrderDetailPanel({
  order,
  customerProfile,
  paidPaise,
  approvedWriters,
  approvedRunners,
  orderAssignments,
  runnerTasks,
  handovers,
  timelineEvents,
  quoteValue,
  offerWriterId,
  runnerId,
  onQuoteChange,
  onOfferWriterChange,
  onRunnerIdChange,
  onSaveQuote,
  onOfferWriter,
  onAssignRunner,
  onFlagDispute,
  onClose,
  onMessage,
  onReload,
}: AdminOrderDetailPanelProps) {
  const [orderFiles, setOrderFiles] = useState<Array<{ id: string; object_path: string; original_name: string; mime_type: string; byte_size: number }>>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [orderPayments, setOrderPayments] = useState<Array<{ id: string; amount_paise: number; status: string; cashfree_order_id: string | null; cf_payment_id: string | null; refunded_paise: number }>>([]);
  const [refundTarget, setRefundTarget] = useState<RefundModalTarget | null>(null);

  useEffect(() => {
    if (!supabase || !order?.id) {
      setOrderFiles([]);
      setOrderPayments([]);
      return;
    }
    let active = true;
    setFilesLoading(true);
    void Promise.all([
      supabase
        .from('order_files')
        .select('id,object_path,original_name,mime_type,byte_size')
        .eq('order_id', order.id),
      supabase
        .from('payments')
        .select('id,amount_paise,status,cashfree_order_id,cf_payment_id')
        .eq('order_id', order.id)
        .in('status', ['captured', 'partially_refunded', 'refunded'])
        .order('created_at', { ascending: false }),
      supabase
        .from('refunds')
        .select('payment_id,amount_paise,status')
        .eq('order_id', order.id),
    ]).then(([fRes, pRes, rRes]) => {
      if (!active) return;
      setOrderFiles(fRes.data ?? []);
      const refundedByPayment = new Map<string, number>();
      for (const r of (rRes.data ?? []) as Array<{ payment_id: string; amount_paise: number; status: string }>) {
        if (['failed', 'rejected'].includes(String(r.status))) continue;
        refundedByPayment.set(r.payment_id, (refundedByPayment.get(r.payment_id) ?? 0) + Number(r.amount_paise || 0));
      }
      setOrderPayments(
        ((pRes.data ?? []) as Array<{ id: string; amount_paise: number; status: string; cashfree_order_id: string | null; cf_payment_id: string | null }>).map(p => ({
          ...p,
          refunded_paise: refundedByPayment.get(p.id) ?? 0,
        })),
      );
      setFilesLoading(false);
    });
    return () => { active = false; };
  }, [order?.id, paidPaise]);

  const orderTasks = runnerTasks.filter(t => t.order_id === order.id);
  const orderHandovers = handovers.filter(h => h.order_id === order.id);
  const orderEvents = timelineEvents.filter(ev => ev.order_id === order.id);
  const assignment = orderAssignments.find(a => a.order_id === order.id);
  const assignedWriter = assignment ? approvedWriters.find(w => w.user_id === assignment.writer_id) : null;

  const totalPaise = Number(order.total_amount_paise ?? Math.round(Number(order.final_quote || 0) * 100));
  const balancePaise = Math.max(totalPaise - paidPaise, 0);

  return (
    <section
      aria-label={`Order ${String(order.id).slice(0, 8)} 4-panel details`}
      className="p-5 md:p-6 rounded-[16px] bg-[#171817] border border-[#B6F20D]/50 flex flex-col gap-5"
    >
      {/* Detail Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#343834]">
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={onClose}
            className="subtle-button"
            aria-label="Back to orders list"
          >
            <ArrowLeft size={15} /> All Orders
          </button>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0 font-mono-code">
                Order #{String(order.id).slice(0, 8).toUpperCase()}
              </h2>
              <span className={orderStatusBadgeClass(order.status)}>
                {String(order.status || '').replaceAll('_', ' ')}
              </span>
              {order.cod_approved && <span className="adm-badge adm-badge-lime">COD APPROVED</span>}
            </div>
            <p className="text-[12px] text-[#92978F] m-0 mt-0.5">
              Created {new Date(order.created_at).toLocaleString('en-IN')} · Due {new Date(order.deadline_at).toLocaleString('en-IN')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {['assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery', 'completed'].includes(order.status) && (
            <button type="button" className="subtle-button text-[#FCA5A5]" onClick={onFlagDispute}>
              <ShieldAlert size={15} /> Flag dispute
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order details"
            className="w-9 h-9 rounded-[10px] bg-[#222522] border border-[#343834] text-[#92978F] hover:text-[#F5F5F0] flex items-center justify-center cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* 4-Panel Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Panel 1: Customer & Manual Specifications */}
        <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-3">
          <div className="flex items-center gap-2 text-[#B6F20D] text-[12px] font-semibold uppercase tracking-wider">
            <UserRound size={15} /> 1. Customer &amp; Manual Specs
          </div>
          <div className="grid grid-cols-2 gap-3 text-[13px]">
            <div>
              <span className="text-[11px] text-[#92978F] block">Student</span>
              <b className="text-[#F5F5F0]">{customerProfile?.full_name || `Student ${String(order.customer_id).slice(0, 8)}`}</b>
              {customerProfile?.phone && <span className="text-[11px] text-[#92978F] block font-mono-code">{customerProfile.phone}</span>}
            </div>
            <div>
              <span className="text-[11px] text-[#92978F] block">Pickup Location</span>
              <b className="text-[#F5F5F0]">{order.pickup_location || 'Campus coordinated'}</b>
            </div>
            <div>
              <span className="text-[11px] text-[#92978F] block">Page Count</span>
              <b className="font-mono-code text-[#F5F5F0]">{order.page_count} pages</b>
            </div>
            <div>
              <span className="text-[11px] text-[#92978F] block">Customer ID</span>
              <b className="font-mono-code text-[12px] text-[#92978F]">{String(order.customer_id).slice(0, 12)}</b>
            </div>
          </div>

          <div className="pt-2 border-t border-[#292D28]">
            <span className="text-[11px] text-[#92978F] uppercase font-semibold block mb-2">
              Student uploaded reference files
            </span>
            {filesLoading ? (
              <p className="text-[12px] text-[#92978F] m-0">Loading reference files…</p>
            ) : orderFiles.length > 0 ? (
              <OrderReferenceFilesList files={orderFiles} />
            ) : (
              <p className="text-[12px] text-[#92978F] m-0">No reference files attached to this order.</p>
            )}
          </div>
        </div>

        {/* Panel 2: Payment & Price Breakdown + Quote / COD Controls */}
        <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-3">
          <div className="flex items-center gap-2 text-[#B6F20D] text-[12px] font-semibold uppercase tracking-wider">
            <IndianRupee size={15} /> 2. Payment &amp; Price Breakdown
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[12px]">
            <div className="p-2.5 rounded-[10px] bg-[#171817] border border-[#292D28]">
              <span className="text-[#92978F] block">Final Quote</span>
              <b className="font-mono-code text-[14px] text-[#F5F5F0]">
                {order.final_quote ? `₹${order.final_quote}` : 'Pending quote'}
              </b>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#171817] border border-[#292D28]">
              <span className="text-[#92978F] block">Order Total</span>
              <b className="font-mono-code text-[14px] text-[#F5F5F0]">{formatMoneyInr(totalPaise)}</b>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#171817] border border-[#292D28]">
              <span className="text-[#92978F] block">Paid / Remaining</span>
              <b className="font-mono-code text-[14px] text-[#86EFAC]">
                {formatMoneyInr(paidPaise)} / {formatMoneyInr(balancePaise)}
              </b>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#171817] border border-[#292D28]">
              <span className="text-[#92978F] block">Writer Earning</span>
              <b className="font-mono-code text-[#F5F5F0]">{formatMoneyInr(Number(order.writer_earning_paise || 0))}</b>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#171817] border border-[#292D28]">
              <span className="text-[#92978F] block">Runner Fee</span>
              <b className="font-mono-code text-[#F5F5F0]">{formatMoneyInr(Number(order.runner_fee_paise || 0))}</b>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#171817] border border-[#292D28]">
              <span className="text-[#92978F] block">Platform Fee</span>
              <b className="font-mono-code text-[#F5F5F0]">{formatMoneyInr(Number(order.platform_commission_paise || 0))}</b>
            </div>
          </div>

          {(order.status === 'submitted' || order.status === 'quoted') && (
            <div className="handover-controls pt-2 border-t border-[#292D28]">
              <input
                aria-label="Final quote"
                type="number"
                min="1"
                step="0.01"
                placeholder="Set final quote (₹)"
                value={quoteValue}
                onChange={e => onQuoteChange(e.target.value)}
              />
              <button className="button button-small" type="button" onClick={onSaveQuote}>
                Save quote
              </button>
            </div>
          )}

          <AdminCodControls order={order} onMessage={onMessage} onUpdate={onReload} />

          {orderPayments.length > 0 && (
            <div className="flex flex-col gap-2 pt-2 border-t border-[#292D28]">
              <span className="text-[11px] text-[#92978F] uppercase font-semibold">Captured Payments &amp; Refunds</span>
              {orderPayments.map(p => {
                const remaining = Math.max(Number(p.amount_paise) - p.refunded_paise, 0);
                const canRefund = remaining >= 100 && ['captured', 'partially_refunded'].includes(p.status);
                return (
                  <div key={p.id} className="p-2.5 rounded-[10px] bg-[#171817] border border-[#292D28] flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <div>
                      <b className="text-[#F5F5F0] font-mono-code">
                        {formatMoneyInr(Number(p.amount_paise))} · {p.status.replaceAll('_', ' ').toUpperCase()}
                      </b>
                      <small className="block text-[#92978F] font-mono-code">
                        {p.cf_payment_id || p.cashfree_order_id || p.id.slice(0, 8)}
                        {p.refunded_paise > 0 ? ` · refunded ${formatMoneyInr(p.refunded_paise)}` : ''}
                      </small>
                    </div>
                    {canRefund && (
                      <button
                        type="button"
                        onClick={() =>
                          setRefundTarget({
                            targetType: 'order_payment',
                            targetId: p.id,
                            label: `Order #${String(order.id).slice(0, 8).toUpperCase()}`,
                            maxRefundPaise: remaining,
                            hasCashfreeOrderId: Boolean(p.cashfree_order_id),
                          })
                        }
                        className="subtle-button text-[#FCA5A5]"
                      >
                        <RotateCcw size={13} /> Refund
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Panel 3: Writer & Runner Assignment */}
        <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-3">
          <div className="flex items-center gap-2 text-[#B6F20D] text-[12px] font-semibold uppercase tracking-wider">
            <Truck size={15} /> 3. Writer &amp; Runner Assignment
          </div>

          <div className="p-3 rounded-[10px] bg-[#171817] border border-[#292D28] text-[13px]">
            <span className="text-[11px] text-[#92978F] block">Assigned Writer</span>
            {assignment ? (
              <b className="text-[#F5F5F0]">
                {assignedWriter?.full_name || `Writer ${String(assignment.writer_id).slice(0, 8)}`}
                {assignedWriter?.college_name ? ` · ${assignedWriter.college_name}` : ''}
              </b>
            ) : (
              <span className="text-[#92978F]">No writer locked in yet</span>
            )}
          </div>

          {['quote_confirmed', 'matching'].includes(order.status) && (
            <div className="flex flex-wrap items-center gap-2 p-3 rounded-[10px] bg-[#171817] border border-[#292D28]">
              <select
                aria-label="Approved writer"
                value={offerWriterId}
                onChange={e => onOfferWriterChange(e.target.value)}
                className="flex-1 min-w-[180px]"
              >
                <option value="">Select approved writer</option>
                {approvedWriters.map(x => (
                  <option key={x.user_id} value={x.user_id}>
                    {x.full_name || x.user_id.slice(0, 8)} {x.college_name ? `(${x.college_name})` : ''}
                  </option>
                ))}
              </select>
              <button className="button button-small" type="button" disabled={!offerWriterId} onClick={onOfferWriter}>
                Offer to writer
              </button>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <span className="text-[11px] text-[#92978F] uppercase font-semibold">Runner Tasks ({orderTasks.length})</span>
            {orderTasks.length > 0 ? (
              orderTasks.map(task => {
                const r = approvedRunners.find(item => item.user_id === task.runner_id);
                return (
                  <div key={task.id} className="p-2.5 rounded-[10px] bg-[#171817] border border-[#292D28] flex items-center justify-between gap-2 text-[12px]">
                    <div>
                      <b className="text-[#F5F5F0] block">{STAGE_LABELS[task.stage] || task.stage}</b>
                      <small className="text-[#92978F]">
                        {r?.full_name || `Runner ${String(task.runner_id).slice(0, 8)}`} · {new Date(task.assigned_at).toLocaleString('en-IN')}
                      </small>
                    </div>
                    <span className={task.status === 'completed' ? 'adm-badge adm-badge-success' : 'adm-badge adm-badge-lime'}>
                      {String(task.status).toUpperCase()}
                    </span>
                  </div>
                );
              })
            ) : (
              <p className="text-[12px] text-[#92978F] m-0">No runner pickup tasks assigned yet.</p>
            )}
          </div>

          {['assigned', 'in_progress', 'ready_for_collection', 'out_for_delivery'].includes(order.status) && (
            <div className="flex flex-col gap-2 pt-2 border-t border-[#292D28]">
              <select aria-label="Approved runner" value={runnerId} onChange={e => onRunnerIdChange(e.target.value)}>
                <option value="">Select active runner for manual dispatch</option>
                {approvedRunners
                  .filter(x => x.operational_status === 'active')
                  .map(x => (
                    <option key={x.user_id} value={x.user_id}>
                      {x.full_name || x.user_id.slice(0, 8)} ({x.coverage_areas || 'Campus'})
                    </option>
                  ))}
              </select>
              <div className="flex flex-wrap gap-1.5">
                {STAGES.map(s => (
                  <button
                    key={s}
                    type="button"
                    className="subtle-button"
                    disabled={!runnerId}
                    onClick={() => onAssignRunner(s)}
                  >
                    {STAGE_LABELS[s]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Panel 4: Status Timeline & OTP/QR Handover History */}
        <div className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-col gap-3">
          <div className="flex items-center gap-2 text-[#B6F20D] text-[12px] font-semibold uppercase tracking-wider">
            <Clock3 size={15} /> 4. Status Timeline &amp; Handovers
          </div>

          <div className="flex flex-wrap gap-1.5">
            {STAGES.map(s => {
              const verified = orderHandovers.find(h => h.stage === s);
              return (
                <span
                  key={s}
                  className={verified ? 'adm-badge adm-badge-success' : 'adm-badge adm-badge-neutral'}
                >
                  {verified ? <CheckCircle2 size={12} /> : <Package size={12} />}
                  {STAGE_LABELS[s]}
                </span>
              );
            })}
          </div>

          <div className="flex flex-col gap-2 max-h-64 overflow-y-auto pr-1">
            {orderEvents.length > 0 ? (
              orderEvents.map(ev => (
                <div key={ev.id} className="p-2.5 rounded-[10px] bg-[#171817] border border-[#292D28] text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <b className="text-[#F5F5F0]">{String(ev.event_type).replaceAll('.', ' · ').replaceAll('_', ' ')}</b>
                    <span className="font-mono-code text-[11px] text-[#92978F]">
                      {new Date(ev.created_at).toLocaleString('en-IN')}
                    </span>
                  </div>
                  {ev.actor_id && (
                    <small className="text-[#92978F] block mt-0.5 font-mono-code">
                      Actor {String(ev.actor_id).slice(0, 8)}
                    </small>
                  )}
                </div>
              ))
            ) : (
              <p className="text-[12px] text-[#92978F] m-0">No marketplace events recorded for this order yet.</p>
            )}
          </div>
        </div>
      </div>

      {refundTarget && (
        <AdminRefundModal
          target={refundTarget}
          onClose={() => setRefundTarget(null)}
          onSuccess={msg => {
            onMessage(msg);
            onReload();
          }}
        />
      )}
    </section>
  );
}
