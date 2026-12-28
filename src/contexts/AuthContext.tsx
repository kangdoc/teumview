import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { Clinic } from '../types/database';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  clinic: Clinic | null;
  isAdmin: boolean;
  loading: boolean;
  clinicLoading: boolean;
  refreshClinic: () => Promise<Clinic | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [clinicLoading, setClinicLoading] = useState(false);

  const loadRoleAndClinic = useCallback(async (userId: string): Promise<Clinic | null> => {
    if (!supabase) return null;
    setClinicLoading(true);
    try {
      const [adminRes, clinicRes] = await Promise.all([
        supabase.from('admins').select('user_id').eq('user_id', userId).maybeSingle(),
        supabase.from('clinics').select('*').eq('owner_id', userId).maybeSingle(),
      ]);

      setIsAdmin(Boolean(adminRes.data));
      const fetchedClinic = (clinicRes.data as Clinic | null) ?? null;
      setClinic(fetchedClinic);
      return fetchedClinic;
    } finally {
      setClinicLoading(false);
    }
  }, []);

  const refreshClinic = useCallback(async (): Promise<Clinic | null> => {
    if (!session?.user) {
      setClinic(null);
      return null;
    }
    return loadRoleAndClinic(session.user.id);
  }, [session, loadRoleAndClinic]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      if (data.session?.user) {
        await loadRoleAndClinic(data.session.user.id);
      } else {
        setClinic(null);
        setIsAdmin(false);
      }
      if (mounted) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      if (nextSession?.user) {
        // 비동기 호출을 안전하게 분리
        void loadRoleAndClinic(nextSession.user.id);
      } else {
        setClinic(null);
        setIsAdmin(false);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadRoleAndClinic]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setClinic(null);
    setIsAdmin(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        clinic,
        isAdmin,
        loading,
        clinicLoading,
        refreshClinic,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth는 AuthProvider 안에서만 사용할 수 있습니다.');
  }
  return ctx;
}
