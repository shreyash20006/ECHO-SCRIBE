import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { supabase } from './supabase';

export const NATIVE_OAUTH_REDIRECT = 'shop.echoscribe.app://auth-callback';

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

export async function startGoogleOAuth(nextPath: string): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error('Sign-in is temporarily unavailable. Please try again later.') };

  if (!isNativeApp()) {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${location.origin}${nextPath}` },
    });
    return { error: error ? new Error(error.message) : null };
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: NATIVE_OAUTH_REDIRECT,
      skipBrowserRedirect: true,
    },
  });
  if (error) return { error: new Error(error.message) };
  if (data?.url) {
    await Browser.open({ url: data.url });
  }
  return { error: null };
}

export function initNativeAppListeners(navigate: (to: string) => void): () => void {
  if (!isNativeApp()) return () => {};

  const handles: Array<Promise<{ remove: () => Promise<void> }>> = [];

  handles.push(
    CapApp.addListener('appUrlOpen', async ({ url }) => {
      if (!url || !url.startsWith(NATIVE_OAUTH_REDIRECT) || !supabase) return;
      try {
        await Browser.close();
      } catch {
        // Browser may already be closed.
      }
      try {
        const parsed = new URL(url);
        const code = parsed.searchParams.get('code');
        if (code) {
          await supabase.auth.exchangeCodeForSession(code);
          navigate('/app');
          return;
        }
        const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
        const accessToken = hashParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token');
        if (accessToken && refreshToken) {
          await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          navigate('/app');
        }
      } catch {
        navigate('/login');
      }
    }),
  );

  handles.push(
    CapApp.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) {
        window.history.back();
      } else {
        void CapApp.exitApp();
      }
    }),
  );

  return () => {
    for (const h of handles) {
      void h.then(listener => listener.remove());
    }
  };
}
