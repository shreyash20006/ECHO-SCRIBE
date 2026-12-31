const COUNTED_PAYMENT_STATUSES = new Set(['captured', 'partially_refunded']);
const IGNORED_REFUND_STATUSES = new Set(['failed', 'rejected']);

export function netOrderPaidPaise(payments = [], refunds = [], codCollections = []) {
  const paid = (payments || [])
    .filter((payment) => COUNTED_PAYMENT_STATUSES.has(String(payment?.status || '')))
    .reduce((sum, payment) => sum + Number(payment?.amount_paise || 0), 0);
  const refunded = (refunds || [])
    .filter((refund) => !IGNORED_REFUND_STATUSES.has(String(refund?.status || '')))
    .reduce((sum, refund) => sum + Number(refund?.amount_paise || 0), 0);
  const cod = (codCollections || []).reduce((sum, row) => sum + Number(row?.amount_paise || 0), 0);
  return Math.max(paid - refunded, 0) + cod;
}
