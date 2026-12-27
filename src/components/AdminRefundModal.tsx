import { useState } from 'react';
import { RotateCcw, Wallet, X } from 'lucide-react';
import { supabase } from '../lib/supabase';

export interface RefundModalTarget {
  targetType: 'order_payment' | 'mentorship_booking';
  targetId: string;
  label: string;
  maxRefundPaise: number;
  hasCashfreeOrderId: boolean;
}

interface AdminRefundModalProps {
  target: RefundModalTarget;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AdminRefundModal({ target, onClose, onSuccess }: AdminRefundModalProps) {
  const maxRupees = Math.max(0, Number((target.maxRefundPaise / 100).toFixed(2)));
  const [amountRupees, setAmountRupees] = useState(String(maxRupees));
  const [refundMode, setRefundMode] = useState<'cashfree_source' | 'echo_wallet'>(
    target.hasCashfreeOrderId ? 'cashfree_source' : 'echo_wallet',
  );
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || busy) return;
    const parsedAmount = Number(amountRupees);
    const amountPaise = Math.round(parsedAmount * 100);
    if (!Number.isFinite(parsedAmount) || amountPaise < 100 || amountPaise > target.maxRefundPaise) {
      setError(`Enter a valid amount between ₹1 and ₹${maxRupees.toLocaleString('en-IN')}.`);
      return;
    }
    if (reason.trim().length < 5) {
      setError('Enter a clear refund reason (at least 5 characters).');
      return;
    }
    if (!confirmed) {
      setError('Please tick the confirmation checkbox before issuing the refund.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('admin-refund', {
        body: {
          target_type: target.targetType,
          target_id: target.targetId,
          amount_paise: amountPaise,
          reason: reason.trim(),
          refund_mode: refundMode,
        },
      });
      if (fnErr) {
        const msg =
          typeof data?.error === 'string' && data.error
            ? data.error
            : fnErr.message || 'Refund failed. Check Edge Function logs.';
        setError(msg);
        return;
      }
      if (data?.error) {
        setError(String(data.error));
        return;
      }
      onSuccess(String(data?.message || `₹${parsedAmount.toFixed(2)} refunded successfully!`));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process refund.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/80 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Issue refund for ${target.label}`}
      onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}
    >
      <form
        onSubmit={e => void handleSubmit(e)}
        className="w-full max-w-md rounded-[20px] bg-[#171817] border border-[#DC2626]/40 p-6 flex flex-col gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#FCA5A5]">
              <RotateCcw size={13} /> Admin Refund
            </span>
            <h3 className="font-headline text-[20px] font-bold text-[#F5F5F0] m-0 mt-1">{target.label}</h3>
            <p className="text-[12px] text-[#92978F] m-0 mt-0.5">
              Max refundable: <strong className="text-[#F5F5F0]">₹{maxRupees.toLocaleString('en-IN')}</strong>
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close refund dialog"
            className="w-8 h-8 rounded-[10px] bg-[#222522] border border-[#343834] text-[#92978F] hover:text-[#F5F5F0] flex items-center justify-center cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
          <span>Refund Amount (₹) *</span>
          <input
            type="number"
            min="1"
            max={maxRupees}
            step="0.01"
            required
            value={amountRupees}
            onChange={e => setAmountRupees(e.target.value)}
            className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[14px] text-[#F5F5F0] font-mono-code"
          />
        </label>

        <div className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
          <span>Refund Destination *</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!target.hasCashfreeOrderId}
              onClick={() => setRefundMode('cashfree_source')}
              className={`px-3 py-2.5 rounded-[10px] border text-[12px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                refundMode === 'cashfree_source'
                  ? 'bg-[#263500] border-[#B6F20D] text-[#B6F20D]'
                  : 'bg-[#0A0A0A] border-[#343834] text-[#92978F]'
              } ${!target.hasCashfreeOrderId ? 'opacity-40 cursor-not-allowed' : ''}`}
            >
              <RotateCcw size={13} /> Original (Cashfree)
            </button>
            <button
              type="button"
              onClick={() => setRefundMode('echo_wallet')}
              className={`px-3 py-2.5 rounded-[10px] border text-[12px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                refundMode === 'echo_wallet'
                  ? 'bg-[#263500] border-[#B6F20D] text-[#B6F20D]'
                  : 'bg-[#0A0A0A] border-[#343834] text-[#92978F]'
              }`}
            >
              <Wallet size={13} /> Echo Wallet (Instant)
            </button>
          </div>
          {!target.hasCashfreeOrderId && (
            <small className="text-[11px] text-[#FCD34D]">No Cashfree order ID linked — Echo Wallet refund selected.</small>
          )}
        </div>

        <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-[#C8CDC4]">
          <span>Reason (emailed to student &amp; logged) *</span>
          <textarea
            rows={2}
            required
            placeholder="e.g. Order cancelled before writer started / Duplicate payment"
            value={reason}
            onChange={e => setReason(e.target.value)}
            className="rounded-[10px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13px] text-[#F5F5F0]"
          />
        </label>

        <label className="flex items-start gap-2.5 text-[12px] text-[#C8CDC4] cursor-pointer">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={e => setConfirmed(e.target.checked)}
            className="mt-0.5 accent-[#B6F20D]"
          />
          <span>
            I confirm this refund is final. A confirmation email will be sent to the student automatically.
          </span>
        </label>

        {error && (
          <div className="p-3 rounded-[10px] bg-[#3B1214] border border-[#DC2626]/50 text-[#FCA5A5] text-[12.5px]">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" disabled={busy} onClick={onClose} className="subtle-button">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !confirmed}
            className="px-4 py-2.5 rounded-[10px] bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white text-[13px] font-bold inline-flex items-center gap-1.5 border-0 cursor-pointer"
          >
            <RotateCcw size={14} /> {busy ? 'Processing…' : `Issue Refund ₹${amountRupees || '0'}`}
          </button>
        </div>
      </form>
    </div>
  );
}
