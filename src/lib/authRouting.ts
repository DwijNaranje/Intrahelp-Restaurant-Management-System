import { isSchemaNotInitializedError } from './supabase.ts';
import {
  CAFE_DURGA_SLUG,
  type Profile,
  type RestaurantMember,
  type UserRole,
} from '../types.ts';

export const VALID_PROFILE_ROLES: readonly UserRole[] = ['super_admin', 'owner', 'manager'];

export type DashboardRoute = '/admin' | '/owner' | '/manager';
export type RoleLoginRoute = '/admin_login' | '/owner-login' | '/manager_login';

export const MANAGER_USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type IdentityErrorCode =
  | 'missing_env'
  | 'missing_schema'
  | 'invalid_credentials'
  | 'rls_permission'
  | 'missing_profile'
  | 'uuid_mismatch'
  | 'email_mismatch'
  | 'invalid_role'
  | 'wrong_portal'
  | 'inactive_account'
  | 'inactive_membership'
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
  cafeDurgaOwnerId: string | null;
  schemaMissing: boolean;
  error: IdentityError | null;
}

export type RouteResolutionResult =
  | { ok: true; route: DashboardRoute }
  | { ok: false; error: IdentityError };

export type DashboardAccessDecision =
  | { status: 'allow' }
  | { status: 'redirect_own_dashboard'; to: DashboardRoute }
  | {
      status: 'redirect_login';
      to: RoleLoginRoute;
      shouldSignOut: boolean;
      error?: IdentityError;
    };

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

export function loginRouteForRole(role: UserRole | null | undefined): RoleLoginRoute {
  if (role === 'super_admin') return '/admin_login';
  if (role === 'owner') return '/owner-login';
  return '/manager_login';
}

export function loginRouteForDashboard(route: DashboardRoute): RoleLoginRoute {
  if (route === '/admin') return '/admin_login';
  if (route === '/owner') return '/owner-login';
  return '/manager_login';
}

export function dashboardRouteForRole(role: UserRole): DashboardRoute {
  if (role === 'super_admin') return '/admin';
  if (role === 'owner') return '/owner';
  return '/manager';
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateUsername(
  raw: string
): { ok: true; username: string } | { ok: false; error: string } {
  const username = normalizeUsername(raw);
  if (!username) {
    return { ok: false, error: 'Manager username is required.' };
  }
  if (!MANAGER_USERNAME_REGEX.test(username)) {
    return {
      ok: false,
      error:
        'Username must be 3–32 characters using lowercase letters, numbers, dots, underscores, or hyphens (starting with a letter or number).',
    };
  }
  return { ok: true, username };
}

export function validateOwnerRegistrationInput(input: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword: string;
}): { ok: true } | { ok: false; error: string } {
  if (input.fullName.trim().length < 2) {
    return { ok: false, error: 'Please enter the owner full name (at least 2 characters).' };
  }
  if (!EMAIL_REGEX.test(input.email.trim().toLowerCase())) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  const phoneDigits = input.phone.replace(/\D/g, '');
  if (phoneDigits.length < 10 || phoneDigits.length > 15) {
    return { ok: false, error: 'Please enter a valid 10-digit phone number.' };
  }
  if (input.password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long.' };
  }
  if (input.password !== input.confirmPassword) {
    return { ok: false, error: 'Password and confirm password do not match.' };
  }
  return { ok: true };
}

export function validateManagerCreationInput(input: {
  fullName: string;
  username: string;
  password: string;
  confirmPassword: string;
}): { ok: true; username: string } | { ok: false; error: string } {
  if (input.fullName.trim().length < 2) {
    return { ok: false, error: 'Manager full name must be at least 2 characters.' };
  }
  const usernameRes = validateUsername(input.username);
  if (!usernameRes.ok) return usernameRes;
  if (input.password.length < 8) {
    return { ok: false, error: 'Manager password must be at least 8 characters long.' };
  }
  if (input.password !== input.confirmPassword) {
    return { ok: false, error: 'Manager password and confirm password do not match.' };
  }
  return { ok: true, username: usernameRes.username };
}

export function hasActiveCafeDurgaMembership(
  memberships: RestaurantMember[],
  requiredMemberRole?: 'owner' | 'manager'
): boolean {
  return memberships.some((m) => {
    if (!m.is_active) return false;
    if (requiredMemberRole && m.member_role !== requiredMemberRole) return false;
    if (m.restaurant?.slug) {
      return m.restaurant.slug === CAFE_DURGA_SLUG;
    }
    return true;
  });
}

export function isAuthorizedSuperAdmin(profile: Profile | null): boolean {
  return Boolean(profile && profile.role === 'super_admin' && profile.account_status === 'active');
}

export function isAssignedCafeDurgaOwner(
  profile: Profile | null,
  memberships: RestaurantMember[] = [],
  cafeDurgaOwnerId?: string | null
): boolean {
  if (!profile || profile.role !== 'owner' || profile.account_status !== 'active') {
    return false;
  }
  const linkedByOwnerId = Boolean(cafeDurgaOwnerId && cafeDurgaOwnerId === profile.id);
  const linkedByMembership = hasActiveCafeDurgaMembership(memberships, 'owner');
  return linkedByOwnerId || linkedByMembership;
}

export function isAuthorizedCafeDurgaManager(
  profile: Profile | null,
  memberships: RestaurantMember[] = []
): boolean {
  if (!profile || profile.role !== 'manager' || profile.account_status !== 'active') {
    return false;
  }
  return hasActiveCafeDurgaMembership(memberships, 'manager');
}

/**
 * Enforces strict separation between the 3 dedicated Café Durga role login pages:
 * - /admin_login -> super_admin ONLY (active)
 * - /owner-login -> owner ONLY (active + linked to Café Durga via restaurants.owner_id or active owner membership)
 * - /manager_login -> manager ONLY (active + active Café Durga manager membership)
 */
export function validatePortalRoleAccess(
  expectedRole: UserRole,
  profile: Profile | null,
  memberships: RestaurantMember[] = [],
  cafeDurgaOwnerId?: string | null
): RouteResolutionResult {
  if (!profile) {
    return {
      ok: false,
      error: {
        code: 'missing_profile',
        message:
          'No user profile was loaded for this session. Cannot sign in without a valid public.profiles row.',
      },
    };
  }

  if (profile.account_status !== 'active') {
    const statusLabel = profile.account_status || 'inactive';
    return {
      ok: false,
      error: {
        code: 'inactive_account',
        message: `Your account is currently ${statusLabel}. Please contact the Café Durga owner or Super Admin.`,
      },
    };
  }

  if (!isValidProfileRole(profile.role)) {
    return {
      ok: false,
      error: {
        code: 'invalid_role',
        message: `Account profile role "${String(profile.role ?? '(missing)')}" is not recognized.`,
      },
    };
  }

  if (expectedRole === 'super_admin') {
    if (profile.role !== 'super_admin') {
      return {
        ok: false,
        error: {
          code: 'wrong_portal',
          message:
            'This login page is exclusively for the Café Durga Super Admin. Owners must use /owner-login and Managers must use /manager_login.',
        },
      };
    }
    return { ok: true, route: '/admin' };
  }

  if (expectedRole === 'owner') {
    if (profile.role !== 'owner') {
      return {
        ok: false,
        error: {
          code: 'wrong_portal',
          message:
            profile.role === 'super_admin'
              ? 'Super Admin accounts cannot sign in on Owner Login. Please use /admin_login.'
              : 'Manager accounts cannot sign in on Owner Login. Please use /manager_login.',
        },
      };
    }

    if (!isAssignedCafeDurgaOwner(profile, memberships, cafeDurgaOwnerId)) {
      return {
        ok: false,
        error: {
          code: 'inactive_membership',
          message:
            'This owner account is not assigned to Café Durga – Hinjawadi Branch. Please contact the Super Admin.',
        },
      };
    }

    return { ok: true, route: '/owner' };
  }

  // expectedRole === 'manager'
  if (profile.role !== 'manager') {
    return {
      ok: false,
      error: {
        code: 'wrong_portal',
        message:
          profile.role === 'super_admin'
            ? 'Super Admin accounts cannot sign in on Manager Login. Please use /admin_login.'
            : 'Owner accounts cannot sign in on Manager Login. Please use /owner-login.',
      },
    };
  }

  if (!isAuthorizedCafeDurgaManager(profile, memberships)) {
    return {
      ok: false,
      error: {
        code: 'inactive_membership',
        message:
          'Your manager access for Café Durga – Hinjawadi Branch is inactive or has been revoked. Please contact the owner.',
      },
    };
  }

  return { ok: true, route: '/manager' };
}

/**
 * Explicit role-based dashboard router.
 * Verifies exact role, active account_status, and Café Durga restaurant assignment/membership.
 * Never falls back to /manager and never cross-routes between roles.
 */
export function resolveDashboardRoute(
  profile: Profile | null,
  memberships: RestaurantMember[] = [],
  cafeDurgaOwnerId?: string | null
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
        message: `Your account is currently ${statusLabel}. Please contact the Café Durga owner or Super Admin.`,
      },
    };
  }

  if (profile.role === 'super_admin') {
    return { ok: true, route: '/admin' };
  }

  if (profile.role === 'owner') {
    if (!isAssignedCafeDurgaOwner(profile, memberships, cafeDurgaOwnerId)) {
      return {
        ok: false,
        error: {
          code: 'inactive_membership',
          message:
            'This owner account is not assigned to Café Durga – Hinjawadi Branch. Please contact the Super Admin.',
        },
      };
    }
    return { ok: true, route: '/owner' };
  }

  if (profile.role === 'manager') {
    if (!isAuthorizedCafeDurgaManager(profile, memberships)) {
      return {
        ok: false,
        error: {
          code: 'inactive_membership',
          message:
            'Your manager access for Café Durga – Hinjawadi Branch is inactive or has been revoked. Please contact the Café Durga owner.',
        },
      };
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

/**
 * Centralized route-guard decision for /admin, /owner, and /manager.
 * - Unauthenticated users -> redirect to the target dashboard's dedicated login page.
 * - Authenticated users visiting another role's dashboard -> redirect to their own authorized dashboard.
 * - Authenticated users whose role is inactive or unassigned -> sign out and redirect to their login page.
 */
export function evaluateDashboardAccess(
  targetRoute: DashboardRoute,
  profile: Profile | null,
  memberships: RestaurantMember[] = [],
  cafeDurgaOwnerId?: string | null
): DashboardAccessDecision {
  if (!profile) {
    return {
      status: 'redirect_login',
      to: loginRouteForDashboard(targetRoute),
      shouldSignOut: false,
    };
  }

  const resolved = resolveDashboardRoute(profile, memberships, cafeDurgaOwnerId);
  if (!resolved.ok) {
    return {
      status: 'redirect_login',
      to: isValidProfileRole(profile.role)
        ? loginRouteForRole(profile.role)
        : loginRouteForDashboard(targetRoute),
      shouldSignOut: true,
      error: resolved.error,
    };
  }

  if (resolved.route !== targetRoute) {
    return {
      status: 'redirect_own_dashboard',
      to: resolved.route,
    };
  }

  return { status: 'allow' };
}

export function classifyAuthSignInError(
  error: SupabaseErrorLike | null | undefined
): IdentityError {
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
          'Database migrations are missing: the public.profiles table was not found. Run migrations 001 through 007 in your Supabase SQL Editor.',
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
        message: `Profile lookup failed due to database RLS or permissions (${detailSuffix}). Confirm migrations 002, 005, and 007 have been applied so authenticated users can read their own public.profiles row.`,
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
        message: `Signed in to Supabase Auth${emailLabel}, but no matching public.profiles row exists for Auth UUID ${authUser.id}. Ensure migrations 001–007 have been run and a public.profiles record exists with this exact id.`,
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
        message: `Your account is currently ${statusLabel}. Please contact the Café Durga owner or Super Admin to reactivate access.`,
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

export interface IdentityQueryClient {
  fetchProfileById: (
    userId: string
  ) => Promise<{ data: Profile | null; error: SupabaseErrorLike | null }>;
  fetchActiveMemberships: (
    userId: string
  ) => Promise<{ data: RestaurantMember[] | null; error: SupabaseErrorLike | null }>;
  fetchCafeDurgaOwnerId?: () => Promise<{
    data: string | null;
    error: SupabaseErrorLike | null;
  }>;
}

/**
 * Loads and validates the authenticated user's profile, active restaurant memberships,
 * and Café Durga owner linkage. Always surfaces actual database/RLS errors.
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
      cafeDurgaOwnerId: null,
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
      cafeDurgaOwnerId: null,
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
        cafeDurgaOwnerId: null,
        schemaMissing: true,
        error: {
          code: 'missing_schema',
          message:
            'Database migrations are incomplete: public.restaurant_members was not found. Run migrations 001 through 007 in your Supabase SQL Editor.',
        },
      };
    }

    if (validation.profile.role !== 'super_admin') {
      const detail = sanitizeDiagnosticMessage(memErr.message) || 'Unknown membership query error';
      return {
        ok: false,
        profile: null,
        memberships: [],
        cafeDurgaOwnerId: null,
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
      cafeDurgaOwnerId: null,
      schemaMissing: false,
      error: null,
    };
  }

  let cafeDurgaOwnerId: string | null = null;
  if (validation.profile.role === 'owner' && client.fetchCafeDurgaOwnerId) {
    const ownerRes = await client.fetchCafeDurgaOwnerId();
    if (!ownerRes.error) {
      cafeDurgaOwnerId = ownerRes.data ?? null;
    }
  }

  return {
    ok: true,
    profile: validation.profile,
    memberships: memData ?? [],
    cafeDurgaOwnerId,
    schemaMissing: false,
    error: null,
  };
}
