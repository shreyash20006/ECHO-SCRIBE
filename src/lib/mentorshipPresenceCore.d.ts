import type { SupabaseClient } from '@supabase/supabase-js';

export interface MentorshipMetrics {
  liveNow: number | null;
  totalVisits: number | null;
}

export type MetricsListener = (metrics: MentorshipMetrics) => void;

export interface StartMentorshipPresenceOptions {
  onMetrics: MetricsListener;
  visitId: string;
  tabId: string;
  supabaseUrl?: string;
  supabaseKey?: string;
  realtimeClient?: SupabaseClient | null;
  fetchImpl?: typeof fetch | null;
  navigatorObj?: Navigator | null;
  windowObj?: Window | null;
  documentObj?: Document | null;
  heartbeatMs?: number;
  totalRefreshMs?: number;
  strictModeDeferMs?: number;
}

export const ECHO_CONNECT_PAGE_KEY: string;
export const DEFAULT_HEARTBEAT_MS: number;
export const DEFAULT_TOTAL_REFRESH_MS: number;

export function asCount(value: unknown): number | null;
export function isValidUuid(value: unknown): boolean;
export function resolveEchoConnectUrl(supabaseUrl: string): string;
export function startMentorshipPresenceCore(options: StartMentorshipPresenceOptions): () => void;
