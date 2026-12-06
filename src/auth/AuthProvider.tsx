import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

type AuthState = { session: Session | null; user: User | null; roles: string[]; loading: boolean; refreshRoles: () => Promise<void> };
const AuthContext = createContext<AuthState>({ session: null, user: null, roles: [], loading: true, refreshRoles: async () => {} });
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const refreshRoles = async () => {
    if (!supabase) { setRoles([]); return; }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setRoles([]); return; }
    const { data } = await supabase.from('current_user_roles').select('role');
    setRoles((data ?? []).map(row => row.role));
  };
  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getSession().then(async ({ data }) => { setSession(data.session); if (data.session) await refreshRoles(); setLoading(false); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (next) window.setTimeout(() => void refreshRoles(), 0); else setRoles([]);
    });
    return () => listener.subscription.unsubscribe();
  }, []);
  return <AuthContext.Provider value={{ session, user: session?.user ?? null, roles, loading, refreshRoles }}>{children}</AuthContext.Provider>;
}
