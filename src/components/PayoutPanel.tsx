import { useEffect, useState } from 'react';
import { ArrowUpRight, CheckCircle2, Clock3, LockKeyhole, RefreshCw, ShieldAlert, Wallet } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Account = {
  id: string;
  method: 'upi' | 'bank';
  account_holder_name: string;
  upi_id: string | null;
  account_number: string | null;
  ifsc_code: string | null;
  bank_name: string | null;
  verification_status: string;
};

type Props = { userId: string; role: 'writer' | 'runner' };

const money = (value: number | string | null | undefined) => `₹${Number(value || 0).toFixed(2)}`;

export function PayoutPanel({ userId, role }: Props) {
  const [earnings, setEarnings] = useState<any[]>([]);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [account, setAccount] = useState<Account | null>(null);
  const [form, setForm] = useState<any>({ method: 'upi' });
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [messageError, setMessageError] = useState(false);

  const load = async () => {
    if (!supabase) {
      setLoading(false);
      return null;
    }
    setLoading(true);
    try {
      const [e, p, a] = await Promise.all([
        supabase
          .from('worker_earnings')
          .select('id,order_id,gross_amount,adjustments,net_amount,status,payout_id,created_at')
          .eq('worker_id', userId)
          .eq('worker_role', role)
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('worker_payouts')
          .select('id,cycle_monday,amount,status,utr_reference,transfer_date,paid_at,rejection_reason,failure_reason')
          .eq('worker_id', userId)
          .eq('worker_role', role)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('payout_accounts')
          .select('*')
          .eq('user_id', userId)
          .order('updated_at', { ascending: false }),
      ]);
      if (a.error) throw a.error;
      setEarnings(e.data || []);
      setPayouts(p.data || []);
      const next = (a.data || [])[0] as Account | undefined;
      setAccount(next || null);
      if (next) {
        setForm((current: any) => ({ ...current, ...next, account_number: '', confirm_account_number: '' }));
      }
      return next || null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load().catch(() => {
      setMessageError(true);
      setMessage('Unable to load saved payout details. Please refresh the page.');
    });
  }, [userId, role]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) {
      setMessageError(true);
      setMessage('Unable to save payout method. Please try again.');
      return;
    }
    setBusy(true);
    setMessageError(false);
    setMessage('Saving payout method…');
    try {
      const {
        data: { user: sessionUser },
        error: sessionError,
      } = await supabase.auth.getUser();
      if (sessionError || !sessionUser || sessionUser.id !== userId) {
        setMessageError(true);
        setMessage('Session expired. Please log in again.');
        return;
      }

      const method = form.method;
      const holder = String(form.account_holder_name || '').trim();
      if (!['upi', 'bank'].includes(method)) {
        setMessageError(true);
        setMessage('Choose UPI or Bank Account.');
        return;
      }
      if (holder.length < 2 || holder.length > 120) {
        setMessageError(true);
        setMessage('Enter the account holder name.');
        return;
      }

      let upiId: string | null = null;
      let accountNumber: string | null = null;
      let ifscCode: string | null = null;
      let bankName: string | null = null;

      if (method === 'upi') {
        upiId = String(form.upi_id || '').trim();
        if (upiId.length > 256 || !/^[a-z0-9._-]{2,255}@[a-z][a-z0-9.-]{1,63}$/i.test(upiId)) {
          setMessageError(true);
          setMessage('Invalid UPI ID.');
          return;
        }
      } else {
        accountNumber = String(form.account_number || '').trim();
        if (accountNumber.length < 6 || accountNumber.length > 34) {
          setMessageError(true);
          setMessage('Enter a valid bank account number.');
          return;
        }
        if (accountNumber !== String(form.confirm_account_number || '').trim()) {
          setMessageError(true);
          setMessage('Account numbers do not match.');
          return;
        }
        ifscCode = String(form.ifsc_code || '').trim().toUpperCase();
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscCode)) {
          setMessageError(true);
          setMessage('Invalid IFSC code.');
          return;
        }
        bankName = String(form.bank_name || '').trim();
        if (bankName.length < 2 || bankName.length > 120) {
          setMessageError(true);
          setMessage('Enter a valid bank name.');
          return;
        }
      }

      const { data, error } = await supabase.rpc('save_worker_payout_account', {
        p_method: method,
        p_account_holder_name: holder,
        p_upi_id: upiId,
        p_account_number: accountNumber,
        p_confirm_account_number: method === 'bank' ? String(form.confirm_account_number || '').trim() : null,
        p_ifsc_code: ifscCode,
        p_bank_name: bankName,
      });

      if (error) {
        const reason = error.message.toLowerCase();
        setMessageError(true);
        setMessage(
          reason.includes('valid upi')
            ? 'Invalid UPI ID.'
            : reason.includes('ifsc')
              ? 'Invalid IFSC code.'
              : reason.includes('account numbers')
                ? 'Account numbers do not match.'
                : reason.includes('auth')
                  ? 'Session expired. Please log in again.'
                  : 'Unable to save payout method. Please try again.',
        );
        return;
      }

      if (typeof data !== 'string' || !data) {
        setMessageError(true);
        setMessage('Unable to confirm the saved payout method. Please try again.');
        return;
      }

      const saved = await load();
      if (!saved || saved.id !== data || saved.method !== method) {
        setMessageError(true);
        setMessage('Unable to confirm the saved payout method. Please refresh and check again.');
        return;
      }
      setMessageError(false);
      setMessage('Payout method saved successfully.');
    } catch {
      setMessageError(true);
      setMessage('Unable to save payout method. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const total = earnings.reduce((n, x) => n + Number(x.net_amount), 0);
  const heldOrPending = earnings
    .filter(x => ['pending', 'on_hold', 'disputed'].includes(x.status))
    .reduce((n, x) => n + Number(x.net_amount), 0);
  const available = earnings
    .filter(x => x.status === 'available' && !x.payout_id)
    .reduce((n, x) => n + Number(x.net_amount), 0);
  const paid = earnings
    .filter(x => x.status === 'paid')
    .reduce((n, x) => n + Number(x.net_amount), 0);

  const pendingPayable = available + heldOrPending;
  const isEligible = available >= 100;

  return (
    <section className="payout-panel flex flex-col gap-6">
      {/* Top Header Summary Strip */}
      <div className="rounded-[16px] bg-[#171817] border border-[#343834] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-11 h-11 rounded-[12px] bg-[#263500] border border-[#B6F20D]/30 text-[#B6F20D] flex items-center justify-center shrink-0">
            <Wallet size={20} />
          </span>
          <div className="min-w-0">
            <h2 className="font-headline text-[19px] sm:text-[21px] font-bold text-[#F5F5F0] m-0">
              Worker Earnings &amp; UTR Payouts
            </h2>
            <p className="text-[12px] text-[#92978F] m-0 mt-0.5">
              Pending payable separated from UTR-confirmed bank/UPI transfers · Monday Cycle (Min. ₹100)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          <span
            className={`font-mono-code text-[12px] px-3 py-1.5 rounded-full border inline-flex items-center gap-1.5 ${
              account
                ? account.verification_status === 'verified'
                  ? 'bg-[#143520] border-[#22C55E]/40 text-[#86EFAC]'
                  : 'bg-[#332408] border-[#F59E0B]/40 text-[#FCD34D]'
                : 'bg-[#222522] border-[#343834] text-[#92978F]'
            }`}
          >
            <LockKeyhole size={13} />
            {account
              ? `${account.method === 'upi' ? account.upi_id : `Bank •••• ${account.account_number?.slice(-4) || '****'}`} · ${account.verification_status.replaceAll('_', ' ')}`
              : 'No payout method saved'}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Refresh earnings and payouts"
            className="w-10 h-10 rounded-[10px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] text-[#F5F5F0] flex items-center justify-center cursor-pointer"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin text-[#B6F20D]' : ''} />
          </button>
        </div>
      </div>

      {/* 3 Stitch KPI Cards: Pending Payable vs Paid (UTR Confirmed) vs Payout Eligibility */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <article className="p-5 rounded-[16px] bg-[#171817] border border-[#343834]">
          <span className="text-[12px] text-[#92978F] block">Pending Payable</span>
          <p className="font-mono-code text-[26px] font-bold text-[#F59E0B] tabular-nums m-0 mt-1">
            {money(pendingPayable)}
          </p>
          <small className="text-[11px] text-[#92978F] block mt-1.5">
            Available {money(available)} · Held/Pending {money(heldOrPending)}
          </small>
        </article>

        <article className="p-5 rounded-[16px] bg-[#171817] border border-[#343834]">
          <span className="text-[12px] text-[#92978F] block">Paid (UTR Confirmed)</span>
          <p className="font-mono-code text-[26px] font-bold text-[#86EFAC] tabular-nums m-0 mt-1">
            {money(paid)}
          </p>
          <small className="text-[11px] text-[#92978F] block mt-1.5">
            Lifetime net earned {money(total)}
          </small>
        </article>

        <article className="p-5 rounded-[16px] bg-[#171817] border border-[#343834]">
          <span className="text-[12px] text-[#92978F] block">Payout Eligibility (Monday)</span>
          <p
            className={`font-mono-code text-[22px] sm:text-[24px] font-bold m-0 mt-1 ${
              isEligible ? 'text-[#B6F20D]' : 'text-[#C8CDC4]'
            }`}
          >
            {isEligible ? 'Eligible (≥ ₹100)' : 'Below ₹100 Min'}
          </p>
          <small className="text-[11px] text-[#92978F] block mt-1.5">
            {isEligible
              ? 'Queued for Monday payout review'
              : `Earn ${money(Math.max(100 - available, 0))} more available balance`}
          </small>
        </article>
      </div>

      {/* Payout History Table Card */}
      <section className="p-5 sm:p-6 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">
            Payout History
          </h3>
          <span className="px-2.5 py-1 rounded-full bg-[#222522] border border-[#343834] text-[11px] font-semibold text-[#C8CDC4]">
            WEEKLY · MONDAY CYCLE
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-left border-collapse">
            <thead>
              <tr className="border-b border-[#343834] text-[#92978F] text-[12px] font-semibold">
                <th className="py-3 pr-4">Payout Cycle / Date</th>
                <th className="py-3 pr-4">UTR Reference</th>
                <th className="py-3 pr-4">Status</th>
                <th className="py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#292D28] text-[13px]">
              {available > 0 && (
                <tr>
                  <td className="py-3.5 pr-4 text-[#F5F5F0]">Upcoming Monday Run</td>
                  <td className="py-3.5 pr-4 font-mono-code text-[12px] text-[#92978F]">
                    Pending Monday Run
                  </td>
                  <td className="py-3.5 pr-4">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#332408] border border-[#F59E0B]/40 text-[#FCD34D] text-[11px] font-semibold">
                      Available Payable
                    </span>
                  </td>
                  <td className="py-3.5 text-right font-mono-code text-[#F59E0B] tabular-nums font-semibold">
                    {money(available)}
                  </td>
                </tr>
              )}
              {payouts.map(p => {
                const isPaid = p.status === 'paid';
                const isFailed = ['rejected', 'failed'].includes(String(p.status));
                return (
                  <tr key={p.id}>
                    <td className="py-3.5 pr-4 text-[#F5F5F0]">
                      <span className="block font-medium">Cycle {p.cycle_monday}</span>
                      {p.transfer_date && (
                        <small className="text-[11px] text-[#92978F]">Transferred {p.transfer_date}</small>
                      )}
                      {(p.rejection_reason || p.failure_reason) && (
                        <small className="text-[11px] text-[#FCA5A5] block">
                          {p.rejection_reason || p.failure_reason}
                        </small>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 font-mono-code text-[12px]">
                      {p.utr_reference ? (
                        <span className="text-[#B6F20D] font-semibold">{p.utr_reference}</span>
                      ) : (
                        <span className="text-[#92978F]">Awaiting UTR</span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize border ${
                          isPaid
                            ? 'bg-[#143520] border-[#22C55E]/40 text-[#86EFAC]'
                            : isFailed
                              ? 'bg-[#3B1214] border-[#DC2626]/40 text-[#FCA5A5]'
                              : 'bg-[#332408] border-[#F59E0B]/40 text-[#FCD34D]'
                        }`}
                      >
                        {String(p.status || 'pending').replaceAll('_', ' ')}
                      </span>
                    </td>
                    <td
                      className={`py-3.5 text-right font-mono-code tabular-nums font-semibold ${
                        isPaid ? 'text-[#86EFAC]' : isFailed ? 'text-[#FCA5A5]' : 'text-[#FCD34D]'
                      }`}
                    >
                      {money(p.amount)}
                    </td>
                  </tr>
                );
              })}
              {available === 0 && payouts.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-[#92978F]">
                    No payout transfers or eligible balances recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Split Grid: Payout Account Form (Left) + Earning Ledger Entries (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-6 p-5 sm:p-6 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-col gap-4">
          <div>
            <span className="eyebrow">PAYOUT &amp; BANK DETAILS / PRIVATE</span>
            <h3 className="font-headline text-[17px] font-bold text-[#F5F5F0] m-0 mt-1">
              UPI / Bank Transfer Settings
            </h3>
          </div>

          <form className="form-grid payout-account-form" onSubmit={save}>
            <label className="field">
              <span>Payment method</span>
              <select
                value={form.method || 'upi'}
                onChange={e =>
                  setForm((f: any) => ({
                    ...f,
                    method: e.target.value,
                    account_number: '',
                    confirm_account_number: '',
                  }))
                }
              >
                <option value="upi">UPI</option>
                <option value="bank">Bank account</option>
              </select>
            </label>

            <label className="field">
              <span>Account holder name</span>
              <input
                maxLength={120}
                value={form.account_holder_name || ''}
                onChange={e => setForm((f: any) => ({ ...f, account_holder_name: e.target.value }))}
              />
            </label>

            {form.method === 'upi' ? (
              <label className="field full-span">
                <span>UPI ID</span>
                <input
                  maxLength={256}
                  placeholder="name@bank"
                  value={form.upi_id || ''}
                  onChange={e => setForm((f: any) => ({ ...f, upi_id: e.target.value }))}
                />
              </label>
            ) : (
              <>
                <label className="field">
                  <span>Bank name</span>
                  <input
                    maxLength={120}
                    value={form.bank_name || ''}
                    onChange={e => setForm((f: any) => ({ ...f, bank_name: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>IFSC code</span>
                  <input
                    maxLength={11}
                    value={form.ifsc_code || ''}
                    onChange={e => setForm((f: any) => ({ ...f, ifsc_code: e.target.value.toUpperCase() }))}
                  />
                </label>
                <label className="field">
                  <span>Account number</span>
                  <input
                    autoComplete="off"
                    inputMode="numeric"
                    maxLength={34}
                    placeholder={
                      account?.method === 'bank'
                        ? `Saved •••• ${account.account_number?.slice(-4)} — re-enter to update`
                        : 'Enter account number'
                    }
                    value={form.account_number || ''}
                    onChange={e => setForm((f: any) => ({ ...f, account_number: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>Confirm account number</span>
                  <input
                    autoComplete="off"
                    inputMode="numeric"
                    maxLength={34}
                    value={form.confirm_account_number || ''}
                    onChange={e => setForm((f: any) => ({ ...f, confirm_account_number: e.target.value }))}
                  />
                </label>
              </>
            )}

            <div className="full-span pt-1">
              <button className="button" type="submit" disabled={busy}>
                {busy ? 'Saving payout method…' : 'Save payout method'} <ArrowUpRight size={17} />
              </button>
            </div>
          </form>

          <p className="text-[11px] text-[#92978F] m-0 flex items-center gap-1.5">
            <LockKeyhole size={13} className="shrink-0" />
            Only you and authorised admins can view saved details. ECHO verifies ownership before releasing transfers.
          </p>
        </div>

        {/* Earning Ledger Entries */}
        <div className="xl:col-span-6 p-5 sm:p-6 rounded-[16px] bg-[#171817] border border-[#343834] flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="eyebrow">PER-ORDER LEDGER</span>
              <h3 className="font-headline text-[17px] font-bold text-[#F5F5F0] m-0 mt-1">
                Earning History ({earnings.length})
              </h3>
            </div>
          </div>

          {earnings.length > 0 ? (
            <div className="flex flex-col gap-2 max-h-[360px] overflow-y-auto pr-1">
              {earnings.map(item => (
                <article
                  key={item.id}
                  className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <b className="font-mono-code text-[13px] text-[#F5F5F0] block">
                      Order #{String(item.order_id).slice(0, 8).toUpperCase()}
                    </b>
                    <small className="text-[11px] text-[#92978F] block mt-0.5 capitalize">
                      {new Date(item.created_at).toLocaleDateString('en-IN')} · {String(item.status).replaceAll('_', ' ')}
                      {Number(item.adjustments) ? ` · adj ${money(item.adjustments)}` : ''}
                    </small>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono-code text-[14px] font-bold text-[#B6F20D] tabular-nums block">
                      {money(item.net_amount)}
                    </span>
                    {item.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1 text-[10px] text-[#86EFAC]">
                        <CheckCircle2 size={11} /> Paid
                      </span>
                    ) : item.status === 'available' ? (
                      <span className="inline-flex items-center gap-1 text-[10px] text-[#FCD34D]">
                        <Clock3 size={11} /> Qualifying
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] text-[#92978F]">
                        <ShieldAlert size={11} /> {item.status}
                      </span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="p-5 rounded-[12px] bg-[#222522] border border-[#343834] text-[13px] text-[#92978F]">
              No earnings have been recorded yet. Completed and verified assignments appear here automatically.
            </div>
          )}
        </div>
      </div>

      {message && (
        <div
          className={messageError ? 'inline-message inline-message-error' : 'inline-message'}
          role={messageError ? 'alert' : 'status'}
        >
          {message}
        </div>
      )}
    </section>
  );
}
