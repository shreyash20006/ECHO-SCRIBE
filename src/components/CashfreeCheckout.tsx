import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock3,
  CreditCard,
  Info,
  Loader2,
  Lock,
  Mail,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Truck,
  User,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { registerBackOverlayHandler } from '../lib/nativeBridge';
import { triggerNativeHaptic } from '../lib/nativeCapabilities';
import { supabase } from '../lib/supabase';
import { formatMoneyInr } from '../lib/workflowState';

interface CashfreeInstance {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget?: '_self' | '_blank' | '_modal';
  }) => Promise<{ error?: { message?: string }; redirect?: boolean; paymentDetails?: { paymentMessage?: string } }>;
}

declare global {
  interface Window {
    Cashfree?: (options: { mode: 'sandbox' | 'production' }) => CashfreeInstance;
  }
}

type CheckoutView = 'review' | 'method' | 'handoff' | 'processing' | 'success' | 'failed' | 'pending';

type ActiveAttempt = {
  paymentId: string;
  cashfreeOrderId: string;
  amountPaise: number;
  cfPaymentId?: string | null;
  methodUsed?: string | null;
  capturedAt?: string | null;
};

const UPI_METHODS = [
  { id: 'Google Pay', badge: 'G', subtitle: 'Fast UPI intent', badgeColor: 'text-[#B6F20D]' },
  { id: 'PhonePe', badge: 'P', subtitle: 'UPI & Wallet', badgeColor: 'text-[#F5F5F0]' },
  { id: 'Paytm', badge: 'PT', subtitle: 'UPI App', badgeColor: 'text-[#93C5FD]' },
  { id: 'Other UPI Apps', badge: 'QR', subtitle: 'BHIM / Amazon Pay', badgeColor: 'text-[#B6F20D]', isQr: true },
] as const;

const OTHER_METHODS = [
  { id: 'Credit Card', subtitle: 'Visa, Mastercard, RuPay', icon: CreditCard, highlight: true },
  { id: 'Debit Card', subtitle: 'All major Indian banks', icon: CreditCard, highlight: false },
  { id: 'Net Banking', subtitle: 'SBI, HDFC, ICICI, Axis & 50+ banks', icon: Building2, highlight: false },
  { id: 'Wallets', subtitle: 'Where supported by Cashfree', icon: Wallet, highlight: false },
] as const;

let cashfreeScriptPromise: Promise<void> | null = null;

async function functionErrorMessage(error: unknown, fallback: string) {
  const context = error && typeof error === 'object' && 'context' in error ? error.context : null;
  if (context instanceof Response) {
    const payload = (await context.clone().json().catch(() => null)) as { error?: unknown } | null;
    if (typeof payload?.error === 'string' && payload.error.trim()) return payload.error;
  }
  return error instanceof Error && error.message && !error.message.includes('non-2xx') ? error.message : fallback;
}

function loadCashfreeSdk() {
  if (window.Cashfree) return Promise.resolve();
  cashfreeScriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      cashfreeScriptPromise = null;
      reject(new Error('Cashfree secure checkout could not be loaded.'));
    };
    document.head.appendChild(script);
  });
  return cashfreeScriptPromise;
}

function computeDisplayPayablePaise(
  order: any,
  paymentType: 'advance' | 'full' | 'balance' | 'cod_advance',
  duePaise?: number,
): number | null {
  const total = Number(order?.total_amount_paise ?? Math.round(Number(order?.final_quote || 0) * 100));
  if (!Number.isFinite(total) || total <= 0) return null;

  if (paymentType === 'advance' || paymentType === 'cod_advance') {
    const pct = Number(order?.advance_percent ?? 30);
    const safePct = Number.isFinite(pct) && pct > 0 ? pct : 30;
    const computed = Math.min(Math.ceil((total * safePct) / 100), total);
    return duePaise !== undefined ? Math.min(computed, duePaise) : computed;
  }

  return duePaise !== undefined ? duePaise : total;
}

function formatDeadline(value?: string | null) {
  if (!value) return 'Scheduled on campus';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Scheduled on campus';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function CashfreeCheckout({
  order,
  paymentType,
  duePaise,
  variant = 'primary',
  fullWidth = false,
  onResult,
}: {
  order: any;
  paymentType: 'advance' | 'full' | 'balance' | 'cod_advance';
  duePaise?: number;
  variant?: 'primary' | 'secondary';
  fullWidth?: boolean;
  onResult: (message: string) => void;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<CheckoutView>('review');
  const [selectedMethod, setSelectedMethod] = useState('Google Pay');
  const [upiId, setUpiId] = useState('');
  const [attempt, setAttempt] = useState<ActiveAttempt | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [walletBalancePaise, setWalletBalancePaise] = useState<number | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState('');
  const [isWalletReceipt, setIsWalletReceipt] = useState(false);

  const fetchWalletBalance = useCallback(async () => {
    if (!supabase || !user?.id) {
      setWalletBalancePaise(0);
      return;
    }
    setWalletLoading(true);
    setWalletError('');
    try {
      const { data, error } = await supabase
        .from('echo_wallets')
        .select('balance_paise')
        .eq('user_id', user.id)
        .maybeSingle();
      if (error) {
        setWalletBalancePaise(0);
      } else {
        setWalletBalancePaise(Math.max(0, Number(data?.balance_paise ?? 0)));
      }
    } catch {
      setWalletBalancePaise(0);
    } finally {
      setWalletLoading(false);
    }
  }, [user?.id]);

  const payablePaise = computeDisplayPayablePaise(order, paymentType, duePaise);
  const effectivePayablePaise = payablePaise ?? 0;
  const canPayWithWallet =
    effectivePayablePaise > 0 && walletBalancePaise !== null && walletBalancePaise >= effectivePayablePaise;
  const walletShortfallPaise =
    effectivePayablePaise > 0 && walletBalancePaise !== null
      ? Math.max(0, effectivePayablePaise - walletBalancePaise)
      : 0;
  const totalPaise = Number(order?.total_amount_paise ?? Math.round(Number(order?.final_quote || 0) * 100));
  const subtotalPaise = Number(order?.service_subtotal_paise || 0);
  const deliveryPaise = Number(order?.runner_fee_paise || 0);
  const advPct = Number(order?.advance_percent ?? 30);
  const amountText = payablePaise !== null && payablePaise > 0 ? ` · ${formatMoneyInr(payablePaise)}` : '';
  const displayAmount = formatMoneyInr(attempt?.amountPaise ?? payablePaise ?? 0);
  const shortOrderId = `#${String(order?.id || '').slice(0, 8).toUpperCase()}`;

  const actionLabel =
    paymentType === 'advance' || paymentType === 'cod_advance'
      ? `Pay ${advPct}% Advance${amountText}`
      : paymentType === 'balance'
        ? `Pay Balance${amountText}`
        : `Pay in Full${amountText}`;

  const paymentTypeTitle =
    paymentType === 'advance' || paymentType === 'cod_advance'
      ? `${advPct}% Advance Payment`
      : paymentType === 'balance'
        ? 'Final Balance Payment'
        : 'Full Order Payment';

  const closeOverlay = useCallback(
    (notifyMessage?: string) => {
      if (busy || view === 'handoff' || view === 'processing') return;
      setOpen(false);
      if (notifyMessage) {
        onResult(notifyMessage);
      }
    },
    [busy, onResult, view],
  );

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const unregister = registerBackOverlayHandler(() => {
      if (view === 'handoff' || view === 'processing') return true;
      if (view === 'method') {
        setView('review');
        return true;
      }
      if (view === 'success') {
        closeOverlay(statusMessage || 'Payment verified successfully.');
        return true;
      }
      closeOverlay();
      return true;
    });
    return () => {
      document.body.style.overflow = prevOverflow;
      unregister();
    };
  }, [closeOverlay, open, statusMessage, view]);

  const openCheckout = () => {
    setView('review');
    setStatusMessage('');
    setWalletError('');
    setIsWalletReceipt(false);
    setAttempt(null);
    setOpen(true);
    void fetchWalletBalance();
  };

  const payWithEchoWallet = async () => {
    if (!supabase || busy || !canPayWithWallet) return;
    setBusy(true);
    setWalletError('');
    setStatusMessage('Debiting Echo Wallet securely…');
    setView('processing');
    setIsWalletReceipt(true);

    try {
      const { data, error } = await supabase.rpc('pay_order_with_wallet', {
        p_order_id: order.id,
        p_payment_type: paymentType,
      });

      if (error) {
        const msg = String(error.message || '');
        const code = String((error as { code?: string }).code || '');
        const friendly =
          code === '42883' || code === 'PGRST202' || /could not find the function/i.test(msg)
            ? 'Echo Wallet order payments are not activated on the server yet. Please use Cashfree below.'
            : msg || 'Could not complete wallet payment.';
        void triggerNativeHaptic('error');
        setIsWalletReceipt(false);
        setWalletError(friendly);
        setStatusMessage(friendly);
        setView('review');
        return;
      }

      const row = Array.isArray(data) ? data[0] : data;
      const paidPaise = Number(row?.amount_paise ?? effectivePayablePaise);
      const remaining = Number(row?.remaining_balance_paise);
      if (Number.isFinite(remaining)) {
        setWalletBalancePaise(Math.max(0, remaining));
      } else {
        void fetchWalletBalance();
      }
      const receiptRef = String(row?.receipt || `WL_${String(order.id).slice(0, 8).toUpperCase()}`).toUpperCase();
      setAttempt({
        paymentId: String(row?.payment_id || ''),
        cashfreeOrderId: receiptRef,
        amountPaise: paidPaise,
        cfPaymentId: receiptRef,
        methodUsed: 'Echo Wallet',
        capturedAt: String(row?.paid_at || new Date().toISOString()),
      });
      const okMsg = `Paid ${formatMoneyInr(paidPaise)} instantly from Echo Wallet.`;
      void triggerNativeHaptic('success');
      setStatusMessage(okMsg);
      setView('success');
      onResult(okMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete wallet payment.';
      void triggerNativeHaptic('error');
      setIsWalletReceipt(false);
      setWalletError(msg);
      setStatusMessage(msg);
      setView('review');
    } finally {
      setBusy(false);
    }
  };

  const verifyWithBackend = async (target: ActiveAttempt) => {
    if (!supabase) return;
    setBusy(true);
    setView('processing');
    setStatusMessage('');

    try {
      const verified = await supabase.functions.invoke('verify-cashfree-payment', {
        body: {
          payment_id: target.paymentId,
          cashfree_order_id: target.cashfreeOrderId,
        },
      });

      if (verified.error) {
        const msg = await functionErrorMessage(
          verified.error,
          'Payment is awaiting Cashfree confirmation. Refresh payment history before retrying.',
        );
        setStatusMessage(msg);
        setView('pending');
        return;
      }

      const data = verified.data as {
        status?: string;
        message?: string;
        cf_payment_id?: string | null;
        cashfree_order_id?: string | null;
        payment_method?: string | null;
        captured_at?: string | null;
      } | null;

      if (data?.status === 'captured') {
        void triggerNativeHaptic('success');
        setAttempt(prev =>
          prev
            ? {
                ...prev,
                cfPaymentId: data.cf_payment_id ?? prev.cfPaymentId ?? null,
                methodUsed: data.payment_method ?? prev.methodUsed ?? selectedMethod,
                capturedAt: data.captured_at ?? new Date().toISOString(),
              }
            : target,
        );
        const msg = data.message || 'Payment verified successfully.';
        setStatusMessage(msg);
        setView('success');
        onResult(msg);
        return;
      }

      if (data?.status === 'failed') {
        void triggerNativeHaptic('error');
        const msg = data.message || 'Cashfree reports that this payment failed or was cancelled.';
        setStatusMessage(msg);
        setView('failed');
        onResult(msg);
        return;
      }

      const pendingMsg = data?.message || 'Waiting for backend confirmation from Cashfree.';
      setStatusMessage(pendingMsg);
      setView('pending');
      onResult(pendingMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach verification service. Check payment history before retrying.';
      setStatusMessage(msg);
      setView('pending');
    } finally {
      setBusy(false);
    }
  };

  const startCashfreePayment = async () => {
    if (!supabase || busy) return;
    const client = supabase;
    setBusy(true);
    setView('handoff');
    setStatusMessage('Preparing secure Cashfree checkout…');

    try {
      const { data: sessionData } = await client.auth.getSession();
      if (!sessionData.session) throw new Error('Session expired. Please log in again.');

      const { data, error } = await client.functions.invoke('create-cashfree-order', {
        body: {
          order_id: order.id,
          payment_type: paymentType,
          idempotency_key: crypto.randomUUID().replaceAll('-', ''),
        },
      });
      if (error) throw new Error(await functionErrorMessage(error, 'Could not prepare Cashfree checkout.'));
      if (!data?.payment_session_id || !data?.cashfree_order_id || !data?.payment_id) {
        throw new Error(data?.error || 'Could not prepare Cashfree checkout.');
      }

      const activeAttempt: ActiveAttempt = {
        paymentId: String(data.payment_id),
        cashfreeOrderId: String(data.cashfree_order_id),
        amountPaise: Number(data.amount_paise ?? payablePaise ?? 0),
        methodUsed: selectedMethod,
      };
      setAttempt(activeAttempt);

      await loadCashfreeSdk();
      if (!window.Cashfree) throw new Error('Cashfree secure checkout could not be loaded.');

      const cashfree = window.Cashfree({
        mode: data.environment === 'production' ? 'production' : 'sandbox',
      });

      const checkoutResult = await cashfree.checkout({
        paymentSessionId: data.payment_session_id,
        redirectTarget: '_modal',
      });

      if (checkoutResult?.error) {
        setView('processing');
        const verifiedAfterClose = await client.functions
          .invoke('verify-cashfree-payment', {
            body: {
              payment_id: activeAttempt.paymentId,
              cashfree_order_id: activeAttempt.cashfreeOrderId,
            },
          })
          .catch(() => null);

        if (verifiedAfterClose?.data?.status === 'captured') {
          void triggerNativeHaptic('success');
          const msg = verifiedAfterClose.data.message || 'Payment verified successfully.';
          setAttempt(prev =>
            prev
              ? {
                  ...prev,
                  cfPaymentId: verifiedAfterClose.data.cf_payment_id ?? null,
                  methodUsed: verifiedAfterClose.data.payment_method ?? selectedMethod,
                  capturedAt: verifiedAfterClose.data.captured_at ?? new Date().toISOString(),
                }
              : activeAttempt,
          );
          setStatusMessage(msg);
          setView('success');
          onResult(msg);
          return;
        }

        void triggerNativeHaptic('error');
        const closeMsg =
          checkoutResult.error.message ||
          'Checkout closed before completion. Check payment status before retrying if an amount was debited.';
        setStatusMessage(closeMsg);
        setView('failed');
        onResult(closeMsg);
        return;
      }

      setBusy(false);
      await verifyWithBackend(activeAttempt);
    } catch (err) {
      void triggerNativeHaptic('error');
      const errMsg = err instanceof Error ? err.message : 'Unable to start Cashfree payment. Please try again.';
      setStatusMessage(errMsg);
      setView('failed');
      onResult(errMsg);
    } finally {
      setBusy(false);
    }
  };

  const buttonClass =
    variant === 'primary'
      ? `min-h-[48px] px-4 py-2.5 rounded-[12px] bg-[#B6F20D] hover:bg-[#c8fb34] text-[#141F00] font-semibold text-[13px] sm:text-[14px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed font-mono-code tabular-nums shadow-[0_6px_18px_rgba(182,242,13,0.18)] ${
          fullWidth ? 'w-full' : ''
        }`
      : `min-h-[48px] px-4 py-2.5 rounded-[12px] bg-[#222522] hover:bg-[#292D28] border border-[#B6F20D]/55 text-[#F5F5F0] hover:text-[#D7FF81] font-semibold text-[13px] sm:text-[14px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed font-mono-code tabular-nums ${
          fullWidth ? 'w-full' : ''
        }`;

  const studentName = String(user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'ECHO Student');
  const studentEmail = String(user?.email || 'Verified student email');
  const studentPhone = String(user?.user_metadata?.phone || user?.phone || 'Saved on account');
  const alreadyPaidPaise =
    totalPaise > 0 && duePaise !== undefined ? Math.max(0, totalPaise - duePaise) : 0;

  const progressSteps: Array<{ key: CheckoutView; label: string; active: boolean }> = [
    { key: 'review', label: '1. Order Review', active: view === 'review' },
    { key: 'method', label: '2. Payment Method', active: view === 'method' },
    { key: 'handoff', label: '3. Cashfree Checkout', active: view === 'handoff' || view === 'processing' },
    {
      key: 'success',
      label:
        view === 'failed'
          ? '4. Failed'
          : view === 'pending'
            ? '4. Pending'
            : '4. Verified Receipt',
      active: view === 'success' || view === 'failed' || view === 'pending',
    },
  ];

  const overlay =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[120] bg-[#0A0A0A] text-[#F5F5F0] flex flex-col overflow-y-auto antialiased pb-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] lg:pb-12"
            role="dialog"
            aria-modal="true"
            aria-label="ECHO SCRIBE Cashfree Checkout"
          >
            {/* Top Bar */}
            <header className="sticky top-0 z-40 bg-[#0A0A0A]/95 backdrop-blur-md border-b border-[#343834] pt-[env(safe-area-inset-top,0px)]">
              <div className="max-w-[1100px] mx-auto px-4 md:px-6 h-16 flex items-center justify-between gap-3 min-w-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    disabled={busy || view === 'handoff' || view === 'processing'}
                    onClick={() => (view === 'method' ? setView('review') : closeOverlay())}
                    className="inline-flex items-center justify-center w-11 h-11 rounded-[12px] border border-[#343834] bg-[#171817] hover:bg-[#222522] text-[#F5F5F0] shrink-0 cursor-pointer disabled:opacity-40"
                    aria-label={view === 'method' ? 'Back to order review' : 'Close checkout'}
                  >
                    <ArrowLeft size={19} />
                  </button>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src="/brand/echo-scribe-logo.jpeg"
                      alt="ECHO SCRIBE"
                      className="w-8 h-8 rounded-[8px] border border-[#343834] object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-display font-bold text-[16px] leading-[22px] text-[#F5F5F0] truncate m-0">
                        ECHO SCRIBE
                      </p>
                      <p className="font-mono-code text-[11px] leading-[14px] text-[#B6F20D] truncate m-0">
                        echoscribe.shop/checkout
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#143520] text-[#86EFAC] font-mono-code text-[11px] shrink-0 whitespace-nowrap">
                    <Lock size={13} />
                    <span>Cashfree PG v3</span>
                  </span>
                </div>
              </div>

              {/* Step Strip */}
              <div className="border-t border-[#343834] bg-[#171817]/90">
                <div className="max-w-[1100px] mx-auto px-4 md:px-6 py-2 flex items-center gap-2 overflow-x-auto">
                  <span className="font-mono-code text-[11px] text-[#92978F] shrink-0 whitespace-nowrap mr-1">
                    CHECKOUT:
                  </span>
                  {progressSteps.map(step => (
                    <span
                      key={step.key}
                      className={`px-3 py-1.5 rounded-full text-[12px] font-semibold whitespace-nowrap shrink-0 ${
                        step.active
                          ? 'bg-[#B6F20D] text-[#141F00]'
                          : 'bg-[#222522] border border-[#343834] text-[#92978F]'
                      }`}
                    >
                      {step.label}
                    </span>
                  ))}
                </div>
              </div>
            </header>

            <main className="flex-1 max-w-[1100px] w-full mx-auto px-4 md:px-6 py-6 lg:py-10">
              {/* SCREEN 1: ORDER REVIEW */}
              {view === 'review' && (
                <section>
                  <div className="mb-6">
                    <p className="font-mono-code text-[12px] text-[#B6F20D] uppercase m-0">
                      STEP 01 / 02 · ORDER REVIEW
                    </p>
                    <h1 className="font-headline text-[26px] sm:text-[28px] font-bold text-[#F5F5F0] mt-1 mb-0">
                      Review your manual order
                    </h1>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-7 space-y-5 min-w-0">
                      <div className="rounded-[20px] bg-[#171817] border border-[#343834] p-5 sm:p-6 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#343834]">
                          <div>
                            <p className="font-mono-code text-[11px] text-[#92978F] m-0">ORDER ID</p>
                            <p className="font-mono-code text-[15px] text-[#B6F20D] font-semibold m-0">
                              {shortOrderId}
                            </p>
                          </div>
                          <span className="px-3 py-1 rounded-full bg-[#263500] text-[#D7FF81] font-mono-code text-[11px] shrink-0 whitespace-nowrap">
                            {paymentTypeTitle.toUpperCase()}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <h2 className="font-headline text-[20px] sm:text-[22px] font-bold text-[#F5F5F0] m-0">
                            Handwritten Academic Manual Request
                          </h2>
                          <p className="text-[14px] text-[#92978F] m-0">
                            Status: {String(order?.status || 'quote_confirmed').replaceAll('_', ' ')}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-1">
                          <div className="rounded-[12px] bg-[#222522] border border-[#343834] p-3.5">
                            <p className="font-mono-code text-[11px] text-[#92978F] m-0">MANUAL PAGES</p>
                            <p className="font-display font-bold text-[18px] text-[#F5F5F0] mt-0.5 mb-0">
                              {Number(order?.page_count || 0)} Pages
                            </p>
                            <p className="text-[12px] text-[#92978F] m-0">Confirmed quote scope</p>
                          </div>
                          <div className="rounded-[12px] bg-[#222522] border border-[#343834] p-3.5">
                            <p className="font-mono-code text-[11px] text-[#92978F] m-0">PAYABLE NOW</p>
                            <p className="font-display font-bold text-[18px] text-[#B6F20D] mt-0.5 mb-0 font-mono-code tabular-nums">
                              {displayAmount}
                            </p>
                            <p className="text-[12px] text-[#92978F] m-0">{paymentTypeTitle}</p>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-[20px] bg-[#171817] border border-[#343834] p-5 sm:p-6 space-y-4">
                        <h3 className="font-display text-[18px] font-semibold text-[#F5F5F0] flex items-center gap-2 m-0">
                          <Truck size={19} className="text-[#B6F20D]" />
                          <span>Campus Pickup &amp; Delivery</span>
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[14px]">
                          <div className="space-y-1">
                            <p className="font-mono-code text-[11px] text-[#92978F] m-0">PICKUP / HANDOVER POINT</p>
                            <p className="text-[#F5F5F0] font-medium m-0">
                              {order?.pickup_location || 'Campus handover point'}
                            </p>
                            <p className="text-[12px] text-[#92978F] m-0">OTP-verified campus runner</p>
                          </div>
                          <div className="space-y-1">
                            <p className="font-mono-code text-[11px] text-[#92978F] m-0">TARGET DEADLINE</p>
                            <p className="text-[#F5F5F0] font-medium m-0">{formatDeadline(order?.deadline_at)}</p>
                            <p className="text-[12px] text-[#86EFAC] m-0">Tracked across 7 handover stages</p>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-[20px] bg-[#171817] border border-[#343834] p-5 sm:p-6 space-y-3">
                        <h3 className="font-display text-[18px] font-semibold text-[#F5F5F0] flex items-center gap-2 m-0">
                          <User size={19} className="text-[#B6F20D]" />
                          <span>Student Contact Details</span>
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[14px]">
                          <div>
                            <p className="font-mono-code text-[11px] text-[#92978F] m-0">NAME</p>
                            <p className="text-[#F5F5F0] truncate m-0">{studentName}</p>
                          </div>
                          <div>
                            <p className="font-mono-code text-[11px] text-[#92978F] m-0">PHONE</p>
                            <p className="text-[#F5F5F0] font-mono-code text-[12px] truncate m-0">{studentPhone}</p>
                          </div>
                          <div>
                            <p className="font-mono-code text-[11px] text-[#92978F] m-0">EMAIL</p>
                            <p className="text-[#F5F5F0] truncate m-0">{studentEmail}</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    <aside className="lg:col-span-5 lg:sticky lg:top-32 rounded-[20px] bg-[#222522] border border-[#343834] p-5 sm:p-6 space-y-5">
                      <h3 className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0">Price Summary</h3>

                      <div className="space-y-3 text-[14px] border-b border-[#343834] pb-4">
                        {subtotalPaise > 0 && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#92978F]">Writing service subtotal</span>
                            <span className="font-mono-code text-[#F5F5F0] tabular-nums">
                              {formatMoneyInr(subtotalPaise)}
                            </span>
                          </div>
                        )}
                        {deliveryPaise > 0 && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#92978F]">Campus runner delivery fee</span>
                            <span className="font-mono-code text-[#F5F5F0] tabular-nums">
                              {formatMoneyInr(deliveryPaise)}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#92978F]">Confirmed order total</span>
                          <span className="font-mono-code text-[#F5F5F0] tabular-nums">
                            {formatMoneyInr(totalPaise)}
                          </span>
                        </div>
                        {alreadyPaidPaise > 0 && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#92978F]">Already verified paid</span>
                            <span className="font-mono-code text-[#86EFAC] tabular-nums">
                              -{formatMoneyInr(alreadyPaidPaise)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[16px] text-[#F5F5F0]">Payable Now</span>
                        <span className="font-display font-bold text-[26px] text-[#B6F20D] font-mono-code tabular-nums">
                          {displayAmount}
                        </span>
                      </div>

                      {/* Echo Wallet Instant Option */}
                      <div
                        className={`rounded-[14px] p-3.5 border space-y-2.5 ${
                          canPayWithWallet
                            ? 'bg-[#263500]/55 border-[#B6F20D]/60'
                            : 'bg-[#171817] border-[#343834]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Wallet size={16} className={canPayWithWallet ? 'text-[#B6F20D] shrink-0' : 'text-[#92978F] shrink-0'} />
                            <span className="text-[13px] font-semibold text-[#F5F5F0] truncate">
                              Echo Wallet
                            </span>
                          </div>
                          <span className="font-mono-code text-[12px] font-semibold text-[#D7FF81] shrink-0 tabular-nums">
                            {walletLoading
                              ? 'Checking…'
                              : formatMoneyInr(walletBalancePaise ?? 0)}
                          </span>
                        </div>

                        {canPayWithWallet ? (
                          <>
                            <p className="text-[11.5px] text-[#D7FF81]/90 m-0">
                              Instant zero-fee payment. Balance left after pay:{' '}
                              <span className="font-mono-code font-semibold">
                                {formatMoneyInr((walletBalancePaise ?? 0) - effectivePayablePaise)}
                              </span>
                            </p>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void payWithEchoWallet()}
                              className="w-full min-h-[44px] px-3 py-2 rounded-[10px] bg-[#B6F20D] hover:bg-[#c8fb34] text-[#141F00] font-semibold text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                            >
                              <Wallet size={15} />
                              <span>Pay {displayAmount} with Echo Wallet</span>
                            </button>
                          </>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#92978F]">
                            <span>
                              {walletBalancePaise && walletBalancePaise > 0
                                ? `${formatMoneyInr(walletShortfallPaise)} short for this payment.`
                                : 'Add wallet money for instant 1-tap checkout.'}
                            </span>
                            <Link
                              to="/app/wallet"
                              onClick={() => closeOverlay()}
                              className="text-[#B6F20D] hover:underline font-semibold whitespace-nowrap no-underline"
                            >
                              Top Up Wallet →
                            </Link>
                          </div>
                        )}

                        {walletError && (
                          <p className="text-[11.5px] text-[#FCA5A5] m-0">{walletError}</p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setView('method')}
                        className={`hidden lg:flex w-full items-center justify-center gap-2 min-h-[48px] rounded-[12px] font-semibold text-[14px] cursor-pointer ${
                          canPayWithWallet
                            ? 'bg-[#171817] hover:bg-[#292D28] border border-[#343834] text-[#F5F5F0]'
                            : 'bg-[#B6F20D] hover:bg-[#c8fb34] text-[#141F00]'
                        }`}
                      >
                        <span>{canPayWithWallet ? 'Or Pay with Cashfree' : 'Proceed to Payment'}</span>
                        <ArrowRight size={18} />
                      </button>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] text-[#92978F]">
                        <span className="inline-flex items-center gap-1.5">
                          <ShieldCheck size={15} className="text-[#22C55E] shrink-0" />
                          <span>Secured payments powered by</span>
                        </span>
                        <span className="inline-flex items-center px-2.5 py-1 rounded-[8px] bg-[#F5F5F0] border border-[#343834]/20 shrink-0">
                          <img src="/brand/cashfree-logo.png" alt="Cashfree Payments" className="h-[16px] w-auto object-contain block" />
                        </span>
                      </div>
                    </aside>
                  </div>

                  {/* Mobile Sticky Bottom CTA */}
                  <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#171817]/95 backdrop-blur-md border-t border-[#343834] px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] flex items-center justify-between gap-4">
                    <div>
                      <p className="font-mono-code text-[11px] text-[#92978F] m-0">PAYABLE</p>
                      <p className="font-display font-bold text-[20px] text-[#B6F20D] font-mono-code tabular-nums m-0">
                        {displayAmount}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setView('method')}
                      className="flex-1 max-w-xs inline-flex items-center justify-center gap-2 min-h-[48px] rounded-[12px] bg-[#B6F20D] text-[#141F00] font-semibold text-[14px] cursor-pointer"
                    >
                      <span>Proceed to Payment</span>
                      <ArrowRight size={18} />
                    </button>
                  </div>
                </section>
              )}

              {/* SCREEN 2: PAYMENT METHOD SELECTION */}
              {view === 'method' && (
                <section>
                  <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="font-mono-code text-[12px] text-[#B6F20D] uppercase m-0">
                        STEP 02 / 02 · CASHFREE CHECKOUT
                      </p>
                      <h1 className="font-headline text-[26px] sm:text-[28px] font-bold text-[#F5F5F0] mt-1 mb-0">
                        Choose Payment Method
                      </h1>
                    </div>
                    <div className="rounded-[16px] bg-[#222522] border border-[#343834] px-4 py-2.5 flex items-center gap-3">
                      <span className="text-[12px] text-[#92978F]">Payable</span>
                      <span className="font-display font-bold text-[20px] text-[#B6F20D] font-mono-code tabular-nums">
                        {displayAmount}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-7 space-y-4 min-w-0">
                      {/* Echo Wallet Selectable Method */}
                      <div className="rounded-[20px] bg-[#171817] border border-[#343834] p-5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-mono-code text-[11px] text-[#B6F20D] uppercase m-0">
                            ECHO WALLET (INSTANT · ₹0 FEE)
                          </p>
                          <span className="font-mono-code text-[12px] text-[#D7FF81] tabular-nums">
                            Balance: {walletLoading ? '…' : formatMoneyInr(walletBalancePaise ?? 0)}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={!canPayWithWallet}
                          onClick={() => setSelectedMethod('Echo Wallet')}
                          className={`w-full flex items-center justify-between gap-3 p-4 min-h-[56px] rounded-[14px] text-left transition-colors ${
                            !canPayWithWallet
                              ? 'bg-[#222522]/60 border border-[#343834] opacity-70 cursor-not-allowed'
                              : selectedMethod === 'Echo Wallet'
                                ? 'bg-[#292D28] border-2 border-[#B6F20D] cursor-pointer'
                                : 'bg-[#222522] border border-[#343834] hover:border-[#B6F20D]/60 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-10 h-10 rounded-[10px] bg-[#263500] border border-[#B6F20D]/40 flex items-center justify-center shrink-0">
                              <Wallet size={19} className="text-[#B6F20D]" />
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-[15px] text-[#F5F5F0] m-0">
                                Pay from Echo Wallet
                              </p>
                              <p className="text-[12px] text-[#92978F] m-0">
                                {canPayWithWallet
                                  ? `Instant capture · ${formatMoneyInr((walletBalancePaise ?? 0) - effectivePayablePaise)} left after payment`
                                  : `Need ${formatMoneyInr(walletShortfallPaise)} more in your wallet`}
                              </p>
                            </div>
                          </div>
                          {canPayWithWallet ? (
                            <span
                              className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                                selectedMethod === 'Echo Wallet' ? 'border-[#B6F20D]' : 'border-[#92978F]'
                              }`}
                            >
                              {selectedMethod === 'Echo Wallet' && (
                                <span className="w-2 h-2 rounded-full bg-[#B6F20D]" />
                              )}
                            </span>
                          ) : (
                            <Link
                              to="/app/wallet"
                              onClick={() => closeOverlay()}
                              className="text-[12px] font-semibold text-[#B6F20D] hover:underline whitespace-nowrap shrink-0 no-underline"
                            >
                              Top Up
                            </Link>
                          )}
                        </button>
                      </div>

                      <div className="rounded-[20px] bg-[#171817] border border-[#343834] p-5 space-y-3">
                        <p className="font-mono-code text-[11px] text-[#B6F20D] uppercase m-0">
                          INSTANT UPI APPS
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {UPI_METHODS.map(method => {
                            const selected = selectedMethod === method.id;
                            return (
                              <button
                                key={method.id}
                                type="button"
                                onClick={() => setSelectedMethod(method.id)}
                                className={`flex items-center justify-between gap-3 p-4 min-h-[56px] rounded-[14px] text-left cursor-pointer transition-colors ${
                                  selected
                                    ? 'bg-[#292D28] border-2 border-[#B6F20D]'
                                    : 'bg-[#222522] border border-[#343834] hover:border-[#92978F]'
                                }`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <span
                                    className={`w-10 h-10 rounded-[10px] bg-[#171817] border border-[#343834] flex items-center justify-center font-display font-bold shrink-0 ${method.badgeColor}`}
                                  >
                                    {'isQr' in method && method.isQr ? <QrCode size={19} /> : method.badge}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="font-semibold text-[15px] text-[#F5F5F0] truncate m-0">
                                      {method.id}
                                    </p>
                                    <p className="text-[12px] text-[#92978F] truncate m-0">{method.subtitle}</p>
                                  </div>
                                </div>
                                <span
                                  className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                                    selected ? 'border-[#B6F20D]' : 'border-[#92978F]'
                                  }`}
                                >
                                  {selected && <span className="w-2 h-2 rounded-full bg-[#B6F20D]" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="pt-2">
                          <label
                            htmlFor="cf-upi-id-input"
                            className="block font-mono-code text-[11px] text-[#92978F] mb-1.5"
                          >
                            UPI ID REFERENCE (ENTER IN CASHFREE WINDOW IF PROMPTED)
                          </label>
                          <input
                            id="cf-upi-id-input"
                            type="text"
                            placeholder="yourname@okaxis"
                            value={upiId}
                            onChange={e => setUpiId(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 rounded-[12px] bg-[#222522] border border-[#343834] text-[14px] text-[#F5F5F0] placeholder:text-[#92978F] focus:outline-none focus:border-[#B6F20D]"
                          />
                        </div>
                      </div>

                      <div className="rounded-[20px] bg-[#171817] border border-[#343834] p-5 space-y-3">
                        <p className="font-mono-code text-[11px] text-[#92978F] uppercase m-0">
                          CARDS, NET BANKING &amp; WALLETS
                        </p>
                        <div className="space-y-2.5">
                          {OTHER_METHODS.map(method => {
                            const selected = selectedMethod === method.id;
                            const Icon = method.icon;
                            return (
                              <button
                                key={method.id}
                                type="button"
                                onClick={() => setSelectedMethod(method.id)}
                                className={`w-full flex items-center justify-between gap-3 p-4 min-h-[56px] rounded-[14px] text-left cursor-pointer transition-colors ${
                                  selected
                                    ? 'bg-[#292D28] border-2 border-[#B6F20D]'
                                    : 'bg-[#222522] border border-[#343834] hover:border-[#92978F]'
                                }`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <Icon
                                    size={20}
                                    className={method.highlight || selected ? 'text-[#B6F20D]' : 'text-[#F5F5F0]'}
                                  />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-[15px] text-[#F5F5F0] m-0">{method.id}</p>
                                    <p className="text-[12px] text-[#92978F] m-0">{method.subtitle}</p>
                                  </div>
                                </div>
                                <span
                                  className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                                    selected ? 'border-[#B6F20D]' : 'border-[#92978F]'
                                  }`}
                                >
                                  {selected && <span className="w-2 h-2 rounded-full bg-[#B6F20D]" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <aside className="lg:col-span-5 lg:sticky lg:top-32 rounded-[20px] bg-[#222522] border border-[#343834] p-5 sm:p-6 space-y-5">
                      <div className="space-y-1 border-b border-[#343834] pb-4">
                        <p className="font-mono-code text-[11px] text-[#92978F] m-0">PREFERRED METHOD</p>
                        <p className="font-display font-bold text-[18px] text-[#B6F20D] m-0">{selectedMethod}</p>
                        <p className="text-[12px] text-[#92978F] m-0">
                          Order {shortOrderId} · {paymentTypeTitle}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[16px] text-[#F5F5F0]">Amount to Pay</span>
                        <span className="font-display font-bold text-[26px] text-[#B6F20D] font-mono-code tabular-nums">
                          {displayAmount}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void (selectedMethod === 'Echo Wallet' ? payWithEchoWallet() : startCashfreePayment())
                        }
                        className="hidden lg:flex w-full items-center justify-center gap-2 min-h-[48px] rounded-[12px] bg-[#B6F20D] hover:bg-[#c8fb34] text-[#141F00] font-semibold text-[14px] cursor-pointer disabled:opacity-60"
                      >
                        <span>
                          {selectedMethod === 'Echo Wallet'
                            ? `Pay ${displayAmount} from Wallet`
                            : `Pay ${displayAmount}`}
                        </span>
                        {selectedMethod === 'Echo Wallet' ? <Wallet size={17} /> : <Lock size={17} />}
                      </button>

                      <div className="flex flex-col items-center gap-2 pt-1 text-center">
                        <p className="text-[12px] text-[#92978F] m-0">
                          {selectedMethod === 'Echo Wallet'
                            ? 'Debits your Echo Wallet atomically with instant verification and zero gateway fee.'
                            : `Opens the encrypted Cashfree Checkout sheet to complete your ${selectedMethod} payment.`}
                        </p>
                        <div className="inline-flex items-center gap-2 text-[11px] text-[#92978F]">
                          <span>Powered by</span>
                          <span className="inline-flex items-center px-2.5 py-1 rounded-[8px] bg-[#F5F5F0] shrink-0">
                            <img src="/brand/cashfree-logo.png" alt="Cashfree Payments" className="h-[15px] w-auto object-contain block" />
                          </span>
                        </div>
                      </div>
                    </aside>
                  </div>

                  {/* Mobile Sticky CTA */}
                  <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#171817]/95 backdrop-blur-md border-t border-[#343834] px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setView('review')}
                      className="px-4 min-h-[44px] rounded-[12px] border border-[#343834] text-[13px] font-semibold text-[#F5F5F0] cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void (selectedMethod === 'Echo Wallet' ? payWithEchoWallet() : startCashfreePayment())
                      }
                      className="flex-1 inline-flex items-center justify-center gap-2 min-h-[48px] rounded-[12px] bg-[#B6F20D] text-[#141F00] font-semibold text-[14px] cursor-pointer disabled:opacity-60"
                    >
                      <span>
                        {selectedMethod === 'Echo Wallet'
                          ? `Pay ${displayAmount} (Wallet)`
                          : `Pay ${displayAmount}`}
                      </span>
                      {selectedMethod === 'Echo Wallet' ? <Wallet size={16} /> : <Lock size={16} />}
                    </button>
                  </div>
                </section>
              )}

              {/* SCREEN 3: CASHFREE CHECKOUT HANDOFF */}
              {view === 'handoff' && (
                <section className="max-w-lg mx-auto py-8">
                  <div className="rounded-[20px] bg-[#171817] border border-[#343834] p-7 sm:p-9 text-center space-y-6">
                    <div className="w-16 h-16 mx-auto rounded-full border-4 border-[#343834] border-t-[#B6F20D] animate-spin" />

                    <div className="space-y-2">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#222522] border border-[#343834] font-mono-code text-[11px] text-[#B6F20D]">
                        CASHFREE PAYMENTS INDIA
                      </span>
                      <h2 className="font-headline text-[22px] font-bold text-[#F5F5F0] m-0">
                        Connecting to secure payment…
                      </h2>
                      <p className="text-[14px] text-[#92978F] m-0">
                        {statusMessage ||
                          'Launching Cashfree Hosted Checkout session. In Android WebView, external UPI apps open safely when needed.'}
                      </p>
                    </div>

                    <div className="rounded-[12px] bg-[#222522] border border-[#343834] p-4 space-y-2 text-[14px]">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Order ID</span>
                        <span className="font-mono-code text-[#F5F5F0]">{shortOrderId}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Amount</span>
                        <span className="font-display font-bold text-[#B6F20D] font-mono-code tabular-nums">
                          {displayAmount}
                        </span>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {/* SCREEN 4: PAYMENT PROCESSING */}
              {view === 'processing' && (
                <section className="max-w-lg mx-auto py-8">
                  <div className="rounded-[20px] bg-[#171817] border border-[#343834] p-7 sm:p-9 text-center space-y-6">
                    <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
                      <span className="absolute inset-0 rounded-full border-4 border-[#343834] border-t-[#B6F20D] animate-spin" />
                      <Loader2 size={28} className="text-[#B6F20D]" />
                    </div>

                    <div className="space-y-2">
                      <h2 className="font-headline text-[22px] font-bold text-[#F5F5F0] m-0">
                        Processing your payment…
                      </h2>
                      <p className="text-[14px] text-[#F59E0B] font-medium m-0">
                        {isWalletReceipt
                          ? 'Please wait a moment while Echo Wallet confirms your advance.'
                          : 'Please do not refresh or close this page while Cashfree confirms.'}
                      </p>
                    </div>

                    <div className="rounded-[12px] bg-[#222522] border border-[#343834] p-4 space-y-2 text-[14px]">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Amount</span>
                        <span className="font-display font-bold text-[#F5F5F0] font-mono-code tabular-nums">
                          {displayAmount}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Order ID</span>
                        <span className="font-mono-code text-[#F5F5F0]">{shortOrderId}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Payment Reference</span>
                        <span className="font-mono-code text-[#B6F20D] truncate max-w-[190px]">
                          {attempt?.cashfreeOrderId || 'Verifying…'}
                        </span>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {/* SCREEN 5: PAYMENT SUCCESS */}
              {view === 'success' && (
                <section className="max-w-lg mx-auto py-6">
                  <div className="rounded-[20px] bg-[#171817] border border-[#22C55E]/40 p-7 sm:p-9 text-center space-y-6">
                    <div className="w-16 h-16 mx-auto rounded-full bg-[#143520] text-[#86EFAC] flex items-center justify-center">
                      <CheckCircle2 size={34} />
                    </div>

                    <div className="space-y-1">
                      <h2 className="font-headline text-[26px] font-bold text-[#F5F5F0] m-0">
                        Payment Successful!
                      </h2>
                      <p className="text-[14px] text-[#92978F] m-0">
                        {statusMessage ||
                          (isWalletReceipt
                            ? 'Verified via Echo Wallet & recorded in your order ledger.'
                            : 'Verified by Cashfree & recorded in your order ledger.')}
                      </p>
                    </div>

                    <div className="rounded-[12px] bg-[#222522] border border-[#343834] p-4 space-y-2.5 text-[14px]">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Amount Paid</span>
                        <span className="font-display font-bold text-[18px] text-[#B6F20D] font-mono-code tabular-nums">
                          {displayAmount}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Order ID</span>
                        <span className="font-mono-code text-[#F5F5F0]">{shortOrderId}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Transaction ID</span>
                        <span className="font-mono-code text-[#F5F5F0] truncate max-w-[200px]">
                          {attempt?.cfPaymentId || attempt?.cashfreeOrderId || 'Verified'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Payment Method</span>
                        <span className="text-[#F5F5F0] capitalize">
                          {attempt?.methodUsed || selectedMethod}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Date &amp; Time</span>
                        <span className="font-mono-code text-[12px] text-[#F5F5F0]">
                          {formatDeadline(attempt?.capturedAt || new Date().toISOString())}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => closeOverlay(statusMessage || 'Payment verified successfully.')}
                      className="flex w-full items-center justify-center gap-2 min-h-[48px] rounded-[12px] bg-[#B6F20D] hover:bg-[#c8fb34] text-[#141F00] font-semibold text-[14px] cursor-pointer"
                    >
                      <span>Back to Order Tracking</span>
                      <ArrowRight size={18} />
                    </button>
                  </div>
                </section>
              )}

              {/* SCREEN 6: PAYMENT FAILED */}
              {view === 'failed' && (
                <section className="max-w-lg mx-auto py-6">
                  <div className="rounded-[20px] bg-[#171817] border border-[#DC2626]/50 p-7 sm:p-9 text-center space-y-6">
                    <div className="w-16 h-16 mx-auto rounded-full bg-[#3B1214] text-[#FCA5A5] flex items-center justify-center">
                      <XCircle size={34} />
                    </div>

                    <div className="space-y-1.5">
                      <h2 className="font-headline text-[26px] font-bold text-[#F5F5F0] m-0">
                        Payment Not Completed
                      </h2>
                      <p className="text-[14px] text-[#FCA5A5] m-0">
                        {statusMessage || 'Payment failed, expired, or checkout was closed before confirmation.'}
                      </p>
                    </div>

                    <div className="rounded-[12px] bg-[#222522] border border-[#343834] p-4 space-y-2 text-[14px]">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Order ID</span>
                        <span className="font-mono-code text-[#F5F5F0]">{shortOrderId}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Payment Reference</span>
                        <span className="font-mono-code text-[#F5F5F0] truncate max-w-[190px]">
                          {attempt?.cashfreeOrderId || 'Not assigned'}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-[12px] bg-[#332408]/60 border border-[#F59E0B]/40 p-3.5 text-[12px] text-[#FCD34D] text-left flex gap-2.5">
                      <Info size={18} className="shrink-0 mt-0.5" />
                      <span>
                        If money was deducted from your bank account, check payment status before trying again.
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      <button
                        type="button"
                        onClick={() => void startCashfreePayment()}
                        className="flex w-full items-center justify-center min-h-[48px] rounded-[12px] bg-[#B6F20D] hover:bg-[#c8fb34] text-[#141F00] font-semibold text-[14px] cursor-pointer"
                      >
                        Try Again
                      </button>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {attempt ? (
                          <button
                            type="button"
                            onClick={() => void verifyWithBackend(attempt)}
                            className="flex items-center justify-center gap-1.5 min-h-[44px] rounded-[12px] border border-[#343834] bg-[#222522] text-[13px] font-semibold text-[#F5F5F0] cursor-pointer"
                          >
                            <RefreshCw size={14} />
                            <span>Check Status</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setView('method')}
                            className="flex items-center justify-center min-h-[44px] rounded-[12px] border border-[#343834] bg-[#222522] text-[13px] font-semibold text-[#F5F5F0] cursor-pointer"
                          >
                            Choose Method
                          </button>
                        )}
                        <a
                          href="mailto:support@echoscribe.shop"
                          className="flex items-center justify-center gap-1.5 min-h-[44px] rounded-[12px] border border-[#343834] bg-[#222522] text-[13px] font-semibold text-[#F5F5F0] no-underline"
                        >
                          <Mail size={14} />
                          <span>Contact Support</span>
                        </a>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {/* SCREEN 7: PAYMENT PENDING */}
              {view === 'pending' && (
                <section className="max-w-lg mx-auto py-6">
                  <div className="rounded-[20px] bg-[#171817] border border-[#F59E0B]/50 p-7 sm:p-9 text-center space-y-6">
                    <div className="w-16 h-16 mx-auto rounded-full bg-[#332408] text-[#FCD34D] flex items-center justify-center">
                      <Clock3 size={34} />
                    </div>

                    <div className="space-y-1.5">
                      <h2 className="font-headline text-[26px] font-bold text-[#F5F5F0] m-0">
                        Payment Verification Pending
                      </h2>
                      <p className="text-[14px] text-[#92978F] m-0">
                        {statusMessage ||
                          'Waiting for backend confirmation from Cashfree. Your order will confirm automatically once verified.'}
                      </p>
                    </div>

                    <div className="rounded-[12px] bg-[#222522] border border-[#343834] p-4 space-y-2 text-[14px]">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Amount</span>
                        <span className="font-display font-bold text-[#B6F20D] font-mono-code tabular-nums">
                          {displayAmount}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Order ID</span>
                        <span className="font-mono-code text-[#F5F5F0]">{shortOrderId}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#92978F]">Payment Reference</span>
                        <span className="font-mono-code text-[#F5F5F0] truncate max-w-[190px]">
                          {attempt?.cashfreeOrderId || 'Pending'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {attempt && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void verifyWithBackend(attempt)}
                          className="flex w-full items-center justify-center gap-2 min-h-[48px] rounded-[12px] bg-[#B6F20D] hover:bg-[#c8fb34] text-[#141F00] font-semibold text-[14px] cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw size={16} />
                          <span>Check Payment Status</span>
                        </button>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => closeOverlay(statusMessage || 'Refresh payment history to view updated status.')}
                          className="flex items-center justify-center min-h-[44px] rounded-[12px] border border-[#343834] bg-[#222522] text-[13px] font-semibold text-[#F5F5F0] cursor-pointer"
                        >
                          Close &amp; View Order
                        </button>
                        <a
                          href="mailto:support@echoscribe.shop"
                          className="flex items-center justify-center gap-1.5 min-h-[44px] rounded-[12px] border border-[#343834] bg-[#222522] text-[13px] font-semibold text-[#F5F5F0] no-underline"
                        >
                          <Mail size={14} />
                          <span>Contact Support</span>
                        </a>
                      </div>
                    </div>
                  </div>
                </section>
              )}
            </main>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={openCheckout}
        className={buttonClass}
        title="Secured via Cashfree PG v3"
      >
        {variant === 'primary' ? (
          <CreditCard size={16} className="shrink-0" aria-hidden="true" />
        ) : (
          <ShieldCheck size={16} className="text-[#B6F20D] shrink-0" aria-hidden="true" />
        )}
        <span>{actionLabel}</span>
      </button>
      {overlay}
    </>
  );
}
