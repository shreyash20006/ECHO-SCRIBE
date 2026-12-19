import { supabase } from './supabase';
import {
  DEFAULT_HEARTBEAT_MS,
  startMentorshipPresenceCore,
  type MentorshipMetrics,
} from './mentorshipPresenceCore.js';

export type { MentorshipMetrics };

export function startMentorshipPresence(
  onMetrics: (metrics: MentorshipMetrics) => void,
  visitId: string,
  tabId: string,
): () => void {
  const configuredHeartbeat = Number(import.meta.env.VITE_ECHO_CONNECT_HEARTBEAT_MS || DEFAULT_HEARTBEAT_MS);
  return startMentorshipPresenceCore({
    onMetrics,
    visitId,
    tabId,
    supabaseUrl: String(import.meta.env.VITE_SUPABASE_URL || ''),
    supabaseKey: String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || ''),
    realtimeClient: supabase,
    heartbeatMs: Number.isFinite(configuredHeartbeat) && configuredHeartbeat >= 5000
      ? configuredHeartbeat
      : DEFAULT_HEARTBEAT_MS,
  });
}
