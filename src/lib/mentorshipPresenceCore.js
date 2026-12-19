export const ECHO_CONNECT_PAGE_KEY = 'echo-connect';
export const DEFAULT_HEARTBEAT_MS = 15_000;
export const DEFAULT_TOTAL_REFRESH_MS = 30_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function asCount(value) {
  const count = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function resolveEchoConnectUrl(supabaseUrl) {
  const base = String(supabaseUrl || '').trim().replace(/\/+$/, '');
  return base ? `${base}/functions/v1/echo-connect` : '';
}

/**
 * Starts live presence & visit telemetry exclusively for the Mentorship Coming Soon page.
 * Handles React StrictMode double-mount, offline/reconnect, pagehide/Back release via
 * navigator.sendBeacon, Realtime updates, and graceful metric hiding when backend fails.
 */
export function startMentorshipPresenceCore({
  onMetrics,
  visitId,
  tabId,
  supabaseUrl = '',
  supabaseKey = '',
  realtimeClient = null,
  fetchImpl = typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null,
  navigatorObj = typeof navigator !== 'undefined' ? navigator : null,
  windowObj = typeof window !== 'undefined' ? window : null,
  documentObj = typeof document !== 'undefined' ? document : null,
  heartbeatMs = DEFAULT_HEARTBEAT_MS,
  totalRefreshMs = DEFAULT_TOTAL_REFRESH_MS,
  strictModeDeferMs = 10,
} = {}) {
  const endpoint = resolveEchoConnectUrl(supabaseUrl);
  let disposed = false;
  let online = !navigatorObj || navigatorObj.onLine !== false;
  let visitRegistered = false;
  let releaseSent = false;
  let heartbeatTimer = null;
  let totalTimer = null;
  let retryTimer = null;
  let refreshDebounceTimer = null;
  let startTimer = null;
  let retryDelay = 15_000;
  let realtimeChannel = null;
  let currentMetrics = { liveNow: null, totalVisits: null };

  const emit = next => {
    if (disposed) return;
    currentMetrics = next;
    onMetrics(next);
  };

  const clearTimers = () => {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (totalTimer !== null) {
      clearInterval(totalTimer);
      totalTimer = null;
    }
    if (refreshDebounceTimer !== null) {
      clearTimeout(refreshDebounceTimer);
      refreshDebounceTimer = null;
    }
  };

  const callEdge = async (action, extra = {}, { keepalive = false } = {}) => {
    if (!endpoint || !supabaseKey || supabaseKey.includes('replace_with') || !fetchImpl) {
      throw new Error('Backend not configured');
    }
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      keepalive,
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
      },
      body: JSON.stringify({
        action,
        page_key: ECHO_CONNECT_PAGE_KEY,
        anonymous_tab_id: tabId,
        ...extra,
      }),
    });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return res.json();
  };

  const sendReleaseBeacon = () => {
    if (releaseSent || !endpoint || !isValidUuid(tabId)) return;
    releaseSent = true;
    const payload = JSON.stringify({
      action: 'release',
      page_key: ECHO_CONNECT_PAGE_KEY,
      anonymous_tab_id: tabId,
    });
    if (navigatorObj && typeof navigatorObj.sendBeacon === 'function') {
      try {
        if (navigatorObj.sendBeacon(endpoint, new Blob([payload], { type: 'text/plain;charset=UTF-8' }))) {
          return;
        }
      } catch {
        // Fallback to keepalive fetch below.
      }
    }
    if (fetchImpl && supabaseKey && !supabaseKey.includes('replace_with')) {
      void callEdge('release', {}, { keepalive: true }).catch(() => {});
    }
  };

  const refreshHeartbeat = async () => {
    if (disposed || !online) return;
    if (documentObj && documentObj.visibilityState === 'hidden') return;
    try {
      const action = visitRegistered ? 'heartbeat' : 'visit';
      const extra = action === 'visit' ? { visit_id: visitId } : {};
      const data = await callEdge(action, extra);
      if (disposed) return;
      if (action === 'visit') visitRegistered = true;
      emit({
        liveNow: asCount(data?.live_now),
        totalVisits: data?.total_visits !== undefined ? asCount(data.total_visits) : currentMetrics.totalVisits,
      });
    } catch {
      emit({ liveNow: null, totalVisits: null });
    }
  };

  const startPolling = () => {
    clearTimers();
    heartbeatTimer = setInterval(() => void refreshHeartbeat(), Math.max(5000, heartbeatMs));
    totalTimer = setInterval(() => void refreshHeartbeat(), Math.max(10000, totalRefreshMs));
  };

  const subscribeRealtime = () => {
    if (!realtimeClient || typeof realtimeClient.channel !== 'function' || realtimeChannel) return;
    realtimeChannel = realtimeClient
      .channel(`echo-connect:${ECHO_CONNECT_PAGE_KEY}:${tabId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'echo_connect_presence',
          filter: `page_key=eq.${ECHO_CONNECT_PAGE_KEY}`,
        },
        () => {
          if (disposed || !online) return;
          if (refreshDebounceTimer !== null) clearTimeout(refreshDebounceTimer);
          refreshDebounceTimer = setTimeout(() => {
            refreshDebounceTimer = null;
            void refreshHeartbeat();
          }, 150);
        },
      )
      .subscribe();
  };

  const unsubscribeRealtime = () => {
    if (realtimeChannel && realtimeClient && typeof realtimeClient.removeChannel === 'function') {
      void realtimeClient.removeChannel(realtimeChannel);
    }
    realtimeChannel = null;
  };

  const connect = async () => {
    if (disposed || !online) return;
    if (!isValidUuid(visitId) || !isValidUuid(tabId) || !endpoint || !supabaseKey || supabaseKey.includes('replace_with')) {
      emit({ liveNow: null, totalVisits: null });
      return;
    }

    try {
      releaseSent = false;
      const action = visitRegistered ? 'heartbeat' : 'visit';
      const extra = action === 'visit' ? { visit_id: visitId } : {};
      const data = await callEdge(action, extra);
      if (disposed) {
        sendReleaseBeacon();
        return;
      }
      if (action === 'visit') visitRegistered = true;
      retryDelay = 15_000;
      emit({
        liveNow: asCount(data?.live_now),
        totalVisits: asCount(data?.total_visits),
      });
      subscribeRealtime();
      startPolling();
    } catch {
      emit({ liveNow: null, totalVisits: null });
      if (!disposed && online) {
        retryTimer = setTimeout(() => void connect(), retryDelay);
        retryDelay = Math.min(retryDelay * 2, 60_000);
      }
    }
  };

  const handleOffline = () => {
    online = false;
    clearTimers();
    emit({ liveNow: null, totalVisits: null });
  };

  const handleOnline = () => {
    if (online) return;
    online = true;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    void connect();
  };

  const handlePageHide = () => {
    clearTimers();
    sendReleaseBeacon();
  };

  const handlePageShow = () => {
    if (disposed) return;
    releaseSent = false;
    void connect();
  };

  const handleVisibilityChange = () => {
    if (!documentObj || disposed) return;
    if (documentObj.visibilityState === 'visible' && online) {
      void refreshHeartbeat();
    }
  };

  if (windowObj) {
    windowObj.addEventListener('offline', handleOffline);
    windowObj.addEventListener('online', handleOnline);
    windowObj.addEventListener('pagehide', handlePageHide);
    windowObj.addEventListener('pageshow', handlePageShow);
  }
  if (documentObj) {
    documentObj.addEventListener('visibilitychange', handleVisibilityChange);
  }

  // Deferring one short task makes React StrictMode setup/cleanup replay idempotent.
  startTimer = setTimeout(() => {
    startTimer = null;
    void connect();
  }, strictModeDeferMs);

  return () => {
    const startedBeforeCleanup = startTimer === null;
    disposed = true;
    if (startTimer !== null) {
      clearTimeout(startTimer);
      startTimer = null;
    }
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    clearTimers();
    if (windowObj) {
      windowObj.removeEventListener('offline', handleOffline);
      windowObj.removeEventListener('online', handleOnline);
      windowObj.removeEventListener('pagehide', handlePageHide);
      windowObj.removeEventListener('pageshow', handlePageShow);
    }
    if (documentObj) {
      documentObj.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    unsubscribeRealtime();
    if (startedBeforeCleanup) {
      sendReleaseBeacon();
    }
    onMetrics({ liveNow: null, totalVisits: null });
  };
}
