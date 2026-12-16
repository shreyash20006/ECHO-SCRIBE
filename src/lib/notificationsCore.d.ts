export type NotificationCategory = 'orders' | 'delivery' | 'payments' | 'announcements' | 'applications';
export type NotificationChannelId = 'echo_orders' | 'echo_payments' | 'echo_delivery' | 'echo_announcements';
export type BroadcastAudienceType =
  | 'all_users'
  | 'students'
  | 'writers'
  | 'runners'
  | 'admins'
  | 'approved_writers'
  | 'approved_runners'
  | 'custom_filter';
export type BroadcastChannel = 'in_app' | 'push' | 'push_and_in_app' | 'email';

export interface NotificationPreferences {
  order_updates: boolean;
  delivery_updates: boolean;
  payment_payout_updates: boolean;
  announcements: boolean;
  push_enabled: boolean;
  email_enabled: boolean;
  updated_at?: string;
}

export interface NotificationItem {
  notification_id: string;
  order_id: string | null;
  title: string;
  body: string;
  category?: NotificationCategory;
  source_type?: string;
  action_url?: string | null;
  is_essential?: boolean;
  created_at: string;
  read_at: string | null;
  unread_count?: number;
  total_count?: number;
}

export const NOTIFICATION_CHANNELS: ReadonlyArray<{
  id: NotificationChannelId;
  name: string;
  description: string;
  importance: number;
}>;

export const DEFAULT_NOTIFICATION_PREFERENCES: Readonly<NotificationPreferences>;
export const BROADCAST_AUDIENCE_OPTIONS: ReadonlyArray<{ value: BroadcastAudienceType; label: string }>;
export const BROADCAST_CHANNEL_OPTIONS: ReadonlyArray<{ value: BroadcastChannel; label: string }>;

export function resolveNotificationChannelId(category?: string): NotificationChannelId;
export function isCategoryEnabledInPreferences(category: string, prefs?: Partial<NotificationPreferences>): boolean;
export function shouldDeliverChannelForPreference(options?: {
  category?: string;
  channel?: 'in_app' | 'push' | 'email';
  isEssential?: boolean;
  prefs?: Partial<NotificationPreferences>;
}): boolean;
export function sanitizeInternalActionUrl(rawUrl?: string | null): string;
export function resolveNotificationTargetRoute(notification: Partial<NotificationItem> | null | undefined, roles?: string[]): string;
export function computeUnreadCount(items?: NotificationItem[]): number;
export function markReadInList(items: NotificationItem[], notificationId: string, timestamp?: string): NotificationItem[];
export function markAllReadInList(items: NotificationItem[], timestamp?: string): NotificationItem[];
export function paginateNotifications(items: NotificationItem[], page?: number, pageSize?: number): {
  items: NotificationItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};
export function validateBroadcastInput(input: {
  title?: string;
  body?: string;
  audienceType?: string;
  channel?: string;
  audienceFilter?: { role?: string; course?: string; city?: string };
  actionUrl?: string;
  idempotencyKey?: string;
}): string | null;
export function chunkArray<T>(items: T[], chunkSize?: number): T[][];
export function executeWithRetry<T extends { ok?: boolean; retryable?: boolean; error?: string }>(
  operation: (attempt: number) => Promise<T>,
  options?: { maxAttempts?: number; baseDelayMs?: number; sleep?: (ms: number) => Promise<void> },
): Promise<T & { attempts: number }>;
export function mapOrderEventToNotificationSpec(eventType: string, details?: Record<string, unknown>): {
  emit: boolean;
  category?: NotificationCategory;
  isEssential?: boolean;
  recipients: Array<{ role: string; title: string; essential: boolean }>;
};
