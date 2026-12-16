import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { clearAllNativeAuthStorage, purgeLegacyWebViewAuthTokens } from '../lib/supabaseStorage';

type AuthState = {
  session: Session | null;
  user: User | null;
  roles: string[];
  loading: boolean;
  sessionNotice: string;
  clearSessionNotice: () => void;
  refreshRoles: () => Promise<void>;
  refreshSession: () => Promise<void>;
};

const AuthContext = createContext<AuthState>({
  session: null,
  user: null,
  roles: [],
  loading: true,
  sessionNotice: '',
  clearSessionNotice: () => {},
  refreshRoles: async () => {},
  refreshSession: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState('');

  const clearSessionNotice = useCallback(() => setSessionNotice(''), []);

  const refreshRoles = useCallback(async () => {
    if (!supabase) { setRoles([]); return; }
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) { setRoles([]); return; }
    const { data, error } = await supabase.from('current_user_roles').select('role');
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    if (currentUser?.id !== user.id) return;
    setRoles(error ? [] : (data ?? []).map(row => row.role));
  }, []);

  const refreshSession = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      setSession(null);
      setRoles([]);
      setSessionNotice('Your session expired or could not be verified. Please sign in again.');
      return;
    }
    setSession(data.session);
    if (data.session) {
      setSessionNotice('');
      await refreshRoles();
    } else {
      setRoles([]);
    }
  }, [refreshRoles]);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    let active = true;
    let authEventReceived = false;
    let hadSession = false;

    purgeLegacyWebViewAuthTokens();

    const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
      authEventReceived = true;
      if (!active) return;
      setSession(next);
      if (!next) {
        setRoles([]);
        setLoading(false);
        void clearAllNativeAuthStorage();
        purgeLegacyWebViewAuthTokens();
        if (hadSession && event === 'SIGNED_OUT') {
          setSessionNotice('Signed out safely.');
        }
        hadSession = false;
        return;
      }
      hadSession = true;
      setSessionNotice('');
      setLoading(false);
      window.setTimeout(() => { if (active) void refreshRoles(); }, 0);
    });

    void supabase.auth.getSession().then(async ({ data, error }) => {
      if (!active) return;
      if (!authEventReceived) setSession(error ? null : data.session);
      if (!error && data.session) {
        hadSession = true;
        await refreshRoles();
      } else {
        setRoles([]);
      }
      if (active) setLoading(false);
    }).catch(() => {
      if (active) {
        setSession(null);
        setRoles([]);
        setLoading(false);
      }
    });

    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [refreshRoles]);

  const userId = session?.user?.id ?? null;
  useEffect(() => {
    if (!supabase || !userId) return;
    const client = supabase;
    const channel = client
      .channel(`auth-role-sync-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'application_review_events', filter: `user_id=eq.${userId}` }, () => {
        void refreshRoles();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'delivery_partner_applications', filter: `user_id=eq.${userId}` }, () => {
        void refreshRoles();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'writer_applications', filter: `user_id=eq.${userId}` }, () => {
        void refreshRoles();
      })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [userId, refreshRoles]);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        roles,
        loading,
        sessionNotice,
        clearSessionNotice,
        refreshRoles,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
