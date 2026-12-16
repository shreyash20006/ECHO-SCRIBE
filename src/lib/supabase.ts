import { Capacitor } from '@capacitor/core';
import { createClient } from '@supabase/supabase-js';
import { supabaseAuthStorage } from './supabaseStorage';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const isSupabaseReady = Boolean(url && key && !key.includes('your-'));

const isNative = (() => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
})();

const AUTH_REQUEST_TIMEOUT_MS = 20000;

function createAuthTimeoutFetch(): typeof fetch {
  return async (input, init) => {
    const requestUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    // Only enforce a hard AbortController timeout on Supabase Auth endpoints so
    // long-running storage uploads remain unaffected while stalled GoTrue/SMTP calls abort cleanly.
    if (!requestUrl.includes('/auth/v1/') || typeof AbortController === 'undefined') {
      return fetch(input, init);
    }

    const controller = new AbortController();
    const upstreamSignal = init?.signal;
    if (upstreamSignal) {
      if (upstreamSignal.aborted) {
        controller.abort();
      } else {
        upstreamSignal.addEventListener('abort', () => controller.abort(), { once: true });
      }
    }

    const timer = globalThis.setTimeout(() => controller.abort(), AUTH_REQUEST_TIMEOUT_MS);
    try {
      return await fetch(input, { ...init, signal: controller.signal });
    } finally {
      globalThis.clearTimeout(timer);
    }
  };
}

export const supabase = isSupabaseReady
  ? createClient(url!, key!, {
      global: {
        fetch: createAuthTimeoutFetch(),
      },
      auth: {
        storage: supabaseAuthStorage,
        flowType: 'pkce',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: !isNative,
      },
    })
  : null;
