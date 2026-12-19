import React, { createContext, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { BusinessSettings, Profile } from '@/types/database';
import { fetchBusinessSettings } from '@/services/api';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  profileMissing: boolean;
  settings: BusinessSettings | null;
  loading: boolean;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUpOwner: (email: string, password: string, fullName: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileMissing, setProfileMissing] = useState(false);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfileAndSettings = async (uid: string) => {
    if (!supabase) return;
    let resolvedProfile: Profile | null = null;

    const { data: prof } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', uid)
      .maybeSingle();

    if (prof) {
      resolvedProfile = prof as Profile;
    } else {
      // Attempt self-healing profile bootstrap if RPC 005_fix_rls_grants_and_bootstrap.sql is installed
      const { data: ensured } = await supabase.rpc('ensure_user_profile');
      if (ensured) {
        resolvedProfile = ensured as Profile;
      }
    }

    if (resolvedProfile) {
      setProfile(resolvedProfile);
      setProfileMissing(false);
    } else {
      setProfile(null);
      setProfileMissing(true);
    }

    try {
      const s = await fetchBusinessSettings();
      setSettings(s);
    } catch {
      // Settings table may not be seeded yet
    }
  };

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user) {
        loadProfileAndSettings(data.session.user.id).finally(() => setLoading(false));
      } else {
        setLoading(false);
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        void loadProfileAndSettings(nextSession.user.id);
      } else {
        setProfile(null);
        setProfileMissing(false);
        setSettings(null);
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  };

  const signUpOwner = async (email: string, password: string, fullName: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName, role: 'owner' } },
    });
    if (error) throw error;

    // Sign in immediately when no session is returned (e.g. auto-confirmed by DB trigger)
    if (!data.session) {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) {
        if (signInError.message.toLowerCase().includes('email not confirmed')) {
          throw new Error(
            'Owner account created, but Supabase still requires email confirmation. Disable "Confirm email" in Supabase Auth settings or run migration 004_auto_confirm_owner.sql.'
          );
        }
        throw signInError;
      }
    }
  };

  const sendPasswordReset = async (email: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`,
    });
    if (error) throw error;
  };

  const signOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setProfile(null);
    setProfileMissing(false);
    setSettings(null);
  };

  const refreshSettings = async () => {
    if (!isSupabaseConfigured) return;
    const s = await fetchBusinessSettings();
    setSettings(s);
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        profileMissing,
        settings,
        loading,
        isConfigured: isSupabaseConfigured,
        signIn,
        signUpOwner,
        sendPasswordReset,
        signOut,
        refreshSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
