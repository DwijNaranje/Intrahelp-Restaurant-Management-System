import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  isSchemaNotInitializedError,
  isSupabaseConfigured,
  requireSupabase,
  supabase,
} from '../lib/supabase.ts';
import type { Profile, RestaurantMember } from '../types.ts';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  memberships: RestaurantMember[];
  loading: boolean;
  isConfigured: boolean;
  schemaNeedsMigration: boolean;
  signIn: (email: string, password: string) => Promise<{
    profile: Profile | null;
    memberships: RestaurantMember[];
  }>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function loadIdentity(userId: string): Promise<{
  profile: Profile | null;
  memberships: RestaurantMember[];
  schemaMissing: boolean;
}> {
  if (!supabase) return { profile: null, memberships: [], schemaMissing: false };

  const { data: profData, error: profErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (profErr) {
    if (isSchemaNotInitializedError(profErr)) {
      return { profile: null, memberships: [], schemaMissing: true };
    }
    return { profile: null, memberships: [], schemaMissing: false };
  }

  const { data: memData } = await supabase
    .from('restaurant_members')
    .select('*, restaurant:restaurants(id, name, branch_name, slug)')
    .eq('user_id', userId)
    .eq('is_active', true);

  return {
    profile: (profData as Profile | null) ?? null,
    memberships: (memData as RestaurantMember[] | null) ?? [],
    schemaMissing: false,
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [memberships, setMemberships] = useState<RestaurantMember[]>([]);
  const [schemaNeedsMigration, setSchemaNeedsMigration] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);

  const syncSession = useCallback(async (nextSession: Session | null) => {
    if (nextSession?.user) {
      const idData = await loadIdentity(nextSession.user.id);
      setSchemaNeedsMigration(idData.schemaMissing);
      if (idData.profile && idData.profile.account_status !== 'active') {
        if (supabase) await supabase.auth.signOut();
        setSession(null);
        setUser(null);
        setProfile(null);
        setMemberships([]);
        setLoading(false);
        return;
      }
      setSession(nextSession);
      setUser(nextSession.user);
      setProfile(idData.profile);
      setMemberships(idData.memberships);
    } else {
      setSession(null);
      setUser(null);
      setProfile(null);
      setMemberships([]);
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
        if (mounted) void syncSession(data.session ?? null);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) void syncSession(nextSession);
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

    const idData = data.user
      ? await loadIdentity(data.user.id)
      : { profile: null, memberships: [], schemaMissing: false };
    setSchemaNeedsMigration(idData.schemaMissing);

    if (idData.schemaMissing) {
      throw new Error(
        'Signed in, but the Café Durga database migrations have not been executed yet. Run 001 through 004 in your Supabase SQL Editor first.'
      );
    }

    if (idData.profile && idData.profile.account_status !== 'active') {
      await client.auth.signOut();
      throw new Error(
        `Your account is currently ${idData.profile.account_status}. Please contact the restaurant owner or administrator.`
      );
    }

    setSession(data.session ?? null);
    setUser(data.user ?? null);
    setProfile(idData.profile);
    setMemberships(idData.memberships);
    return { profile: idData.profile, memberships: idData.memberships };
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const client = requireSupabase();
    const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined,
    });
    if (error) throw new Error(error.message || 'Failed to send reset link.');
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    const client = requireSupabase();
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message || 'Failed to update password.');
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    const idData = await loadIdentity(user.id);
    setSchemaNeedsMigration(idData.schemaMissing);
    setProfile(idData.profile);
    setMemberships(idData.memberships);
  }, [user]);

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
    setSession(null);
    setUser(null);
    setProfile(null);
    setMemberships([]);
    setSchemaNeedsMigration(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        memberships,
        loading,
        isConfigured: isSupabaseConfigured,
        schemaNeedsMigration,
        signIn,
        sendPasswordReset,
        updatePassword,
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
