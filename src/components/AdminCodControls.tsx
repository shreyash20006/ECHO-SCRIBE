import { useState } from 'react';
import { supabase } from '../lib/supabase';

export function AdminCodControls({ order, onUpdate, onMessage }: { order: any; onUpdate: () => void; onMessage: (message: string) => void }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  if (!supabase || !order.final_quote || !['quote_confirmed','matching','assigned','ready_for_collection','out_for_delivery'].includes(order.status)) return null;
  const approve = async () => {
    setBusy(true);
    const { error } = await supabase!.rpc('admin_approve_order_cod', { p_order_id: order.id });
    setBusy(false);
    onMessage(error?.message || 'Pay on delivery approved. The customer still pays a 30% online advance.');
    if (!error) onUpdate();
  };
  const record = async () => {
    const rupees = Number(amount);
    if (!Number.isFinite(rupees) || rupees <= 0 || !reference.trim()) { onMessage('Enter the actual amount collected and a UPI/bank reference or cash receipt number.'); return; }
    setBusy(true);
    const { error } = await supabase!.rpc('admin_record_cod_collection', {
      p_order_id: order.id, p_amount_paise: Math.round(rupees * 100), p_method: method,
      p_reference: reference.trim(), p_collected_at: new Date().toISOString(),
    });
    setBusy(false);
    onMessage(error?.message || 'Actual COD collection recorded.');
    if (!error) { setAmount(''); setReference(''); onUpdate(); }
  };
  return <div className="handover-controls admin-cod-controls">
    {order.cod_approved ? <><b>Pay on delivery approved</b><label>Actual amount collected (₹)<input type="number" min="0.01" step="0.01" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label><label>Collection method<select value={method} onChange={e=>setMethod(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option></select></label><label>Transaction / cash receipt reference<input value={reference} onChange={e=>setReference(e.target.value)} maxLength={120}/></label><button className="subtle-button" disabled={busy} onClick={()=>void record()}>{busy?'Saving…':'Record actual COD collection'}</button></> : <button className="subtle-button" disabled={busy} onClick={()=>void approve()}>{busy?'Saving…':'Approve pay on delivery'}</button>}
  </div>;
}
