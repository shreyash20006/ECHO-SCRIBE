export const NOTIFICATION_CHANNELS = [
  {
    id: 'echo_orders',
    name: 'Orders',
    description: 'Order placements, writer quotes, assignments, and completions',
    importance: 4,
  },
  {
    id: 'echo_payments',
    name: 'Payments',
    description: 'Payment confirmations and worker payout updates',
    importance: 4,
  },
  {
    id: 'echo_delivery',
    name: 'Delivery & Handovers',
    description: 'Runner tasks, campus pickups, and manual deliveries',
    importance: 4,
  },
  {
    id: 'echo_announcements',
    name: 'Announcements',
    description: 'Platform notices and broadcasts from ECHO Admin',
    importance: 3,
  },
];

export const DEFAULT_NOTIFICATION_PREFERENCES = Object.freeze({
  order_updates: true,
  delivery_updates: true,
  payment_payout_updates: true,
  announcements: true,
  push_enabled: true,
  email_enabled: true,
});

export const BROADCAST_AUDIENCE_OPTIONS = [
  { value: 'all_users', label: 'All users' },
  { value: 'students', label: 'Students' },
  { value: 'writers', label: 'Writers (all)' },
  { value: 'approved_writers', label: 'Approved Writers' },
  { value: 'runners', label: 'Runners (all)' },
  { value: 'approved_runners', label: 'Approved Active Runners' },
  { value: 'admins', label: 'Admins' },
  { value: 'custom_filter', label: 'Custom eligible filter' },
];

export const BROADCAST_CHANNEL_OPTIONS = [
  { value: 'in_app', label: 'In-app notification' },
  { value: 'push', label: 'Android push notification (FCM)' },
  { value: 'push_and_in_app', label: 'Push + In-app' },
  { value: 'email', label: 'Email via Brevo (if configured)' },
];

const ALLOWED_ROUTE_PREFIXES = [
  '/app',
  '/app/orders',
  '/app/orders/new',
  '/app/writer',
  '/app/runner',
  '/app/profile',
  '/app/handover',
  '/app/application/',
  '/admin',
  '/admin/runner-applications/',
  '/how-it-works',
  '/pricing',
];

export function resolveNotificationChannelId(category) {
  switch (String(category || '').toLowerCase()) {
    case 'payments':
      return 'echo_payments';
    case 'delivery':
      return 'echo_delivery';
    case 'announcements':
      return 'echo_announcements';
    default:
      return 'echo_orders';
  }
}

export function isCategoryEnabledInPreferences(category, prefs = DEFAULT_NOTIFICATION_PREFERENCES) {
  const merged = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(prefs || {}) };
  switch (String(category || '').toLowerCase()) {
    case 'delivery':
      return Boolean(merged.delivery_updates);
    case 'payments':
      return Boolean(merged.payment_payout_updates);
    case 'announcements':
      return Boolean(merged.announcements);
    case 'orders':
    case 'applications':
    default:
      return Boolean(merged.order_updates);
  }
}

/**
 * Evaluates whether a notification should be delivered on a given transport channel.
 * Essential transactional notifications are never silently suppressed in-app.
 */
export function shouldDeliverChannelForPreference({
  category = 'orders',
  channel = 'in_app',
  isEssential = false,
  prefs = DEFAULT_NOTIFICATION_PREFERENCES,
} = {}) {
  const merged = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(prefs || {}) };
  if (channel === 'in_app') {
    if (isEssential) return true;
    return isCategoryEnabledInPreferences(category, merged);
  }
  if (channel === 'push') {
    if (!merged.push_enabled) return false;
    if (isEssential) return true;
    return isCategoryEnabledInPreferences(category, merged);
  }
  if (channel === 'email') {
    if (!merged.email_enabled) return false;
    if (isEssential) return true;
    return isCategoryEnabledInPreferences(category, merged);
  }
  return false;
}

export function sanitizeInternalActionUrl(rawUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) return '';
  if (!input.startsWith('/') || input.startsWith('//')) return '';
  try {
    const parsed = new URL(input, 'https://www.echoscribe.shop');
    if (parsed.origin !== 'https://www.echoscribe.shop') return '';
    const pathname = parsed.pathname || '/';
    const allowed = ALLOWED_ROUTE_PREFIXES.some(prefix => {
      if (pathname === prefix) return true;
      if (prefix.endsWith('/')) return pathname.startsWith(prefix);
      return pathname.startsWith(`${prefix}/`);
    });
    if (!allowed) return '';
    return `${pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '';
  }
}

export function resolveNotificationTargetRoute(notification, roles = []) {
  const roleSet = new Set(Array.isArray(roles) ? roles : []);
  const explicit = sanitizeInternalActionUrl(notification?.action_url);
  if (explicit) {
    if (explicit.startsWith('/admin') && !roleSet.has('admin')) {
      return '/app';
    }
    if (explicit.startsWith('/app/writer') && !roleSet.has('writer') && !roleSet.has('admin')) {
      return '/app/orders';
    }
    if (explicit.startsWith('/app/runner') && !roleSet.has('runner') && !roleSet.has('admin')) {
      // Application updates can point to /app/runner even before role refresh finishes
      if (notification?.category !== 'applications') {
        return '/app/orders';
      }
    }
    return explicit;
  }

  const title = String(notification?.title || '').toLowerCase();
  const orderId = notification?.order_id ? String(notification.order_id) : '';
  const orderQuery = orderId ? `?order=${encodeURIComponent(orderId)}` : '';

  if (!orderId && title.includes('runner')) return '/app/runner';
  if (title.includes('payout')) {
    if (roleSet.has('writer') && String(notification?.body || '').toLowerCase().includes('writer')) {
      return '/app/writer';
    }
    if (roleSet.has('runner') && String(notification?.body || '').toLowerCase().includes('runner')) {
      return '/app/runner';
    }
  }
  if (title.includes('runner task') || title.includes('pickup task')) {
    if (roleSet.has('runner') && !roleSet.has('admin')) return `/app/runner${orderQuery}`;
  }
  if (roleSet.has('admin')) return `/admin${orderQuery}`;
  if (roleSet.has('writer') && (title.includes('work') || title.includes('writer') || title.includes('handover'))) {
    return `/app/writer${orderQuery}`;
  }
  if (roleSet.has('runner') && (title.includes('runner') || title.includes('delivery'))) {
    return `/app/runner${orderQuery}`;
  }
  return orderId ? `/app/orders${orderQuery}` : '/app/orders';
}

export function computeUnreadCount(items = []) {
  if (!Array.isArray(items)) return 0;
  return items.reduce((count, item) => (item && !item.read_at ? count + 1 : count), 0);
}

export function markReadInList(items = [], notificationId, timestamp = new Date().toISOString()) {
  if (!Array.isArray(items)) return [];
  return items.map(item =>
    item?.notification_id === notificationId && !item.read_at
      ? { ...item, read_at: timestamp }
      : item,
  );
}

export function markAllReadInList(items = [], timestamp = new Date().toISOString()) {
  if (!Array.isArray(items)) return [];
  return items.map(item => (item && !item.read_at ? { ...item, read_at: timestamp } : item));
}

export function paginateNotifications(items = [], page = 1, pageSize = 15) {
  const safeSize = Math.max(1, Number(pageSize) || 15);
  const total = Array.isArray(items) ? items.length : 0;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const start = (safePage - 1) * safeSize;
  return {
    items: (items || []).slice(start, start + safeSize),
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages,
  };
}

/**
 * Pure reference model of multi-device token registry & logout cleanup.
 */
export function upsertDeviceTokenRecord(records = [], { userId, token, platform = 'android', deviceId = 'android-device', now = new Date().toISOString() }) {
  const cleanToken = String(token || '').trim();
  if (!userId || cleanToken.length < 20) {
    throw new Error('Valid userId and push token are required.');
  }
  const filtered = (records || []).filter(r => r.token !== cleanToken);
  return [
    ...filtered,
    {
      user_id: userId,
      token: cleanToken,
      platform,
      device_id: deviceId,
      is_active: true,
      invalidated_at: null,
      invalid_reason: null,
      last_seen_at: now,
    },
  ];
}

export function deactivateDeviceTokensForUser(records = [], { userId, token = null, deviceId = null, reason = 'user_logout', now = new Date().toISOString() }) {
  return (records || []).map(rec => {
    if (rec.user_id !== userId || !rec.is_active) return rec;
    const matchToken = token ? rec.token === token : false;
    const matchDevice = deviceId ? rec.device_id === deviceId : false;
    const matchAll = !token && !deviceId;
    if (matchToken || matchDevice || matchAll) {
      return {
        ...rec,
        is_active: false,
        invalidated_at: now,
        invalid_reason: reason,
      };
    }
    return rec;
  });
}

export function resolveBroadcastAudienceTargets({ audienceType, audienceFilter = {}, users = [] }) {
  const filterRole = String(audienceFilter?.role || '').trim().toLowerCase();
  const filterCourse = String(audienceFilter?.course || '').trim().toLowerCase();
  const filterCity = String(audienceFilter?.city || '').trim().toLowerCase();

  return (users || []).filter(user => {
    if (!user?.user_id || user.deleted) return false;
    const roles = new Set(Array.isArray(user.roles) ? user.roles.map(r => String(r).toLowerCase()) : []);
    const isStudent = roles.has('customer') || (!roles.has('admin') && !roles.has('writer') && !roles.has('runner'));

    switch (audienceType) {
      case 'all_users':
        return true;
      case 'students':
        return isStudent;
      case 'writers':
        return roles.has('writer');
      case 'runners':
        return roles.has('runner');
      case 'admins':
        return roles.has('admin');
      case 'approved_writers':
        return roles.has('writer') && Boolean(user.is_approved_writer);
      case 'approved_runners':
        return roles.has('runner') && Boolean(user.is_approved_runner);
      case 'custom_filter': {
        const roleMatch = !filterRole
          || (filterRole === 'student' ? isStudent : roles.has(filterRole));
        const courseMatch = !filterCourse
          || String(user.student_course || '').toLowerCase().includes(filterCourse);
        const cityMatch = !filterCity
          || String(user.city || '').toLowerCase().includes(filterCity);
        return roleMatch && courseMatch && cityMatch;
      }
      default:
        return false;
    }
  });
}

export function validateBroadcastInput({
  title,
  body,
  audienceType,
  channel,
  audienceFilter = {},
  actionUrl = '',
  idempotencyKey = '',
}) {
  const cleanTitle = String(title || '').trim();
  const cleanBody = String(body || '').trim();
  const validAudiences = new Set(BROADCAST_AUDIENCE_OPTIONS.map(o => o.value));
  const validChannels = new Set(BROADCAST_CHANNEL_OPTIONS.map(o => o.value));

  if (cleanTitle.length < 2 || cleanTitle.length > 140) {
    return 'Title must be between 2 and 140 characters.';
  }
  if (cleanBody.length < 2 || cleanBody.length > 1000) {
    return 'Message body must be between 2 and 1000 characters.';
  }
  if (!validAudiences.has(String(audienceType || ''))) {
    return 'Choose a valid target audience.';
  }
  if (!validChannels.has(String(channel || ''))) {
    return 'Choose a valid notification channel.';
  }
  if (audienceType === 'custom_filter' && audienceFilter && typeof audienceFilter === 'object') {
    const role = String(audienceFilter.role || '').trim().toLowerCase();
    if (role && !['student', 'customer', 'writer', 'runner', 'admin'].includes(role)) {
      return 'Choose a valid role filter.';
    }
    for (const [label, raw] of [['Course', audienceFilter.course], ['City', audienceFilter.city]]) {
      const val = String(raw || '').trim();
      if (val.length > 60) {
        return `${label} filter must be 60 characters or fewer.`;
      }
      if (val && /[%_\\\u0000-\u001F\u007F]/.test(val)) {
        return `${label} filter cannot contain wildcard (% _ \\) or control characters.`;
      }
    }
  }
  if (String(actionUrl || '').trim()) {
    const safe = sanitizeInternalActionUrl(actionUrl);
    if (!safe) {
      return 'Destination route must be an allowed internal ECHO SCRIBE path (for example /app/orders or /app/runner).';
    }
  }
  if (idempotencyKey && !/^[A-Za-z0-9:_-]{8,128}$/.test(String(idempotencyKey))) {
    return 'Invalid broadcast idempotency key.';
  }
  return null;
}

export function chunkArray(items = [], chunkSize = 20) {
  const size = Math.max(1, Number(chunkSize) || 20);
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function executeWithRetry(
  operation,
  {
    maxAttempts = 3,
    baseDelayMs = 150,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  } = {},
) {
  let attempt = 0;
  let lastResult = null;
  while (attempt < maxAttempts) {
    attempt += 1;
    try {
      const result = await operation(attempt);
      lastResult = result;
      if (result?.ok || !result?.retryable) {
        return { ...result, attempts: attempt };
      }
    } catch (err) {
      lastResult = {
        ok: false,
        retryable: true,
        error: err instanceof Error ? err.message : 'Temporary network failure',
      };
    }
    if (attempt < maxAttempts) {
      await sleep(baseDelayMs * (2 ** (attempt - 1)));
    }
  }
  return { ...(lastResult || { ok: false, retryable: false, error: 'Delivery failed' }), attempts: attempt };
}

/**
 * Pure reference mapping of backend order & payout events to role-scoped notifications.
 * Mirrors supabase/migrations/20261210180000_day4_complete_notifications.sql.
 */
export function mapOrderEventToNotificationSpec(eventType, details = {}) {
  const stage = String(details?.stage || '');
  const phase = String(details?.job_phase || 'first_pickup');

  if ([
    'payment.created',
    'payment.pending',
    'payment.authorized',
    'payment.failed',
    'writer_quote.rejected',
    'writer_quote.selected',
    'writer_offer.accepted',
    'writer_offer.expired',
    'writer_offer.declined',
    'order.cancellation_approved',
  ].includes(eventType)) {
    return { emit: false, recipients: [] };
  }

  switch (eventType) {
    case 'order.submitted':
      return {
        emit: true,
        category: 'orders',
        isEssential: true,
        recipients: [
          { role: 'student', title: 'Order placed', essential: true },
          { role: 'eligible_writer', title: 'New eligible work available', essential: false },
          { role: 'admin', title: 'New order request', essential: false },
        ],
      };
    case 'order.assigned':
      return {
        emit: true,
        category: 'orders',
        isEssential: true,
        recipients: [
          { role: 'student', title: 'Writer assigned', essential: true },
          { role: 'assigned_writer', title: 'Writer assigned', essential: true },
          { role: 'admin', title: 'Writer assigned', essential: false },
        ],
      };
    case 'payment.captured':
      return {
        emit: true,
        category: 'payments',
        isEssential: true,
        recipients: [
          { role: 'student', title: 'Payment confirmed', essential: true },
          { role: 'admin', title: 'Payment confirmed', essential: false },
        ],
      };
    case 'runner_job.available':
      return {
        emit: true,
        category: 'delivery',
        isEssential: false,
        recipients: [
          {
            role: 'eligible_runner',
            title: phase === 'return_pickup' ? 'Return runner task created' : 'Runner task created',
            essential: false,
          },
        ],
      };
    case 'handover.verified': {
      const titleMap = {
        customer_to_runner: 'Pickup completed',
        runner_to_writer: 'Manual delivered to writer',
        writer_to_runner: 'Return pickup completed',
        runner_to_customer: 'Delivery completed',
      };
      return {
        emit: true,
        category: 'delivery',
        isEssential: true,
        recipients: [
          { role: 'student', title: titleMap[stage] || 'Handover verified', essential: true },
          { role: 'assigned_writer', title: titleMap[stage] || 'Handover verified', essential: true },
        ],
      };
    }
    case 'order.ready_for_collection':
      return {
        emit: true,
        category: 'delivery',
        isEssential: true,
        recipients: [
          { role: 'student', title: 'Manual completed', essential: true },
          { role: 'assigned_runner', title: 'Manual completed', essential: true },
        ],
      };
    case 'order.completed':
      return {
        emit: true,
        category: 'orders',
        isEssential: true,
        recipients: [
          { role: 'student', title: 'Order completed', essential: true },
          { role: 'assigned_writer', title: 'Order completed', essential: true },
          { role: 'assigned_runner', title: 'Order completed', essential: true },
        ],
      };
    case 'worker_payout.paid':
      return {
        emit: true,
        category: 'payments',
        isEssential: true,
        recipients: [
          { role: 'paid_worker', title: 'Payout processed', essential: true },
        ],
      };
    default:
      return {
        emit: true,
        category: 'orders',
        isEssential: false,
        recipients: [{ role: 'participants', title: eventType, essential: false }],
      };
  }
}
