import type { SupabaseClient } from '@supabase/supabase-js';

export type OrderEmailEvent =
  | 'order_submitted'
  | 'quote_ready'
  | 'quote_confirmed'
  | 'writer_assigned'
  | 'runner_assigned'
  | 'handover_customer_to_runner'
  | 'handover_runner_to_writer'
  | 'writer_in_progress'
  | 'ready_for_collection'
  | 'handover_writer_to_runner'
  | 'handover_runner_to_customer'
  | 'cancellation_requested';

export function handoverStageToEmailEvent(stage: string): OrderEmailEvent | null {
  switch (stage) {
    case 'customer_to_runner':
      return 'handover_customer_to_runner';
    case 'runner_to_writer':
      return 'handover_runner_to_writer';
    case 'writer_to_runner':
      return 'handover_writer_to_runner';
    case 'runner_to_customer':
      return 'handover_runner_to_customer';
    default:
      return null;
  }
}

export function writerStatusToEmailEvent(status: string): OrderEmailEvent | null {
  switch (status) {
    case 'in_progress':
      return 'writer_in_progress';
    case 'ready_for_collection':
      return 'ready_for_collection';
    default:
      return null;
  }
}

/**
 * Best-effort server-verified transactional Brevo email trigger.
 * Never throws or blocks primary marketplace/handover flows.
 */
export async function triggerOrderLifecycleEmail(
  client: SupabaseClient | null | undefined,
  orderId: string | null | undefined,
  event: OrderEmailEvent | null | undefined,
): Promise<void> {
  if (!client || !orderId || !event) return;
  try {
    await client.functions.invoke('order-lifecycle-email', {
      body: {
        order_id: String(orderId),
        event,
      },
    });
  } catch {
    // Email notification failure must never disrupt orders or handovers.
  }
}
