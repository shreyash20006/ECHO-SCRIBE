import { useState } from 'react';
import { supabase } from '../lib/supabase';

declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => { open: () => void }; }
}

let checkoutScript: Promise<void> | null = null;
async function functionErrorMessage(error: unknown, fallback: string) {
  const context = error && typeof error === 'object' && 'context' in error ? error.context : null;
  if (context instanceof Response) {
    const payload = await context.clone().json().catch(() => null) as { error?: unknown } | null;
    if (typeof payload?.error === 'string' && payload.error.trim()) return payload.error;
  }
  return error instanceof Error && error.message && !error.message.includes('non-2xx') ? error.message : fallback;
}

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  checkoutScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve();
    script.onerror = () => { checkoutScript = null; reject(new Error('Secure checkout could not be loaded.')); };
    document.head.appendChild(script);
  });
  return checkoutScript;
}

export function RazorpayCheckout({ order, paymentType, onResult }: { order: any; paymentType: 'advance'|'full'|'balance'|'cod_advance'; onResult: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const pay = async () => {
    if (!supabase || busy) return;
    const client = supabase;
    let checkoutOpened = false;
    setBusy(true);
    onResult('Preparing secure checkout…');
    try {
      const { data: sessionData } = await client.auth.getSession();
      if (!sessionData.session) throw new Error('Session expired. Please log in again.');
      const { data, error } = await client.functions.invoke('create-razorpay-order', {
        body: { order_id: order.id, payment_type: paymentType, idempotency_key: crypto.randomUUID().replaceAll('-', '') },
      });
      if (error) throw new Error(await functionErrorMessage(error, 'Could not prepare checkout.'));
      if (!data?.razorpay_order_id) throw new Error(data?.error || 'Could not prepare checkout.');
      await loadRazorpay();
      if (!window.Razorpay) throw new Error('Secure checkout could not be loaded.');
      const checkout = new window.Razorpay({
        key: data.key_id,
        order_id: data.razorpay_order_id,
        amount: data.amount_paise,
        currency: data.currency,
        name: 'ECHO SCRIBE',
        description: `Order ${String(order.id).slice(0, 8)}`,
        handler: async (response: Record<string, string>) => {
          onResult('Verifying payment with Razorpay…');
          const verified = await client.functions.invoke('verify-razorpay-payment', { body: { payment_id: data.payment_id, razorpay_payment_id: response.razorpay_payment_id, razorpay_signature: response.razorpay_signature } });
          if (verified.error) onResult(await functionErrorMessage(verified.error, 'Payment verification is pending. Refresh payment history before retrying.'));
          else if (!verified.data) onResult('Payment verification is pending. Refresh payment history before retrying.');
          else onResult(verified.data.message || 'Payment status updated.');
          setBusy(false);
        },
        modal: { ondismiss: () => { setBusy(false); onResult('Checkout closed. Payment status will update if Razorpay confirms a charge.'); } },
        theme: { color: '#b6f20d' },
      });
      checkout.open();
      checkoutOpened = true;
      onResult('Complete payment in the secure Razorpay window.');
      return;
    } catch (error) {
      onResult(error instanceof Error ? error.message : 'Unable to start payment. Please try again.');
    } finally { if (!checkoutOpened) setBusy(false); }
  };
  return <button className="subtle-button" type="button" disabled={busy} onClick={() => void pay()}>{busy ? 'Preparing…' : paymentType === 'advance' || paymentType === 'cod_advance' ? 'Pay 30% advance' : paymentType === 'balance' ? 'Pay remaining balance' : 'Pay in full'}</button>;
}
