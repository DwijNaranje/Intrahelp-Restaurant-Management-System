import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, requireSupabase, supabase } from '../lib/supabase.ts';
import type { Profile } from '../types.ts';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<{ profile: Profile | null }>;
  signUp: (params: {
    email: string;
    password: string;
    fullName: string;
    phone: string;
  }) => Promise<{ requiresEmailConfirmation: boolean; profile: Profile | null }>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  updateOwnProfile: (updates: { full_name: string; phone: string }) => Promise<Profile>;
  refreshProfile: () => Promise<Profile | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function loadProfileRow(userId: string): Promise<Profile | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    console.error('Failed to fetch user profile:', error.message);
    return null;
  }
  return (data as Profile | null) ?? null;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);

  const syncSession = useCallback(async (nextSession: Session | null) => {
    setSession(nextSession);
    setUser(nextSession?.user ?? null);
    if (nextSession?.user) {
      const p = await loadProfileRow(nextSession.user.id);
      setProfile(p);
    } else {
      setProfile(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted) {
          void syncSession(data.session ?? null);
        }
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) {
        void syncSession(nextSession);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [syncSession]);

  const signIn = useCallback(async (email: string, password: string) => {
    const client = requireSupabase();
    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) {
      throw new Error(error.message || 'Invalid email or password.');
    }
    const loadedProfile = data.user ? await loadProfileRow(data.user.id) : null;
    if (loadedProfile && loadedProfile.account_status !== 'active') {
      await client.auth.signOut();
      throw new Error(
        `Your account is currently ${loadedProfile.account_status}. Please contact Intrahelp support.`
      );
    }
    setSession(data.session ?? null);
    setUser(data.user ?? null);
    setProfile(loadedProfile);
    return { profile: loadedProfile };
  }, []);

  const signUp = useCallback(
    async (params: { email: string; password: string; fullName: string; phone: string }) => {
      const client = requireSupabase();
      const { data, error } = await client.auth.signUp({
        email: params.email.trim().toLowerCase(),
        password: params.password,
        options: {
          data: {
            full_name: params.fullName.trim(),
            phone: params.phone.trim(),
          },
          emailRedirectTo:
            typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined,
        },
      });
      if (error) {
        throw new Error(error.message || 'Could not create your account.');
      }

      if (!data.session) {
        return { requiresEmailConfirmation: true, profile: null };
      }

      // Profile is created automatically via the handle_new_user database trigger
      let loadedProfile = data.user ? await loadProfileRow(data.user.id) : null;
      if (!loadedProfile && data.user) {
        await new Promise((r) => setTimeout(r, 350));
        loadedProfile = await loadProfileRow(data.user.id);
      }

      setSession(data.session);
      setUser(data.user ?? null);
      setProfile(loadedProfile);
      return { requiresEmailConfirmation: false, profile: loadedProfile };
    },
    []
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    const client = requireSupabase();
    const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined,
    });
    if (error) {
      throw new Error(error.message || 'Failed to send password reset email.');
    }
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    const client = requireSupabase();
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(error.message || 'Failed to update password.');
    }
  }, []);

  const updateOwnProfile = useCallback(
    async (updates: { full_name: string; phone: string }): Promise<Profile> => {
      const client = requireSupabase();
      if (!user) throw new Error('You must be signed in to update your profile.');
      const { data, error } = await client
        .from('profiles')
        .update({
          full_name: updates.full_name.trim(),
          phone: updates.phone.trim(),
        })
        .eq('id', user.id)
        .select('*')
        .single();
      if (error || !data) {
        throw new Error(error?.message || 'Failed to update profile.');
      }
      const nextProfile = data as Profile;
      setProfile(nextProfile);
      return nextProfile;
    },
    [user]
  );

  const refreshProfile = useCallback(async () => {
    if (!user) return null;
    const next = await loadProfileRow(user.id);
    setProfile(next);
    return next;
  }, [user]);

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
    setUser(null);
    setProfile(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        loading,
        isConfigured: isSupabaseConfigured,
        signIn,
        signUp,
        sendPasswordReset,
        updatePassword,
        updateOwnProfile,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
