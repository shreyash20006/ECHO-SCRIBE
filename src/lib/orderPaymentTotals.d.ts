export function netOrderPaidPaise(
  payments?: Array<{ status?: string | null; amount_paise?: number | null }>,
  refunds?: Array<{ status?: string | null; amount_paise?: number | null }>,
  codCollections?: Array<{ amount_paise?: number | null }>,
): number;
