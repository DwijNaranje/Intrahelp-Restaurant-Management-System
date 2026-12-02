import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import {
  classifyAuthSignInError,
  fetchAndValidateIdentity,
  resolveDashboardRoute,
  validatePortalRoleAccess,
  type DashboardRoute,
  type IdentityError,
  type IdentityQueryClient,
  type RoleLoginRoute,
} from '../lib/authRouting.ts';
import { invokeManagerUsernameLogin } from '../lib/dataService.ts';
import { isSupabaseConfigured, requireSupabase, supabase } from '../lib/supabase.ts';
import { CAFE_DURGA_SLUG, type Profile, type RestaurantMember, type UserRole } from '../types.ts';

export interface SignInResult {
  profile: Profile;
  memberships: RestaurantMember[];
  route: DashboardRoute;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  memberships: RestaurantMember[];
  loading: boolean;
  isConfigured: boolean;
  schemaNeedsMigration: boolean;
  authError: IdentityError | null;
  clearAuthError: () => void;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signInForRole: (
    email: string,
    password: string,
    expectedRole: 'super_admin' | 'owner'
  ) => Promise<SignInResult>;
  signInManagerWithUsername: (username: string, password: string) => Promise<SignInResult>;
  sendPasswordReset: (email: string, redirectPath?: RoleLoginRoute) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function createSupabaseIdentityClient(client: SupabaseClient): IdentityQueryClient {
  return {
    async fetchProfileById(userId: string) {
      const { data, error } = await client
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      return { data: (data as Profile | null) ?? null, error };
    },
    async fetchActiveMemberships(userId: string) {
      const { data, error } = await client
        .from('restaurant_members')
        .select('*, restaurant:restaurants(id, name, branch_name, slug)')
        .eq('user_id', userId)
        .eq('is_active', true);
      return { data: (data as RestaurantMember[] | null) ?? null, error };
    },
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [memberships, setMemberships] = useState<RestaurantMember[]>([]);
  const [schemaNeedsMigration, setSchemaNeedsMigration] = useState<boolean>(false);
  const [authError, setAuthError] = useState<IdentityError | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);

  // Monotonic sequence counter prevents stale async callbacks from overwriting newer auth state.
  const syncSeqRef = useRef<number>(0);
  const signingInRef = useRef<boolean>(false);
  const scheduledTimerRef = useRef<number | null>(null);

  const clearScheduledSync = useCallback(() => {
    if (scheduledTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(scheduledTimerRef.current);
      scheduledTimerRef.current = null;
    }
  }, []);

  const clearIdentityState = useCallback((preserveError = false) => {
    setSession(null);
    setUser(null);
    setProfile(null);
    setMemberships([]);
    if (!preserveError) {
      setAuthError(null);
      setSchemaNeedsMigration(false);
    }
  }, []);

  const syncSession = useCallback(
    async (nextSession: Session | null) => {
      const seq = ++syncSeqRef.current;

      if (!nextSession?.user || !supabase) {
        clearIdentityState(false);
        setLoading(false);
        return;
      }

      try {
        const idClient = createSupabaseIdentityClient(supabase);
        const result = await fetchAndValidateIdentity(idClient, {
          id: nextSession.user.id,
          email: nextSession.user.email,
        });

        if (seq !== syncSeqRef.current) return;

        setSchemaNeedsMigration(result.schemaMissing);

        if (!result.ok || !result.profile) {
          if (result.error?.code === 'inactive_account') {
            await supabase.auth.signOut().catch(() => {});
          }
          if (seq !== syncSeqRef.current) return;
          clearIdentityState(true);
          setAuthError(result.error);
          return;
        }

        const routeRes = resolveDashboardRoute(result.profile, result.memberships);
        if (!routeRes.ok) {
          clearIdentityState(true);
          setAuthError(routeRes.error);
          return;
        }

        setSession(nextSession);
        setUser(nextSession.user);
        setProfile(result.profile);
        setMemberships(result.memberships);
        setAuthError(null);
      } catch (err) {
        if (seq !== syncSeqRef.current) return;
        clearIdentityState(true);
        setAuthError({
          code: 'unknown_error',
          message:
            err instanceof Error
              ? err.message
              : 'Unexpected error while synchronizing user profile.',
        });
      } finally {
        if (seq === syncSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [clearIdentityState]
  );

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error) {
          setAuthError(classifyAuthSignInError(error));
          setLoading(false);
          return;
        }
        void syncSession(data.session ?? null);
      })
      .catch((err) => {
        if (!mounted) return;
        setAuthError({
          code: 'unknown_error',
          message: err instanceof Error ? err.message : 'Unable to check current session.',
        });
        setLoading(false);
      });

    // Defer async Supabase DB queries outside the onAuthStateChange callback via setTimeout(0)
    // to prevent Supabase JS v2 auth storage lock deadlocks.
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;

      if (event === 'SIGNED_OUT') {
        clearScheduledSync();
        syncSeqRef.current += 1;
        clearIdentityState(false);
        setLoading(false);
        return;
      }

      if (signingInRef.current) {
        return;
      }

      clearScheduledSync();
      if (typeof window !== 'undefined') {
        scheduledTimerRef.current = window.setTimeout(() => {
          scheduledTimerRef.current = null;
          if (mounted && !signingInRef.current) {
            void syncSession(nextSession);
          }
        }, 0);
      } else {
        void syncSession(nextSession);
      }
    });

    return () => {
      mounted = false;
      clearScheduledSync();
      listener.subscription.unsubscribe();
    };
  }, [syncSession, clearIdentityState, clearScheduledSync]);

  const finishAuthenticatedSession = useCallback(
    async (
      client: SupabaseClient,
      activeSession: Session,
      activeUser: User,
      seq: number,
      expectedRole?: UserRole
    ): Promise<SignInResult> => {
      const idClient = createSupabaseIdentityClient(client);
      const result = await fetchAndValidateIdentity(idClient, {
        id: activeUser.id,
        email: activeUser.email,
      });

      setSchemaNeedsMigration(result.schemaMissing);

      if (!result.ok || !result.profile) {
        await client.auth.signOut().catch(() => {});
        clearIdentityState(true);
        const errObj: IdentityError = result.error ?? {
          code: 'missing_profile',
          message: 'Authenticated user does not have a valid public.profiles row.',
        };
        setAuthError(errObj);
        throw new Error(errObj.message);
      }

      let cafeDurgaOwnerId: string | null | undefined = undefined;
      if (expectedRole === 'owner') {
        const { data: restRow } = await client
          .from('restaurants')
          .select('owner_id')
          .eq('slug', CAFE_DURGA_SLUG)
          .maybeSingle();
        cafeDurgaOwnerId = (restRow as { owner_id?: string | null } | null)?.owner_id ?? null;
      }

      const routeRes = expectedRole
        ? validatePortalRoleAccess(
            expectedRole,
            result.profile,
            result.memberships,
            cafeDurgaOwnerId
          )
        : resolveDashboardRoute(result.profile, result.memberships);

      if (!routeRes.ok) {
        await client.auth.signOut().catch(() => {});
        clearIdentityState(true);
        setAuthError(routeRes.error);
        throw new Error(routeRes.error.message);
      }

      if (seq === syncSeqRef.current) {
        setSession(activeSession);
        setUser(activeUser);
        setProfile(result.profile);
        setMemberships(result.memberships);
        setAuthError(null);
        setLoading(false);
      }

      return {
        profile: result.profile,
        memberships: result.memberships,
        route: routeRes.route,
      };
    },
    [clearIdentityState]
  );

  const performEmailSignIn = useCallback(
    async (email: string, password: string, expectedRole?: UserRole): Promise<SignInResult> => {
      if (!isSupabaseConfigured) {
        const envErr: IdentityError = {
          code: 'missing_env',
          message:
            'Supabase environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) are missing.',
        };
        setAuthError(envErr);
        throw new Error(envErr.message);
      }

      const client = requireSupabase();
      clearScheduledSync();
      signingInRef.current = true;
      const seq = ++syncSeqRef.current;
      setAuthError(null);

      try {
        const { data, error } = await client.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });

        if (error) {
          const classified = classifyAuthSignInError(error);
          setAuthError(classified);
          throw new Error(classified.message);
        }

        if (!data.user || !data.session) {
          const noSessionErr: IdentityError = {
            code: 'unknown_error',
            message: 'Supabase Authentication did not return an active user session.',
          };
          setAuthError(noSessionErr);
          throw new Error(noSessionErr.message);
        }

        return await finishAuthenticatedSession(client, data.session, data.user, seq, expectedRole);
      } finally {
        signingInRef.current = false;
      }
    },
    [clearScheduledSync, finishAuthenticatedSession]
  );

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> =>
      performEmailSignIn(email, password),
    [performEmailSignIn]
  );

  const signInForRole = useCallback(
    async (
      email: string,
      password: string,
      expectedRole: 'super_admin' | 'owner'
    ): Promise<SignInResult> => performEmailSignIn(email, password, expectedRole),
    [performEmailSignIn]
  );

  const signInManagerWithUsername = useCallback(
    async (username: string, password: string): Promise<SignInResult> => {
      if (!isSupabaseConfigured) {
        const envErr: IdentityError = {
          code: 'missing_env',
          message:
            'Supabase environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) are missing.',
        };
        setAuthError(envErr);
        throw new Error(envErr.message);
      }

      const client = requireSupabase();
      clearScheduledSync();
      signingInRef.current = true;
      const seq = ++syncSeqRef.current;
      setAuthError(null);

      try {
        const tokens = await invokeManagerUsernameLogin({ username, password });
        const { data, error } = await client.auth.setSession({
          access_token: tokens.access_token,
          refresh_token: tokens.refresh_token,
        });

        if (error || !data.session || !data.user) {
          const errObj: IdentityError = {
            code: 'invalid_credentials',
            message: error?.message || 'Unable to establish manager session.',
          };
          setAuthError(errObj);
          throw new Error(errObj.message);
        }

        return await finishAuthenticatedSession(client, data.session, data.user, seq, 'manager');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid manager username or password.';
        setAuthError({ code: 'invalid_credentials', message: msg });
        throw err instanceof Error ? err : new Error(msg);
      } finally {
        signingInRef.current = false;
      }
    },
    [clearScheduledSync, finishAuthenticatedSession]
  );

  const sendPasswordReset = useCallback(
    async (email: string, redirectPath: RoleLoginRoute = '/owner-login') => {
      const client = requireSupabase();
      const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo:
          typeof window !== 'undefined' ? `${window.location.origin}${redirectPath}` : undefined,
      });
      if (error) throw new Error(error.message || 'Failed to send reset link.');
    },
    []
  );

  const updatePassword = useCallback(async (newPassword: string) => {
    const client = requireSupabase();
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message || 'Failed to update password.');
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!user || !supabase) return;
    const idClient = createSupabaseIdentityClient(supabase);
    const result = await fetchAndValidateIdentity(idClient, {
      id: user.id,
      email: user.email,
    });
    setSchemaNeedsMigration(result.schemaMissing);
    if (!result.ok || !result.profile) {
      setAuthError(result.error);
      if (result.error?.code === 'inactive_account') {
        await supabase.auth.signOut().catch(() => {});
        clearIdentityState(true);
      }
      return;
    }
    setProfile(result.profile);
    setMemberships(result.memberships);
    setAuthError(null);
  }, [user, clearIdentityState]);

  const signOut = useCallback(async () => {
    clearScheduledSync();
    syncSeqRef.current += 1;
    if (supabase) await supabase.auth.signOut();
    clearIdentityState(false);
    setLoading(false);
  }, [clearIdentityState, clearScheduledSync]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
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
        authError,
        clearAuthError,
        signIn,
        signInForRole,
        signInManagerWithUsername,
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
