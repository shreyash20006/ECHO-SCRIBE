import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { AdminRefundModal, type RefundModalTarget } from './AdminRefundModal';

type FinanceTab = 'summary' | 'payments' | 'captures' | 'webhooks' | 'commission' | 'writer' | 'runner' | 'payouts' | 'cod' | 'refunds' | 'reconciliation' | 'audit';
const tabs: { id: FinanceTab; label: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'payments', label: 'Payment logs' },
  { id: 'captures', label: 'Capture logs' },
  { id: 'webhooks', label: 'Webhook logs' },
  { id: 'commission', label: 'Commission ledger' },
  { id: 'writer', label: 'Writer earnings' },
  { id: 'runner', label: 'Runner earnings' },
  { id: 'payouts', label: 'Payout logs' },
  { id: 'cod', label: 'COD' },
  { id: 'refunds', label: 'Refunds' },
  { id: 'reconciliation', label: 'Reconciliation' },
  { id: 'audit', label: 'Audit log' },
];
const money = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format((Number(value) || 0) / 100);
const when = (value: string | null | undefined) => (value ? new Date(value).toLocaleString('en-IN') : '—');
const PAGE_SIZE = 20;

function Rows({
  rows,
  children,
  empty,
  page,
  onPage,
}: {
  rows: any[];
  children: (row: any) => React.ReactNode;
  empty: string;
  page: number;
  onPage: (next: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visible = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  if (!rows.length) return <p className="finance-empty">{empty}</p>;
  return (
    <>
      <div className="finance-row-list">
        {visible.map((row, i) => (
          <article className="finance-row" key={row.id || row.event_id || row.reference_key || row.cashfree_settlement_id || row.razorpay_settlement_id || i}>
            {children(row)}
          </article>
        ))}
      </div>
      {totalPages > 1 && (
        <div className="admin-pagination">
          <button type="button" className="subtle-button" disabled={currentPage <= 1} onClick={() => onPage(currentPage - 1)}>
            Previous
          </button>
          <span>Page {currentPage} of {totalPages}</span>
          <button type="button" className="subtle-button" disabled={currentPage >= totalPages} onClick={() => onPage(currentPage + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  );
}

export function AdminFinanceControlRoom() {
  const [tab, setTab] = useState<FinanceTab>('summary');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Record<string, any[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refundTarget, setRefundTarget] = useState<RefundModalTarget | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    setBusy(true);
    setError('');
    const results = await Promise.all([
      supabase.from('orders').select('id,status,page_count,total_amount_paise,service_subtotal_paise,platform_commission_paise,runner_fee_paise,writer_earning_paise,created_at').order('created_at', { ascending: false }).limit(300),
      supabase.from('payments').select('*').order('created_at', { ascending: false }).limit(300),
      supabase.from('payment_webhook_events').select('*').order('received_at', { ascending: false }).limit(300),
      supabase.from('financial_ledger').select('id,account_user_id,account_type,order_id,payment_id,entry_type,direction,amount_paise,reference_key,description,source,actor_id,created_at').order('created_at', { ascending: false }).limit(500),
      supabase.from('worker_earnings').select('id,worker_id,worker_role,order_id,gross_amount,adjustments,net_amount,status,hold_reason,created_at,released_at,payout_id').order('created_at', { ascending: false }).limit(300),
      supabase.from('worker_payouts').select('id,worker_id,worker_role,cycle_monday,amount,status,reviewed_at,utr_reference,transfer_date,paid_at,failure_reason,created_at').order('created_at', { ascending: false }).limit(300),
      supabase.from('cod_collections').select('id,order_id,customer_id,collected_by,amount_paise,method,reference,collected_at').order('collected_at', { ascending: false }).limit(300),
      supabase.from('refunds').select('*').order('created_at', { ascending: false }).limit(300),
      supabase.from('settlement_records').select('*').order('created_at', { ascending: false }).limit(300),
      supabase.from('financial_audit_logs').select('id,actor_id,action,entity_type,entity_id,created_at').order('created_at', { ascending: false }).limit(300),
    ]);
    const labels = ['orders', 'payments', 'webhooks', 'ledger', 'earnings', 'payouts', 'cod', 'refunds', 'settlements', 'audit'];
    const next: Record<string, any[]> = {};
    const failed: string[] = [];
    results.forEach((result: any, index: number) => {
      next[labels[index]] = result.data || [];
      if (result.error) failed.push(`${labels[index]} (${result.error.message})`);
    });
    setData(next);
    setError(failed.length ? `Some finance records could not be loaded: ${failed.join(', ')}.` : '');
    setBusy(false);
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [tab]);

  const orders = data.orders || [];
  const payments = data.payments || [];
  const ledger = data.ledger || [];
  const earnings = data.earnings || [];
  const payouts = data.payouts || [];
  const cod = data.cod || [];
  const refunds = data.refunds || [];
  const settlements = data.settlements || [];
  const captures = payments.filter(x => x.status === 'captured');

  const captured = captures.reduce((sum, x) => sum + Number(x.amount_paise || 0), 0);
  const failed = payments.filter(x => x.status === 'failed').reduce((sum, x) => sum + Number(x.amount_paise || 0), 0);
  const refunded = refunds.filter(x => ['processed', 'partially_refunded'].includes(x.status)).reduce((sum, x) => sum + Number(x.amount_paise || 0), 0);
  const commission = ledger.filter(x => x.account_type === 'platform' && x.entry_type === 'platform_commission' && x.direction === 'credit').reduce((sum, x) => sum + Number(x.amount_paise || 0), 0);
  const payable = earnings.filter(x => ['pending', 'available', 'on_hold', 'disputed'].includes(x.status)).reduce((sum, x) => sum + Math.round(Number(x.net_amount || 0) * 100), 0);
  const pendingSettlement = settlements.filter(x => x.reconciliation_status === 'unreconciled').reduce((sum, x) => sum + Number(x.net_amount_paise || 0), 0);
  const settled = settlements.filter(x => ['matched', 'bank_confirmed'].includes(x.reconciliation_status)).reduce((sum, x) => sum + Number(x.net_amount_paise || 0), 0);
  const codAmount = cod.reduce((sum, x) => sum + Number(x.amount_paise || 0), 0);
  const unreconciled = settlements.filter(x => ['unreconciled', 'difference'].includes(x.reconciliation_status)).length;
  const metric = (label: string, value: string) => <article className="finance-metric" key={label}><small>{label}</small><b>{value}</b></article>;

  return (
    <section className="dashboard-list finance-control-room">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">FINANCE / OPERATIONS</span>
          <h2>Marketplace control room</h2>
        </div>
        <button className="subtle-button" type="button" disabled={busy} onClick={() => void load()}>
          <RefreshCw size={15} /> {busy ? 'Loading…' : 'Refresh records'}
        </button>
      </div>
      <p>Read-only provider and ledger reporting. Internal payable balances are separate from money actually transferred by Admin.</p>
      <nav className="finance-tabs" aria-label="Finance sections">
        {tabs.map(item => (
          <button type="button" key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}>
            {item.label}
          </button>
        ))}
      </nav>
      {error && (
        <div className="inline-message" role="alert">
          {error} <button className="subtle-button" type="button" onClick={() => void load()}>Retry</button>
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-[12px] bg-[#143520] border border-[#22C55E]/40 text-[#86EFAC] text-[13px]" role="status">
          {notice}
        </div>
      )}
      {tab === 'summary' && (
        <>
          <div className="finance-metrics">
            {metric('Captured payments', money(captured))}
            {metric('Failed attempts', money(failed))}
            {metric('Refunded', money(refunded))}
            {metric('Platform commission', money(commission))}
            {metric('Worker payable (internal)', money(payable))}
            {metric('Pending settlement', money(pendingSettlement))}
            {metric('Reconciled / bank confirmed', money(settled))}
            {metric('COD collected', money(codAmount))}
            {metric('Unreconciled records', String(unreconciled))}
          </div>
          <Rows rows={orders.slice(0, 10)} page={page} onPage={setPage} empty="No orders yet.">
            {o => <><b>Order {String(o.id).slice(0, 8)} · {o.status.replaceAll('_', ' ')}</b><small>{o.page_count} pages · total {money(o.total_amount_paise || 0)} · service {money(o.service_subtotal_paise || 0)} · delivery {money(o.runner_fee_paise || 0)}</small></>}
          </Rows>
        </>
      )}
      {tab === 'payments' && (
        <Rows rows={payments} page={page} onPage={setPage} empty="No payment attempts recorded.">
          {p => {
            const refundedSum = refunds
              .filter(r => r.payment_id === p.id && !['failed', 'rejected'].includes(String(r.status)))
              .reduce((sum, r) => sum + Number(r.amount_paise || 0), 0);
            const remaining = Math.max(Number(p.amount_paise || 0) - refundedSum, 0);
            const canRefund = remaining >= 100 && ['captured', 'partially_refunded'].includes(String(p.status));
            return (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', width: '100%' }}>
                <div>
                  <b>Order {String(p.order_id).slice(0, 8)} · {money(p.amount_paise)} · {p.status}</b>
                  <small>{p.payment_gateway === 'razorpay' || p.razorpay_order_id ? 'Legacy Razorpay' : 'Cashfree'} · {p.payment_type.replaceAll('_', ' ')} · {p.payment_method || 'method pending'} · {p.cf_payment_id || p.cashfree_order_id || p.razorpay_payment_id || p.razorpay_order_id || 'No provider reference'} · {when(p.captured_at || p.created_at)}</small>
                  {p.failure_code && <small>Failure: {p.failure_code} · {p.failure_description}</small>}
                </div>
                {canRefund && (
                  <button
                    type="button"
                    className="subtle-button text-[#FCA5A5]"
                    onClick={() => setRefundTarget({
                      targetType: 'order_payment',
                      targetId: p.id,
                      label: `Order #${String(p.order_id).slice(0, 8).toUpperCase()}`,
                      maxRefundPaise: remaining,
                      hasCashfreeOrderId: Boolean(p.cashfree_order_id),
                    })}
                  >
                    <RotateCcw size={13} /> Refund
                  </button>
                )}
              </div>
            );
          }}
        </Rows>
      )}
      {tab === 'captures' && (
        <Rows rows={captures} page={page} onPage={setPage} empty="No captured payments recorded yet.">
          {p => {
            const refundedSum = refunds
              .filter(r => r.payment_id === p.id && !['failed', 'rejected'].includes(String(r.status)))
              .reduce((sum, r) => sum + Number(r.amount_paise || 0), 0);
            const remaining = Math.max(Number(p.amount_paise || 0) - refundedSum, 0);
            return (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', width: '100%' }}>
                <div>
                  <b>Captured {money(p.amount_paise)} · Order {String(p.order_id).slice(0, 8)}</b>
                  <small>{p.payment_type.replaceAll('_', ' ')} · {p.payment_method || (p.cf_payment_id ? 'Cashfree' : 'Gateway')} · Payment {p.cf_payment_id || p.razorpay_payment_id} · {when(p.captured_at)}</small>
                </div>
                {remaining >= 100 && (
                  <button
                    type="button"
                    className="subtle-button text-[#FCA5A5]"
                    onClick={() => setRefundTarget({
                      targetType: 'order_payment',
                      targetId: p.id,
                      label: `Order #${String(p.order_id).slice(0, 8).toUpperCase()}`,
                      maxRefundPaise: remaining,
                      hasCashfreeOrderId: Boolean(p.cashfree_order_id),
                    })}
                  >
                    <RotateCcw size={13} /> Refund
                  </button>
                )}
              </div>
            );
          }}
        </Rows>
      )}
      {tab === 'webhooks' && (
        <Rows rows={data.webhooks || []} page={page} onPage={setPage} empty="No verified webhook events.">
          {w => <><b>{w.event_type} · {w.processing_status}</b><small>Event {w.event_id} · payment {w.cf_payment_id || w.razorpay_payment_id || '—'} · order {w.cashfree_order_id || w.razorpay_order_id || '—'} · retries {w.retry_count} · {when(w.received_at)}</small>{w.safe_error && <small>{w.safe_error}</small>}</>}
        </Rows>
      )}
      {tab === 'commission' && (
        <Rows rows={ledger.filter(x => x.entry_type === 'platform_commission')} page={page} onPage={setPage} empty="No commission ledger entries have been generated.">
          {x => <><b>{money(x.amount_paise)} · {x.direction} · Order {String(x.order_id || '').slice(0, 8)}</b><small>{x.description} · {x.reference_key} · {when(x.created_at)}</small></>}
        </Rows>
      )}
      {(['writer', 'runner'] as FinanceTab[]).includes(tab) && (
        <Rows rows={earnings.filter(x => x.worker_role === tab)} page={page} onPage={setPage} empty={`No ${tab} earnings recorded.`}>
          {e => <><b>{tab.toUpperCase()} · Worker {String(e.worker_id).slice(0, 8)} · Order {String(e.order_id).slice(0, 8)} · {money(Math.round(Number(e.net_amount || 0) * 100))}</b><small>{e.status} · {e.hold_reason || 'No hold reason'} · {when(e.released_at || e.created_at)}</small></>}
        </Rows>
      )}
      {tab === 'payouts' && (
        <Rows rows={payouts} page={page} onPage={setPage} empty="No manual payout records.">
          {p => <><b>{p.worker_role.toUpperCase()} · Worker {String(p.worker_id).slice(0, 8)} · {money(Math.round(Number(p.amount || 0) * 100))} · {p.status}</b><small>Monday cycle {p.cycle_monday} · {p.utr_reference ? `UTR ${p.utr_reference}` : 'No transfer reference'} · {when(p.paid_at || p.created_at)}</small></>}
        </Rows>
      )}
      {tab === 'cod' && (
        <Rows rows={cod} page={page} onPage={setPage} empty="No COD collection records.">
          {c => <><b>Order {String(c.order_id).slice(0, 8)} · {money(c.amount_paise)} · {c.method}</b><small>Collector {String(c.collected_by).slice(0, 8)} · reference {c.reference} · {when(c.collected_at)}</small></>}
        </Rows>
      )}
      {tab === 'refunds' && (
        <Rows rows={refunds} page={page} onPage={setPage} empty="No refund records in the database.">
          {r => <><b>{money(r.amount_paise)} · {r.status} · Order {String(r.order_id).slice(0, 8)}</b><small>Provider refund {r.cashfree_refund_id || r.razorpay_refund_id || 'not assigned'} · payment {String(r.payment_id).slice(0, 8)} · {r.reason} · {when(r.created_at)}</small></>}
        </Rows>
      )}
      {tab === 'reconciliation' && (
        <>
          <Rows rows={settlements} page={page} onPage={setPage} empty="No provider settlements imported yet.">
            {s => <><b>{s.cashfree_settlement_id || s.razorpay_settlement_id || String(s.id).slice(0, 12)} · {s.reconciliation_status} · net {money(s.net_amount_paise)}</b><small>{s.settlement_date} · gross {money(s.gross_amount_paise)} · fees {money(Number(s.fee_paise) + Number(s.fee_tax_paise))} · difference {money(s.difference_paise)} · bank credit {when(s.bank_credited_at)}</small></>}
          </Rows>
          <p className="finance-empty">Settlements only show confirmed provider/bank records.</p>
        </>
      )}
      {tab === 'audit' && (
        <Rows rows={data.audit || []} page={page} onPage={setPage} empty="No finance audit actions yet.">
          {a => <><b>{a.action} · {a.entity_type} {String(a.entity_id).slice(0, 12)}</b><small>Actor {a.actor_id ? String(a.actor_id).slice(0, 8) : 'system'} · {when(a.created_at)}</small></>}
        </Rows>
      )}
      {refundTarget && (
        <AdminRefundModal
          target={refundTarget}
          onClose={() => setRefundTarget(null)}
          onSuccess={msg => {
            setNotice(msg);
            void load();
          }}
        />
      )}
    </section>
  );
}
