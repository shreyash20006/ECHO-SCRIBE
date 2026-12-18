import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

const TOPIC = 'echo-connect:live-visitors';
const PAYLOAD = { active: true } as const;
const ENV_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const ENV_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

type PresenceCountListener = (count: number | null) => void;

function countValidVisitors(state: Record<string, unknown>): number {
  return Object.values(state).filter(entries =>
    Array.isArray(entries) && entries.some(entry =>
      Boolean(entry)
      && typeof entry === 'object'
      && Object.keys(entry).length === 1
      && (entry as { active?: unknown }).active === true,
    ),
  ).length;
}

export function startMentorshipPresence(onCount: PresenceCountListener): () => void {
  if (!ENV_URL || !ENV_KEY || ENV_KEY.includes('replace_with') || !globalThis.crypto?.randomUUID) {
    onCount(null);
    return () => undefined;
  }

  let disposed = false;
  let channel: RealtimeChannel | null = null;
  let client: SupabaseClient | null = null;
  let online = typeof navigator === 'undefined' || navigator.onLine;
  const tabId = globalThis.crypto.randomUUID();

  const connect = async () => {
    if (disposed || !online || channel) return;

    try {
      if (!client) {
        const { createClient } = await import('@supabase/supabase-js');
        if (disposed) return;
        client = createClient(ENV_URL, ENV_KEY, {
          auth: {
            autoRefreshToken: false,
            detectSessionInUrl: false,
            persistSession: false,
          },
          realtime: { params: { eventsPerSecond: 2 } },
        });
        const { error } = await client.auth.signInAnonymously();
        if (error) throw error;
      }
      if (disposed || !online || !client) return;

      let tracked = false;
      const presenceChannel = client.channel(TOPIC, {
        config: {
          private: true,
          presence: { key: tabId },
        },
      });
      channel = presenceChannel;

      presenceChannel.on('presence', { event: 'sync' }, () => {
        if (!disposed && tracked && online) {
          const state = presenceChannel.presenceState();
          if (countValidVisitors({ [tabId]: state[tabId] }) > 0) onCount(countValidVisitors(state));
          else onCount(null);
        }
      });

      presenceChannel.subscribe(async status => {
        if (disposed || channel !== presenceChannel) return;
        if (status === 'SUBSCRIBED') {
          const trackStatus = await presenceChannel.track(PAYLOAD);
          if (disposed || channel !== presenceChannel) return;
          if (trackStatus !== 'ok') {
            tracked = false;
            onCount(null);
            return;
          }
          tracked = true;
          const state = presenceChannel.presenceState();
          if (countValidVisitors({ [tabId]: state[tabId] }) > 0) onCount(countValidVisitors(state));
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          tracked = false;
          onCount(null);
        }
      });
    } catch {
      onCount(null);
    }
  };

  const handleOffline = () => {
    online = false;
    onCount(null);
    const oldChannel = channel;
    channel = null;
    if (oldChannel && client) void client.removeChannel(oldChannel);
  };
  const handleOnline = () => {
    online = true;
    void connect();
  };

  window.addEventListener('offline', handleOffline);
  window.addEventListener('online', handleOnline);
  void connect();

  return () => {
    disposed = true;
    onCount(null);
    window.removeEventListener('offline', handleOffline);
    window.removeEventListener('online', handleOnline);
    const oldChannel = channel;
    channel = null;
    if (oldChannel && client) {
      void oldChannel.untrack().catch(() => undefined).finally(() => {
        if (client) void client.removeChannel(oldChannel);
      });
    }
    if (client) void client.auth.signOut({ scope: 'local' });
  };
}
