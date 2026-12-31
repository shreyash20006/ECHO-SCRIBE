import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CreditCard,
  Footprints,
  Headphones,
  Pencil,
  ReceiptText,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { CashfreeCheckout } from './CashfreeCheckout';
import { formatMoneyInr } from '../lib/workflowState';

export type EchoTrackingOrder = {
  id: string;
  status: string;
  page_count?: number;
  pickup_location?: string;
  deadline_at?: string;
  created_at?: string;
  final_quote?: number | null;
  total_amount_paise?: number | null;
  service_subtotal_paise?: number | null;
  runner_fee_paise?: number | null;
  advance_percent?: number | null;
  payment_mode?: string | null;
  cod_approved?: boolean | null;
  title?: string;
  subtitle?: string;
};

type Props = {
  order: EchoTrackingOrder;
  statusLabel: string;
  verifiedStages: string[];
  stageTimestamps?: Record<string, string>;
  payments?: any[];
  codCollections?: any[];
  totalPaise?: number;
  paidPaise?: number;
  duePaise?: number;
  writerName?: string;
  writerStatus?: string;
  runnerName?: string;
  runnerStatus?: string;
  onConfirmQuote?: () => void;
  onPaymentResult?: (msg: string) => void;
  onOpenReceipt?: (payment: any) => void;
  onBack: () => void;
  children?: React.ReactNode;
};

const TIMELINE_STAGES = [
  { key: 'pickup_pending', title: '1. Pickup pending', desc: 'Blank manual pickup scheduled on campus.', handoverStage: '' },
  { key: 'collected', title: '2. Collected', desc: 'Student -> Runner handover verified.', handoverStage: 'customer_to_runner' },
  { key: 'handed_to_writer', title: '3. Handed to writer', desc: 'Runner -> Writer handover verified. Preparation active.', handoverStage: 'runner_to_writer' },
  { key: 'manual_ready', title: '4. Manual ready', desc: 'Writer marked manual ready for pickup.', handoverStage: 'order.ready_for_collection' },
  { key: 'collected_from_writer', title: '5. Collected from writer', desc: 'Writer -> Runner handover verified.', handoverStage: 'writer_to_runner' },
  { key: 'out_for_delivery', title: '6. Out for delivery', desc: 'Runner en route to campus drop-off point.', handoverStage: 'order.out_for_delivery' },
  { key: 'delivered', title: '7. Delivered (QR/OTP verified)', desc: 'Runner -> Student handover verified.', handoverStage: 'runner_to_customer' },
];

function resolveActiveStageIndex(status: string, verifiedStages: string[]): number {
  if (status === 'completed' || verifiedStages.includes('runner_to_customer')) return 6;
  if (status === 'out_for_delivery') return 5;
  if (verifiedStages.includes('writer_to_runner')) return 4;
  if (status === 'ready_for_collection') return 3;
  if (status === 'in_progress' || verifiedStages.includes('runner_to_writer')) return 2;
  if (verifiedStages.includes('customer_to_runner')) return 1;
  return 0;
}

function formatShortTimestamp(iso?: string) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function EchoOrderTrackingView({
  order,
  statusLabel,
  verifiedStages,
  stageTimestamps = {},
  payments = [],
  codCollections = [],
  totalPaise = 0,
  paidPaise = 0,
  duePaise = 0,
  writerName = 'Awaiting assignment',
  writerStatus = 'Pending',
  runnerName = 'Awaiting dispatch',
  runnerStatus = 'Pending',
  onConfirmQuote,
  onPaymentResult,
  onOpenReceipt,
  onBack,
  children,
}: Props) {
  const [showSupport, setShowSupport] = useState(false);
  const activeIdx = resolveActiveStageIndex(order.status, verifiedStages);
  const isDelivered = order.status === 'completed' || activeIdx >= 6;
  const shortId = order.id.slice(0, 8).toUpperCase();
  const capturedCount = paidPaise > 0 ? 1 : payments.filter(p => p.status === 'captured' || p.status === 'partially_refunded').length;

  const canPayOnlineOrCod =
    duePaise > 0
    && ['quote_confirmed', 'matching', 'assigned', 'in_progress'].includes(order.status);
  const canPayBalanceOnDeliveryReady =
    duePaise > 0
    && ['ready_for_collection', 'out_for_delivery'].includes(order.status)
    && order.payment_mode !== 'cod';

  return (
    <div className="w-full bg-[#0A0A0A] text-[#F5F5F0] rounded-[20px] border border-[#343834] overflow-hidden flex flex-col font-body">
      {/* Header */}
      <header className="px-4 sm:px-6 py-4 bg-[#171817] border-b border-[#343834] flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to orders list"
            className="inline-flex items-center justify-center w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[#222522] border border-[#343834] text-[#F5F5F0] hover:border-[#B6F20D] cursor-pointer shrink-0"
          >
            <ArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <h2 className="font-headline text-[18px] sm:text-[20px] font-bold text-[#F5F5F0] m-0 truncate">
              Order Tracking &amp; Payment History
            </h2>
            <p className="text-[12px] text-[#92978F] m-0 truncate">
              Live 7-stage campus workflow &amp; Cashfree receipts
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="font-mono-code text-[14px] font-semibold text-[#B6F20D] tabular-nums px-3 py-1.5 rounded-full bg-[#263500] border border-[#B6F20D]/30">
            #{shortId}
          </span>
          <button
            type="button"
            onClick={() => setShowSupport(v => !v)}
            aria-label="Contact support"
            className="inline-flex items-center justify-center w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[#222522] border border-[#343834] text-[#F5F5F0] hover:border-[#B6F20D] cursor-pointer shrink-0"
          >
            <Headphones size={19} />
          </button>
        </div>
      </header>

      <div className="p-4 sm:p-6 grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT 7 COLS: 7-Stage Delivery Timeline + Assignment Details */}
        <div className="xl:col-span-7 flex flex-col gap-5 min-w-0">
          {/* Status Summary Card */}
          <article className="rounded-[16px] bg-[#171817] border border-[#343834] p-4 sm:p-5 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div>
                <span className="text-[12px] text-[#92978F] block">
                  {order.subtitle || (order.page_count ? `Manual · ${order.page_count} pages` : 'Campus Manual Order')}
                </span>
                <h3 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0 mt-0.5">
                  {order.title || 'Handwritten Academic Manual'}
                </h3>
              </div>
              <span
                className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 border ${
                  isDelivered
                    ? 'bg-[#143520] border-[#22C55E]/40 text-[#86EFAC]'
                    : ['cancelled', 'expired', 'disputed'].includes(order.status)
                      ? 'bg-[#3B1214] border-[#DC2626]/40 text-[#FCA5A5]'
                      : 'bg-[#332408] border-[#F59E0B]/40 text-[#FCD34D]'
                }`}
              >
                {statusLabel}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#292D28]">
              <div>
                <span className="text-[11px] uppercase tracking-[0.06em] text-[#92978F] block">
                  Handover Location
                </span>
                <span className="text-[13px] font-medium text-[#F5F5F0]">
                  {order.pickup_location || 'Campus Desk'}
                </span>
              </div>
              <div>
                <span className="text-[11px] uppercase tracking-[0.06em] text-[#92978F] block">
                  Expected Completion
                </span>
                <span className="text-[13px] font-medium text-[#F5F5F0]">
                  {order.deadline_at ? new Date(order.deadline_at).toLocaleDateString('en-IN') : 'Scheduled per quote'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#292D28]">
              <div className="rounded-[12px] bg-[#222522] border border-[#343834] p-3 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#92978F] block">Writer</span>
                  <p className="font-semibold text-[13px] text-[#F5F5F0] m-0">{writerName}</p>
                  <span className="text-[11px] text-[#86EFAC]">{writerStatus}</span>
                </div>
                <Pencil size={17} className="text-[#B6F20D] shrink-0" />
              </div>

              <div className="rounded-[12px] bg-[#222522] border border-[#343834] p-3 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#92978F] block">Runner</span>
                  <p className="font-semibold text-[13px] text-[#F5F5F0] m-0">{runnerName}</p>
                  <span className="text-[11px] text-[#93C5FD]">{runnerStatus}</span>
                </div>
                <Footprints size={17} className="text-[#B6F20D] shrink-0" />
              </div>
            </div>
          </article>

          {/* 7-Stage Delivery Timeline */}
          <section className="rounded-[16px] bg-[#171817] border border-[#343834] p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="font-headline text-[17px] font-bold text-[#F5F5F0] m-0">
                7-Stage Delivery Timeline
              </h3>
              <span className="text-[11px] font-mono-code text-[#92978F]">
                Stage {Math.min(activeIdx + 1, 7)} / 7
              </span>
            </div>

            <ol className="flex flex-col gap-3.5 m-0 p-0 list-none">
              {TIMELINE_STAGES.map((stage, idx) => {
                const completed = idx < activeIdx || (isDelivered && idx === 6);
                const active = idx === activeIdx && !isDelivered;
                const ts =
                  (stage.handoverStage && stageTimestamps[stage.handoverStage])
                  || (idx === 0 && order.created_at ? order.created_at : '');
                const formattedTs = formatShortTimestamp(ts);

                return (
                  <li key={stage.key} className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {completed ? (
                        <div className="w-6 h-6 rounded-full bg-[#B6F20D] text-[#141F00] flex items-center justify-center shrink-0 mt-0.5">
                          <Check size={14} strokeWidth={3} />
                        </div>
                      ) : active ? (
                        <div className="w-6 h-6 rounded-full bg-[#263500] border border-[#B6F20D] text-[#B6F20D] flex items-center justify-center shrink-0 mt-0.5">
                          <Zap size={13} strokeWidth={2.5} />
                        </div>
                      ) : (
                        <div className="w-6 h-6 rounded-full bg-[#222522] border border-[#343834] flex items-center justify-center shrink-0 mt-0.5">
                          <span className="w-2 h-2 rounded-full bg-[#464b46]" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p
                          className={`text-[14px] font-semibold m-0 ${
                            active ? 'text-[#B6F20D]' : completed ? 'text-[#F5F5F0]' : 'text-[#92978F]'
                          }`}
                        >
                          {stage.title}
                        </p>
                        <p className="text-[12px] text-[#92978F] m-0 mt-0.5">{stage.desc}</p>
                      </div>
                    </div>

                    <span
                      className={`font-mono-code text-[11px] tabular-nums shrink-0 mt-0.5 ${
                        active ? 'text-[#B6F20D] font-semibold' : 'text-[#92978F]'
                      }`}
                    >
                      {active ? 'Now' : completed ? formattedTs || 'Done' : 'Pending'}
                    </span>
                  </li>
                );
              })}
            </ol>

            <div className="pt-2 border-t border-[#292D28] flex flex-wrap gap-2">
              <Link
                className="subtle-button"
                to={`/app/handover?order=${encodeURIComponent(order.id)}`}
              >
                Open QR / OTP Handover Controls <ArrowUpRight size={15} />
              </Link>
              {children}
            </div>
          </section>
        </div>

        {/* RIGHT 5 COLS: Payment Actions + Cashfree Transactions */}
        <div className="xl:col-span-5 flex flex-col gap-5 min-w-0">
          {/* Actionable Payment Card */}
          <section className="rounded-[16px] bg-[#171817] border border-[#343834] p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard size={18} className="text-[#B6F20D]" aria-hidden="true" />
                <h3 className="font-headline text-[17px] font-bold text-[#F5F5F0] m-0">
                  Payment Summary
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#222522] border border-[#343834] text-[11px] font-semibold text-[#C8CDC4]">
                <ShieldCheck size={12} className="text-[#B6F20D]" /> Cashfree PG
              </span>
            </div>

            <div className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] flex flex-col gap-2 text-[13px]">
              <div className="flex justify-between text-[#92978F]">
                <span>Order Total</span>
                <span className="font-mono-code text-[#F5F5F0] tabular-nums">
                  {totalPaise > 0 ? formatMoneyInr(totalPaise) : 'Awaiting quote'}
                </span>
              </div>
              <div className="flex justify-between text-[#92978F]">
                <span>Verified Paid</span>
                <span className="font-mono-code text-[#86EFAC] tabular-nums">
                  {formatMoneyInr(paidPaise)}
                </span>
              </div>
              <div className="h-px bg-[#343834] my-0.5" />
              <div className="flex justify-between font-semibold text-[14px]">
                <span className="text-[#F5F5F0]">Remaining Payable</span>
                <span className={`font-mono-code tabular-nums ${duePaise > 0 ? 'text-[#B6F20D]' : 'text-[#86EFAC]'}`}>
                  {totalPaise > 0 ? formatMoneyInr(duePaise) : '—'}
                </span>
              </div>
            </div>

            {order.status === 'quoted' && onConfirmQuote && (
              <button
                type="button"
                onClick={onConfirmQuote}
                className="min-h-[48px] w-full px-4 py-2.5 rounded-[12px] bg-[#B6F20D] hover:bg-[#c8fb34] text-[#141F00] font-semibold text-[14px] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                Confirm Final Quote ({formatMoneyInr(totalPaise)})
              </button>
            )}

            {canPayOnlineOrCod && onPaymentResult && (
              <div className="flex flex-col gap-2.5">
                {order.payment_mode === 'cod' && order.cod_approved ? (
                  capturedCount === 0 ? (
                    <CashfreeCheckout
                      order={order}
                      paymentType="cod_advance"
                      duePaise={duePaise}
                      variant="primary"
                      fullWidth
                      onResult={onPaymentResult}
                    />
                  ) : (
                    <p className="text-[12px] text-[#86EFAC] m-0">
                      Advance verified. Remaining {formatMoneyInr(duePaise)} is payable via approved Pay on Delivery.
                    </p>
                  )
                ) : capturedCount === 0 ? (
                  <>
                    <CashfreeCheckout
                      order={order}
                      paymentType="advance"
                      duePaise={duePaise}
                      variant="primary"
                      fullWidth
                      onResult={onPaymentResult}
                    />
                    <CashfreeCheckout
                      order={order}
                      paymentType="full"
                      duePaise={duePaise}
                      variant="secondary"
                      fullWidth
                      onResult={onPaymentResult}
                    />
                  </>
                ) : (
                  <p className="text-[12px] text-[#86EFAC] m-0">
                    Advance verified. Remaining {formatMoneyInr(duePaise)} is due before final delivery.
                  </p>
                )}
              </div>
            )}

            {canPayBalanceOnDeliveryReady && onPaymentResult && (
              <CashfreeCheckout
                order={order}
                paymentType="balance"
                duePaise={duePaise}
                variant="primary"
                fullWidth
                onResult={onPaymentResult}
              />
            )}

            {totalPaise > 0 && duePaise === 0 && (
              <div className="p-3 rounded-[12px] bg-[#143520] border border-[#22C55E]/40 text-[#86EFAC] text-[12px] font-medium flex items-center gap-2">
                <Check size={15} className="shrink-0" />
                <span>Order paid in full. All verified receipts are listed below.</span>
              </div>
            )}
          </section>

          {/* Cashfree Transactions Card */}
          <section className="rounded-[16px] bg-[#171817] border border-[#343834] p-4 sm:p-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-headline text-[17px] font-bold text-[#F5F5F0] m-0">
                Cashfree Transactions
              </h3>
              <span className="text-[11px] font-mono-code text-[#92978F]">
                {payments.length} record{payments.length === 1 ? '' : 's'}
              </span>
            </div>

            {payments.length > 0 ? (
              <div className="flex flex-col gap-2.5">
                {payments.map(p => {
                  const isCaptured = p.status === 'captured' || p.status === 'partially_refunded';
                  const isFailed = ['failed', 'refunded', 'cancelled'].includes(String(p.status));
                  const txRef = p.cf_payment_id || p.cashfree_order_id || `pay_${String(p.id).slice(0, 8)}`;

                  return (
                    <div
                      key={p.id}
                      className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div className="min-w-0">
                        <span className="font-mono-code text-[12px] text-[#F5F5F0] block truncate">
                          {txRef}
                        </span>
                        <p
                          className={`text-[12px] m-0 mt-0.5 capitalize ${
                            isCaptured
                              ? 'text-[#86EFAC]'
                              : isFailed
                                ? 'text-[#FCA5A5]'
                                : 'text-[#FCD34D]'
                          }`}
                        >
                          {String(p.status || 'pending').replaceAll('_', ' ')} · #{shortId}
                          {p.payment_method ? ` · ${p.payment_method}` : ''}
                        </p>
                        {p.captured_at && (
                          <small className="text-[11px] text-[#92978F] block">
                            {formatShortTimestamp(p.captured_at)}
                          </small>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono-code text-[14px] font-semibold tabular-nums ${
                            isFailed ? 'text-[#92978F]' : 'text-[#F5F5F0]'
                          }`}
                        >
                          {formatMoneyInr(Number(p.amount_paise || 0))}
                        </span>
                        {isCaptured && onOpenReceipt && (
                          <button
                            type="button"
                            onClick={() => onOpenReceipt(p)}
                            aria-label="Open payment receipt"
                            className="w-9 h-9 rounded-[8px] bg-[#171817] border border-[#343834] hover:border-[#B6F20D] text-[#F5F5F0] flex items-center justify-center cursor-pointer"
                          >
                            <ReceiptText size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-[12px] bg-[#222522] border border-[#343834] text-[12px] text-[#92978F]">
                No online Cashfree transactions recorded yet for order #{shortId}.
              </div>
            )}

            {codCollections.length > 0 && (
              <div className="pt-2 border-t border-[#292D28] flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#92978F]">
                  Pay on Delivery Collections
                </span>
                {codCollections.map(c => (
                  <div key={c.id} className="text-[12px] text-[#86EFAC] font-mono-code">
                    {formatMoneyInr(Number(c.amount_paise || 0))} · {c.method} · {formatShortTimestamp(c.collected_at)}
                  </div>
                ))}
              </div>
            )}
          </section>

          {showSupport && (
            <div className="rounded-[14px] bg-[#222522] border border-[#343834] p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[14px] text-[#F5F5F0]">Campus Order Support</span>
                <button
                  type="button"
                  onClick={() => setShowSupport(false)}
                  className="min-h-[36px] px-2.5 text-[12px] font-semibold text-[#B6F20D] cursor-pointer"
                >
                  Close
                </button>
              </div>
              <p className="text-[12px] text-[#C8CDC4] m-0">
                Email <a href="mailto:support@echoscribe.shop" className="text-[#B6F20D] underline">support@echoscribe.shop</a> with Order ID #{shortId} for quote, handover, or refund help.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
