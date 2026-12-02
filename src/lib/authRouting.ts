import { isSchemaNotInitializedError } from './supabase.ts';
import type { Profile, RestaurantMember, UserRole } from '../types.ts';

export const VALID_PROFILE_ROLES: readonly UserRole[] = ['super_admin', 'owner', 'manager'];

export type DashboardRoute = '/admin' | '/owner' | '/manager';

export type IdentityErrorCode =
  | 'missing_env'
  | 'missing_schema'
  | 'invalid_credentials'
  | 'rls_permission'
  | 'missing_profile'
  | 'uuid_mismatch'
  | 'email_mismatch'
  | 'invalid_role'
  | 'inactive_account'
  | 'membership_error'
  | 'unknown_error';

export interface IdentityError {
  code: IdentityErrorCode;
  message: string;
}

export interface AuthUserLike {
  id: string;
  email?: string | null;
}

export interface SupabaseErrorLike {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
  status?: number;
}

export interface LoadedIdentityResult {
  ok: boolean;
  profile: Profile | null;
  memberships: RestaurantMember[];
  schemaMissing: boolean;
  error: IdentityError | null;
}

export type RouteResolutionResult =
  | { ok: true; route: DashboardRoute }
  | { ok: false; error: IdentityError };

/**
 * Removes accidental JWTs, bearer tokens, or secret key strings from diagnostic messages
 * so sensitive material is never rendered in UI alerts.
 */
export function sanitizeDiagnosticMessage(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[redacted-token]')
    .replace(/sb_secret_[A-Za-z0-9_-]+/gi, '[redacted-key]')
    .trim();
}

export function isValidProfileRole(role: unknown): role is UserRole {
  return typeof role === 'string' && (VALID_PROFILE_ROLES as readonly string[]).includes(role);
}

export function classifyAuthSignInError(error: SupabaseErrorLike | null | undefined): IdentityError {
  const rawMessage = sanitizeDiagnosticMessage(error?.message);
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes('invalid login credentials') ||
    lower.includes('invalid email or password') ||
    lower.includes('invalid_credentials')
  ) {
    return {
      code: 'invalid_credentials',
      message: 'Invalid email or password. Please check your credentials and try again.',
    };
  }

  if (lower.includes('email not confirmed')) {
    return {
      code: 'invalid_credentials',
      message:
        'Your email address has not been confirmed in Supabase Authentication yet. Confirm the user in Supabase Auth or via the verification email.',
    };
  }

  if (lower.includes('supabase is not configured') || lower.includes('vite_supabase_url')) {
    return {
      code: 'missing_env',
      message:
        'Supabase environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) are missing. Configure them before signing in.',
    };
  }

  return {
    code: 'unknown_error',
    message: rawMessage || 'Unable to sign in with Supabase Authentication.',
  };
}

export function classifyProfileQueryError(
  error: SupabaseErrorLike | null | undefined
): { schemaMissing: boolean; error: IdentityError } {
  if (isSchemaNotInitializedError(error)) {
    return {
      schemaMissing: true,
      error: {
        code: 'missing_schema',
        message:
          'Database migrations are missing: the public.profiles table was not found. Run migrations 001 through 004 in your Supabase SQL Editor.',
      },
    };
  }

  const rawMessage = sanitizeDiagnosticMessage(error?.message);
  const rawDetails = sanitizeDiagnosticMessage(error?.details);
  const code = (error?.code ?? '').trim();
  const lower = `${code} ${rawMessage} ${rawDetails}`.toLowerCase();

  const detailSuffix = [code ? `code: ${code}` : '', rawMessage || 'Unknown database error']
    .filter(Boolean)
    .join(' — ');

  if (
    code === '42501' ||
    code === 'PGRST301' ||
    lower.includes('permission denied') ||
    lower.includes('row-level security') ||
    lower.includes('not authorized') ||
    lower.includes('jwt')
  ) {
    return {
      schemaMissing: false,
      error: {
        code: 'rls_permission',
        message: `Profile lookup failed due to database RLS or permissions (${detailSuffix}). Confirm migration 002_cafe_durga_rls_and_rpcs.sql has been applied so authenticated users can read their own public.profiles row.`,
      },
    };
  }

  return {
    schemaMissing: false,
    error: {
      code: 'unknown_error',
      message: `Unable to load your profile from public.profiles (${detailSuffix}).`,
    },
  };
}

export function validateLoadedProfile(
  authUser: AuthUserLike,
  profile: Profile | null
): { ok: true; profile: Profile } | { ok: false; error: IdentityError } {
  if (!profile) {
    const emailLabel = authUser.email ? ` (${authUser.email})` : '';
    return {
      ok: false,
      error: {
        code: 'missing_profile',
        message: `Signed in to Supabase Auth${emailLabel}, but no matching public.profiles row exists for Auth UUID ${authUser.id}. Ensure migration 001 has been run and a public.profiles record exists with this exact id.`,
      },
    };
  }

  if (profile.id !== authUser.id) {
    return {
      ok: false,
      error: {
        code: 'uuid_mismatch',
        message: `Profile UUID mismatch: authenticated user id (${authUser.id}) does not match loaded profile id (${profile.id}).`,
      },
    };
  }

  const authEmail = (authUser.email ?? '').trim().toLowerCase();
  const profileEmail = (profile.email ?? '').trim().toLowerCase();
  if (authEmail && profileEmail !== authEmail) {
    return {
      ok: false,
      error: {
        code: 'email_mismatch',
        message: `Profile email mismatch: authenticated email (${authEmail}) does not match public.profiles email (${profileEmail || 'empty'}). Verify the profile record for UUID ${authUser.id}.`,
      },
    };
  }

  if (profile.account_status !== 'active') {
    const statusLabel = profile.account_status || 'inactive';
    return {
      ok: false,
      error: {
        code: 'inactive_account',
        message: `Your account is currently ${statusLabel}. Please contact the restaurant owner or Intrahelp Super Admin to reactivate access.`,
      },
    };
  }

  if (!isValidProfileRole(profile.role)) {
    const roleLabel = String(profile.role ?? '').trim() || '(missing)';
    return {
      ok: false,
      error: {
        code: 'invalid_role',
        message: `Account profile role "${roleLabel}" is not recognized. Expected "super_admin", "owner", or "manager". Update public.profiles.role in Supabase before signing in.`,
      },
    };
  }

  return { ok: true, profile };
}

/**
 * Explicit role-based dashboard router.
 * Never falls back to /manager when profile is null, inactive, or has an unknown role.
 */
export function resolveDashboardRoute(
  profile: Profile | null,
  memberships: Array<{ member_role: string; is_active: boolean }> = []
): RouteResolutionResult {
  if (!profile) {
    return {
      ok: false,
      error: {
        code: 'missing_profile',
        message:
          'No user profile was loaded for this session. Cannot route to a dashboard without a valid public.profiles row.',
      },
    };
  }

  if (profile.account_status !== 'active') {
    const statusLabel = profile.account_status || 'inactive';
    return {
      ok: false,
      error: {
        code: 'inactive_account',
        message: `Your account is currently ${statusLabel}. Please contact the restaurant owner or Intrahelp Super Admin.`,
      },
    };
  }

  if (profile.role === 'super_admin') {
    return { ok: true, route: '/admin' };
  }

  if (profile.role === 'owner') {
    return { ok: true, route: '/owner' };
  }

  if (profile.role === 'manager') {
    if (memberships.some((m) => m.member_role === 'owner' && m.is_active)) {
      return { ok: true, route: '/owner' };
    }
    return { ok: true, route: '/manager' };
  }

  const roleLabel = String(profile.role ?? '').trim() || '(missing)';
  return {
    ok: false,
    error: {
      code: 'invalid_role',
      message: `Account profile role "${roleLabel}" is not recognized. Expected "super_admin", "owner", or "manager".`,
    },
  };
}

export interface IdentityQueryClient {
  fetchProfileById: (
    userId: string
  ) => Promise<{ data: Profile | null; error: SupabaseErrorLike | null }>;
  fetchActiveMemberships: (
    userId: string
  ) => Promise<{ data: RestaurantMember[] | null; error: SupabaseErrorLike | null }>;
}

/**
 * Loads and validates the authenticated user's profile and active restaurant memberships.
 * Always surfaces actual database/RLS errors and never silently substitutes a null profile.
 */
export async function fetchAndValidateIdentity(
  client: IdentityQueryClient,
  authUser: AuthUserLike
): Promise<LoadedIdentityResult> {
  const { data: profData, error: profErr } = await client.fetchProfileById(authUser.id);

  if (profErr) {
    const classified = classifyProfileQueryError(profErr);
    return {
      ok: false,
      profile: null,
      memberships: [],
      schemaMissing: classified.schemaMissing,
      error: classified.error,
    };
  }

  const validation = validateLoadedProfile(authUser, profData);
  if (!validation.ok) {
    return {
      ok: false,
      profile: profData,
      memberships: [],
      schemaMissing: false,
      error: validation.error,
    };
  }

  const { data: memData, error: memErr } = await client.fetchActiveMemberships(authUser.id);

  if (memErr) {
    if (isSchemaNotInitializedError(memErr)) {
      return {
        ok: false,
        profile: null,
        memberships: [],
        schemaMissing: true,
        error: {
          code: 'missing_schema',
          message:
            'Database migrations are incomplete: public.restaurant_members was not found. Run migrations 001 through 004 in your Supabase SQL Editor.',
        },
      };
    }

    if (validation.profile.role !== 'super_admin') {
      const detail = sanitizeDiagnosticMessage(memErr.message) || 'Unknown membership query error';
      return {
        ok: false,
        profile: null,
        memberships: [],
        schemaMissing: false,
        error: {
          code: 'membership_error',
          message: `Unable to load restaurant staff memberships (${detail}).`,
        },
      };
    }

    return {
      ok: true,
      profile: validation.profile,
      memberships: [],
      schemaMissing: false,
      error: null,
    };
  }

  return {
    ok: true,
    profile: validation.profile,
    memberships: memData ?? [],
    schemaMissing: false,
    error: null,
  };
}
