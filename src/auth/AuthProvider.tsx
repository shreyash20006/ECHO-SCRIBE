import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { ensureUserProfile } from '../lib/profileBootstrap';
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
  const [rolesLoading, setRolesLoading] = useState(false);
  const [sessionNotice, setSessionNotice] = useState('');
  const mountedRef = useRef(true);
  const roleEpochRef = useRef(0);
  const rolesLoadedForUserRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clearSessionNotice = useCallback(() => setSessionNotice(''), []);

  const refreshRoles = useCallback(async (targetUserId?: string) => {
    const epoch = ++roleEpochRef.current;
    if (!supabase) {
      rolesLoadedForUserRef.current = null;
      if (mountedRef.current) {
        setRoles([]);
        setRolesLoading(false);
      }
      return;
    }

    let activeUserId = targetUserId ?? null;
    if (!activeUserId) {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (!mountedRef.current || roleEpochRef.current !== epoch) return;
      if (sessionError || !sessionData.session?.user) {
        rolesLoadedForUserRef.current = null;
        setRoles([]);
        setRolesLoading(false);
        return;
      }
      activeUserId = sessionData.session.user.id;
    }

    if (rolesLoadedForUserRef.current !== activeUserId && mountedRef.current) {
      setRolesLoading(true);
    }

    let queryResult = await supabase.from('current_user_roles').select('role');
    if (queryResult.error && mountedRef.current && roleEpochRef.current === epoch) {
      // Newly signed-in sessions can briefly race PostgREST auth headers; retry once before falling back.
      await new Promise(resolve => window.setTimeout(resolve, 250));
      if (!mountedRef.current || roleEpochRef.current !== epoch) return;
      queryResult = await supabase.from('current_user_roles').select('role');
    }

    if (!mountedRef.current || roleEpochRef.current !== epoch) return;

    const { data: currentSessionData } = await supabase.auth.getSession();
    if (!mountedRef.current || roleEpochRef.current !== epoch) return;
    if (currentSessionData.session?.user?.id !== activeUserId) {
      setRolesLoading(false);
      return;
    }

    if (queryResult.error) {
      if (rolesLoadedForUserRef.current !== activeUserId) {
        setRoles([]);
      }
    } else {
      rolesLoadedForUserRef.current = activeUserId;
      setRoles((queryResult.data ?? []).map(row => row.role));
    }
    setRolesLoading(false);
  }, []);

  const refreshSession = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      roleEpochRef.current += 1;
      rolesLoadedForUserRef.current = null;
      setSession(null);
      setRoles([]);
      setRolesLoading(false);
      setSessionNotice('Your session expired or could not be verified. Please sign in again.');
      return;
    }
    setSession(data.session);
    if (data.session) {
      setSessionNotice('');
      await refreshRoles(data.session.user.id);
    } else {
      roleEpochRef.current += 1;
      rolesLoadedForUserRef.current = null;
      setRoles([]);
      setRolesLoading(false);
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
      if (event === 'SIGNED_IN' && typeof window !== 'undefined') {
        try {
          window.sessionStorage.setItem('echo-scribe-auth-welcome', '1');
        } catch {
          // Session storage can be unavailable in restricted browser contexts.
        }
      }
      setSession(next);
      if (!next) {
        roleEpochRef.current += 1;
        rolesLoadedForUserRef.current = null;
        setRoles([]);
        setRolesLoading(false);
        setLoading(false);
        if (event === 'SIGNED_OUT') {
          void clearAllNativeAuthStorage();
          purgeLegacyWebViewAuthTokens();
        }
        if (hadSession && event === 'SIGNED_OUT') {
          setSessionNotice('Signed out safely.');
        }
        hadSession = false;
        return;
      }
      hadSession = true;
      setSessionNotice('');
      const needsBlockingRoleHydration = rolesLoadedForUserRef.current !== next.user.id;
      if (needsBlockingRoleHydration) {
        // Hold combined `loading` true until roles resolve so Admin/Writer/Runner routes never fail on first login.
        setRoles([]);
        setRolesLoading(true);
      }
      setLoading(false);
      window.setTimeout(() => {
        if (active) {
          void refreshRoles(next.user.id);
          void ensureUserProfile(supabase, next.user);
        }
      }, 0);
    });

    void supabase.auth.getSession().then(async ({ data, error }) => {
      if (!active) return;
      if (!authEventReceived) setSession(error ? null : data.session);
      if (!error && data.session) {
        hadSession = true;
        void ensureUserProfile(supabase, data.session.user);
        if (!authEventReceived || rolesLoadedForUserRef.current !== data.session.user.id) {
          await refreshRoles(data.session.user.id);
        }
      } else if (!authEventReceived) {
        rolesLoadedForUserRef.current = null;
        setRoles([]);
        setRolesLoading(false);
      }
      if (active) setLoading(false);
    }).catch(() => {
      if (active) {
        rolesLoadedForUserRef.current = null;
        setSession(null);
        setRoles([]);
        setRolesLoading(false);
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
        void refreshRoles(userId);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'delivery_partner_applications', filter: `user_id=eq.${userId}` }, () => {
        void refreshRoles(userId);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'writer_applications', filter: `user_id=eq.${userId}` }, () => {
        void refreshRoles(userId);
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
        loading: loading || rolesLoading,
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
