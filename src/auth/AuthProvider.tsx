import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

type AuthState = { session: Session | null; user: User | null; roles: string[]; loading: boolean; refreshRoles: () => Promise<void> };
const AuthContext = createContext<AuthState>({ session: null, user: null, roles: [], loading: true, refreshRoles: async () => {} });
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const refreshRoles = useCallback(async () => {
    if (!supabase) { setRoles([]); return; }
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) { setRoles([]); return; }
    const { data, error } = await supabase.from('current_user_roles').select('role');
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    if (currentUser?.id !== user.id) return;
    setRoles(error ? [] : (data ?? []).map(row => row.role));
  }, []);
  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    let active = true;
    let authEventReceived = false;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      authEventReceived = true;
      if (!active) return;
      setSession(next);
      if (!next) { setRoles([]); setLoading(false); return; }
      setLoading(false);
      window.setTimeout(() => { if (active) void refreshRoles(); }, 0);
    });
    void supabase.auth.getSession().then(async ({ data, error }) => {
      if (!active) return;
      if (!authEventReceived) setSession(error ? null : data.session);
      if (!error && data.session) await refreshRoles();
      else if (error || !data.session) setRoles([]);
      if (active) setLoading(false);
    }).catch(() => { if (active) { setSession(null); setRoles([]); setLoading(false); } });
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

  return <AuthContext.Provider value={{ session, user: session?.user ?? null, roles, loading, refreshRoles }}>{children}</AuthContext.Provider>;
}
