import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  Gift,
  Loader2,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { StudentConsoleShell } from '../components/StudentConsoleShell';
import { EmptyState } from '../components/ui/light/LightUI';

interface WalletSummary {
  balance_paise: number;
  total_credited_paise: number;
  total_debited_paise: number;
}

interface WalletTxn {
  id: string;
  direction: 'credit' | 'debit';
  txn_type: string;
  amount_paise: number;
  status: 'pending' | 'success' | 'failed';
  description: string;
  cashfree_order_id: string | null;
  payment_method: string | null;
  created_at: string;
}

const PRESET_AMOUNTS = [10, 50, 100, 200, 500];

let walletCashfreeScript: Promise<void> | null = null;
function loadWalletCashfreeSdk() {
  if (window.Cashfree) return Promise.resolve();
  walletCashfreeScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      walletCashfreeScript = null;
      reject(new Error('Cashfree secure checkout could not be loaded.'));
    };
    document.head.appendChild(script);
  });
  return walletCashfreeScript;
}

function formatRupees(paise: number): string {
  return `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function formatTxnLabel(type: string): string {
  switch (type) {
    case 'topup': return 'TOP-UP';
    case 'referral_bonus': return 'REFERRAL';
    case 'referral_welcome': return 'WELCOME';
    case 'note_purchase': return 'NOTES STORE';
    case 'note_earning': return '70% EARNING';
    case 'mini_service_payment': return 'SERVICE';
    case 'mentorship_payment': return 'MENTORSHIP';
    case 'order_payment': return 'ORDER PAYMENT';
    case 'refund': return 'REFUND';
    default: return 'WALLET';
  }
}

function isMissingWalletSchema(err: unknown): boolean {
  const msg = String((err as { message?: string; code?: string } | null)?.message || '');
  const code = String((err as { code?: string } | null)?.code || '');
  return code === '42P01' || code === 'PGRST205' || /relation .*echo_wallet/i.test(msg) || /does not exist/i.test(msg);
}

async function extractEdgeError(error: unknown, fallback: string): Promise<string> {
  const ctx = error && typeof error === 'object' && 'context' in error ? error.context : null;
  if (ctx instanceof Response) {
    const payload = (await ctx.clone().json().catch(() => null)) as { error?: unknown } | null;
    if (typeof payload?.error === 'string' && payload.error.trim()) return payload.error;
  }
  return error instanceof Error && error.message && !error.message.includes('non-2xx') ? error.message : fallback;
}

export function EchoWalletPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [wallet, setWallet] = useState<WalletSummary>({ balance_paise: 0, total_credited_paise: 0, total_debited_paise: 0 });
  const [txns, setTxns] = useState<WalletTxn[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [amountInput, setAmountInput] = useState(100);
  const [busy, setBusy] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadWallet = useCallback(async () => {
    if (!supabase || !user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [wRes, tRes] = await Promise.all([
        supabase.from('echo_wallets').select('balance_paise,total_credited_paise,total_debited_paise').eq('user_id', user.id).maybeSingle(),
        supabase.from('echo_wallet_transactions').select('id,direction,txn_type,amount_paise,status,description,cashfree_order_id,payment_method,created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(40),
      ]);
      if (wRes.error && isMissingWalletSchema(wRes.error)) {
        setSchemaMissing(true);
        setLoading(false);
        return;
      }
      setSchemaMissing(false);
      if (wRes.data) setWallet(wRes.data as WalletSummary);
      setTxns((tRes.data ?? []) as WalletTxn[]);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadWallet();
  }, [loadWallet]);

  const verifyTopup = useCallback(async (txnId: string, cashfreeOrderId?: string) => {
    if (!supabase) return;
    setVerifyingId(txnId);
    setErrorMsg('');
    try {
      const { data, error } = await supabase.functions.invoke('wallet-cashfree', {
        body: {
          action: 'verify_topup',
          txn_id: txnId,
          ...(cashfreeOrderId ? { cashfree_order_id: cashfreeOrderId } : {}),
        },
      });
      if (error) {
        setErrorMsg(await extractEdgeError(error, 'Could not verify wallet top-up.'));
        return;
      }
      const res = data as { status?: string; message?: string };
      if (res?.status === 'captured') {
        setMessage(res.message || 'Top-up verified and credited!');
        await loadWallet();
      } else if (res?.status === 'failed') {
        setErrorMsg(res.message || 'Top-up failed or cancelled.');
        await loadWallet();
      } else {
        setMessage(res?.message || 'Awaiting Cashfree confirmation. Click Verify shortly.');
      }
    } finally {
      setVerifyingId(null);
    }
  }, [loadWallet]);

  // Auto-verify Cashfree redirect (?cf_txn=...&cf_order=...)
  useEffect(() => {
    const cfTxn = searchParams.get('cf_txn');
    const cfOrder = searchParams.get('cf_order') || '';
    if (!cfTxn || !user?.id || !supabase) return;
    void verifyTopup(cfTxn, cfOrder).finally(() => {
      const next = new URLSearchParams(searchParams);
      next.delete('cf_txn');
      next.delete('cf_order');
      setSearchParams(next, { replace: true });
    });
  }, [searchParams, setSearchParams, user?.id, verifyTopup]);

  const handleTopUp = async () => {
    if (!supabase || busy) return;
    const cleanAmt = Math.round(Number(amountInput));
    if (!Number.isFinite(cleanAmt) || cleanAmt < 10 || cleanAmt > 5000) {
      setErrorMsg('Enter an amount between ₹10 and ₹5,000.');
      return;
    }
    setBusy(true);
    setMessage('');
    setErrorMsg('');
    try {
      const { data, error } = await supabase.functions.invoke('wallet-cashfree', {
        body: { action: 'create_topup', amount_rupees: cleanAmt },
      });
      if (error) {
        setErrorMsg(await extractEdgeError(error, 'Cashfree wallet checkout is not deployed yet. Please ask admin to deploy wallet-cashfree.'));
        return;
      }
      const payload = data as {
        txn_id?: string;
        cashfree_order_id?: string;
        payment_session_id?: string;
        environment?: 'sandbox' | 'production';
      };
      if (!payload?.payment_session_id || !payload?.txn_id) {
        setErrorMsg('Cashfree checkout session could not be created.');
        return;
      }
      await loadWalletCashfreeSdk();
      if (!window.Cashfree) throw new Error('Cashfree SDK unavailable.');
      const cashfree = window.Cashfree({ mode: payload.environment === 'production' ? 'production' : 'sandbox' });
      const result = await cashfree.checkout({
        paymentSessionId: payload.payment_session_id,
        redirectTarget: '_modal',
      });
      if (result?.error) {
        setErrorMsg(result.error.message || 'Checkout closed before payment completed.');
      } else {
        await verifyTopup(payload.txn_id, payload.cashfree_order_id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start Cashfree top-up.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudentConsoleShell
      title="Echo Wallet"
      subtitle="Add Cashfree credits, track ₹25 referral rewards, and pay instantly for notes & services"
      headerAction={
        <button type="button" onClick={() => void loadWallet()} className="subtle-button">
          <RefreshCw size={15} /> Refresh
        </button>
      }
    >
      <div className="max-w-6xl w-full flex flex-col gap-6">
        {schemaMissing && (
          <div className="p-4 rounded-[14px] bg-[#2B240E] border border-[#F59E0B]/40 text-[#FDE68A] text-[13px]">
            Echo Wallet database setup is pending. Admin needs to run the migration <code>20261227011500_echo_wallet_referrals_store_services.sql</code> and deploy the <code>wallet-cashfree</code> Edge Function in Supabase.
          </div>
        )}
        {message && (
          <div className="p-3.5 rounded-[12px] bg-[#143520] border border-[#22C55E]/40 text-[#86EFAC] text-[13px]">
            {message}
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 rounded-[12px] bg-[#3B1214] border border-[#DC2626]/50 text-[#FCA5A5] text-[13px]">
            {errorMsg}
          </div>
        )}

        {/* Balance Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-5 rounded-[18px] bg-[#263500] border border-[#B6F20D]/40 flex flex-col gap-1.5">
            <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#B6F20D]">
              <Wallet size={15} /> Available Balance
            </span>
            <strong className="font-headline text-[34px] font-bold text-[#F5F5F0] leading-none">
              {loading ? '…' : formatRupees(wallet.balance_paise)}
            </strong>
            <span className="text-[12px] text-[#D7FF81]">Usable on Notes Store &amp; Mini-Services</span>
          </div>
          <div className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col gap-1.5">
            <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#86EFAC]">
              <ArrowDownLeft size={15} /> Total Added &amp; Earned
            </span>
            <strong className="font-headline text-[28px] font-bold text-[#F5F5F0] leading-none">
              {loading ? '…' : formatRupees(wallet.total_credited_paise)}
            </strong>
            <span className="text-[12px] text-[#92978F]">Cashfree top-ups, referrals &amp; 70% note sales</span>
          </div>
          <div className="p-5 rounded-[18px] bg-[#171817] border border-[#343834] flex flex-col gap-1.5">
            <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#FCA5A5]">
              <ArrowUpRight size={15} /> Total Spent
            </span>
            <strong className="font-headline text-[28px] font-bold text-[#F5F5F0] leading-none">
              {loading ? '…' : formatRupees(wallet.total_debited_paise)}
            </strong>
            <span className="text-[12px] text-[#92978F]">Instant zero-checkout purchases</span>
          </div>
        </div>

        {/* Cashfree Top-Up & Quick Actions */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 p-6 rounded-[20px] bg-[#171817] border border-[#343834] flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0">Add Money via Cashfree</h2>
                <p className="text-[12.5px] text-[#92978F] m-0 mt-1">Server-verified UPI, Cards &amp; NetBanking top-up (₹10 – ₹5,000).</p>
              </div>
              <img src="/brand/cashfree-logo.png" alt="Cashfree Payments" className="h-[20px] w-auto object-contain bg-[#F5F5F0] px-2 py-0.5 rounded" />
            </div>

            <div className="flex flex-wrap gap-2">
              {PRESET_AMOUNTS.map(amt => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setAmountInput(amt)}
                  className={`px-4 py-2 rounded-full text-[13px] font-bold border cursor-pointer ${
                    amountInput === amt
                      ? 'bg-[#B6F20D] text-[#0A0A0A] border-[#B6F20D]'
                      : 'bg-[#222522] text-[#F5F5F0] border-[#343834] hover:border-[#B6F20D]'
                  }`}
                >
                  +₹{amt}
                </button>
              ))}
            </div>

            <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
              <span>Custom Amount (INR)</span>
              <input
                type="number"
                min={10}
                max={5000}
                value={amountInput}
                onChange={e => setAmountInput(Number(e.target.value))}
                className="w-full max-w-[240px] rounded-[12px] bg-[#0A0A0A] border border-[#343834] px-4 py-2.5 text-[16px] font-bold text-[#F5F5F0]"
              />
            </label>

            <button
              type="button"
              disabled={busy || schemaMissing}
              onClick={() => void handleTopUp()}
              className="button w-full sm:w-auto"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Wallet size={16} />}
              {busy ? 'Opening Cashfree…' : `Add ₹${Math.round(amountInput || 0)} Securely`}
            </button>

            <p className="text-[11.5px] text-[#92978F] m-0 inline-flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-[#B6F20D] shrink-0" />
              Credits are added strictly after Cashfree server-side payment verification.
            </p>
          </div>

          <div className="lg:col-span-5 p-6 rounded-[20px] bg-[#171817] border border-[#343834] flex flex-col gap-3">
            <h3 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">Use &amp; Earn Credits</h3>
            <Link to="/library/store" className="p-3.5 rounded-[14px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <ShoppingBag size={18} className="text-[#B6F20D] shrink-0" />
                <div className="min-w-0">
                  <b className="text-[13.5px] text-[#F5F5F0] block">Notes &amp; PYQ Store</b>
                  <small className="text-[11.5px] text-[#92978F]">Buy PDFs or earn 70% selling yours</small>
                </div>
              </div>
              <ArrowRight size={15} className="text-[#92978F] shrink-0" />
            </Link>
            <Link to="/app/services" className="p-3.5 rounded-[14px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Briefcase size={18} className="text-[#B6F20D] shrink-0" />
                <div className="min-w-0">
                  <b className="text-[13.5px] text-[#F5F5F0] block">Mini-Services Hub</b>
                  <small className="text-[11.5px] text-[#92978F]">Resume, Viva Q&amp;A &amp; Project reports</small>
                </div>
              </div>
              <ArrowRight size={15} className="text-[#92978F] shrink-0" />
            </Link>
            <Link to="/app/refer" className="p-3.5 rounded-[14px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Gift size={18} className="text-[#B6F20D] shrink-0" />
                <div className="min-w-0">
                  <b className="text-[13.5px] text-[#F5F5F0] block">Refer &amp; Earn ₹25</b>
                  <small className="text-[11.5px] text-[#92978F]">Invite classmates &amp; become Ambassador</small>
                </div>
              </div>
              <ArrowRight size={15} className="text-[#92978F] shrink-0" />
            </Link>
          </div>
        </div>

        {/* Ledger */}
        <section className="p-6 rounded-[20px] bg-[#171817] border border-[#343834] flex flex-col gap-4">
          <h3 className="font-headline text-[19px] font-bold text-[#F5F5F0] m-0">Wallet Activity</h3>
          {loading ? (
            <p className="text-[13px] text-[#92978F] m-0">Loading wallet ledger…</p>
          ) : txns.length === 0 ? (
            <EmptyState title="No wallet transactions yet" body="No wallet transactions yet. Top up via Cashfree or share your referral code to earn ₹25!" />
          ) : (
            <div className="flex flex-col gap-2.5">
              {txns.map(txn => (
                <div key={txn.id} className="p-3.5 rounded-[14px] bg-[#222522] border border-[#343834] flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-0.5">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#0A0A0A] border border-[#343834] text-[#B6F20D]">
                        {formatTxnLabel(txn.txn_type)}
                      </span>
                      <span className={`text-[10px] font-bold uppercase ${
                        txn.status === 'success' ? 'text-[#86EFAC]' : txn.status === 'failed' ? 'text-[#FCA5A5]' : 'text-[#FCD34D]'
                      }`}>
                        {txn.status}
                      </span>
                    </div>
                    <b className="text-[13.5px] text-[#F5F5F0] block">{txn.description}</b>
                    <small className="text-[11.5px] text-[#92978F]">
                      {new Date(txn.created_at).toLocaleString('en-IN')}
                      {txn.payment_method ? ` · ${txn.payment_method}` : ''}
                    </small>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {txn.status === 'pending' && txn.cashfree_order_id && (
                      <button
                        type="button"
                        disabled={verifyingId === txn.id}
                        onClick={() => void verifyTopup(txn.id, txn.cashfree_order_id || undefined)}
                        className="subtle-button"
                      >
                        {verifyingId === txn.id ? 'Checking…' : 'Verify'}
                      </button>
                    )}
                    <span className={`font-headline text-[18px] font-bold ${txn.direction === 'credit' ? 'text-[#86EFAC]' : 'text-[#F5F5F0]'}`}>
                      {txn.direction === 'credit' ? '+' : '-'}{formatRupees(txn.amount_paise)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </StudentConsoleShell>
  );
}
