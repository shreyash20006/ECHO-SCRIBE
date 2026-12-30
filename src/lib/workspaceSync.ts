/**
 * Generates a unique Realtime channel topic per effect mount so React StrictMode,
 * rapid route transitions, or overlapping header shells can never reuse a channel
 * that has already called `.subscribe()`.
 */
export function createRealtimeTopic(prefix: string): string {
  const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${nonce}`;
}

/**
 * Coalesces bursts of Realtime database events into a single refresh call and
 * suspends periodic polling whenever the browser tab or WebView is backgrounded.
 */
export function startCoalescedWorkspaceSync({
  onSync,
  pollIntervalMs = 30_000,
  debounceMs = 350,
}: {
  onSync: () => void;
  pollIntervalMs?: number;
  debounceMs?: number;
}) {
  let debounceTimer: number | null = null;
  let lastRunAt = 0;

  const schedule = (delayMs = debounceMs) => {
    if (typeof window === 'undefined') return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      lastRunAt = Date.now();
      onSync();
    }, delayMs);
  };

  const pollId =
    typeof window !== 'undefined'
      ? window.setInterval(() => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          if (Date.now() - lastRunAt < 2_500) return;
          lastRunAt = Date.now();
          onSync();
        }, pollIntervalMs)
      : 0;

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      if (Date.now() - lastRunAt >= 4_000) {
        schedule(150);
      }
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  return {
    schedule,
    cleanup() {
      if (typeof window !== 'undefined') {
        if (debounceTimer !== null) window.clearTimeout(debounceTimer);
        if (pollId) window.clearInterval(pollId);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    },
  };
}
