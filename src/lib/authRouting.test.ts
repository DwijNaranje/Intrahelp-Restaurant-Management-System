import assert from 'node:assert/strict';
import {
  classifyAuthSignInError,
  dashboardRouteForRole,
  fetchAndValidateIdentity,
  hasActiveCafeDurgaMembership,
  loginRouteForRole,
  normalizeUsername,
  resolveDashboardRoute,
  sanitizeDiagnosticMessage,
  validateManagerCreationInput,
  validateOwnerRegistrationInput,
  validatePortalRoleAccess,
  validateUsername,
  type IdentityQueryClient,
} from './authRouting.ts';
import {
  CAFE_DURGA_SLUG,
  DEFAULT_MANAGER_PERMISSIONS,
  type Profile,
  type RestaurantMember,
} from '../types.ts';

const NOW = '2026-12-02T00:00:00.000Z';
const CAFE_DURGA_RESTAURANT_ID = '33333333-3333-3333-3333-333333333333';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    full_name: 'Test User',
    email: 'dwijnaranje12@gmail.com',
    username: null,
    phone: '9090149595',
    role: 'super_admin',
    account_status: 'active',
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

function makeMembership(overrides: Partial<RestaurantMember> = {}): RestaurantMember {
  return {
    id: '22222222-2222-2222-2222-222222222222',
    restaurant_id: CAFE_DURGA_RESTAURANT_ID,
    user_id: '11111111-1111-1111-1111-111111111111',
    member_role: 'manager',
    display_name: 'Branch Manager',
    contact_phone: '9090149595',
    permissions: {
      ...DEFAULT_MANAGER_PERMISSIONS,
      can_manage_orders: true,
      can_update_order_status: true,
      can_edit_items: true,
      can_complete_orders: true,
    },
    is_active: true,
    created_at: NOW,
    updated_at: NOW,
    restaurant: {
      id: CAFE_DURGA_RESTAURANT_ID,
      name: 'Café Durga',
      branch_name: 'Hinjawadi Branch',
      slug: CAFE_DURGA_SLUG,
    },
    ...overrides,
  };
}

export async function runRoleRoutingTests(): Promise<{ passed: number; results: string[] }> {
  const cases: Array<{ name: string; fn: () => Promise<void> | void }> = [
    {
      name: '1. Super Admin (/admin_login) -> validates dwijnaranje12@gmail.com and routes to /admin',
      fn: async () => {
        const profile = makeProfile({
          id: 'aaaa1111-1111-1111-1111-111111111111',
          email: 'dwijnaranje12@gmail.com',
          role: 'super_admin',
        });
        const client: IdentityQueryClient = {
          fetchProfileById: async () => ({ data: profile, error: null }),
          fetchActiveMemberships: async () => ({ data: [], error: null }),
        };
        const identity = await fetchAndValidateIdentity(client, {
          id: profile.id,
          email: 'dwijnaranje12@gmail.com',
        });
        assert.equal(identity.ok, true);
        assert.equal(loginRouteForRole('super_admin'), '/admin_login');
        assert.deepEqual(
          validatePortalRoleAccess('super_admin', identity.profile, identity.memberships),
          { ok: true, route: '/admin' }
        );
      },
    },
    {
      name: '2. First Owner registration (/regsiter_owner) -> accepts valid single-owner registration payload',
      fn: () => {
        const valid = validateOwnerRegistrationInput({
          fullName: 'Kapil Kulkarni',
          email: 'owner@cafedurga.in',
          phone: '9090149595',
          password: 'StrongPassword123!',
          confirmPassword: 'StrongPassword123!',
        });
        assert.deepEqual(valid, { ok: true });

        const mismatch = validateOwnerRegistrationInput({
          fullName: 'Kapil Kulkarni',
          email: 'owner@cafedurga.in',
          phone: '9090149595',
          password: 'StrongPassword123!',
          confirmPassword: 'DifferentPassword123!',
        });
        assert.equal(mismatch.ok, false);
      },
    },
    {
      name: '3. Owner registration rejects weak password, invalid phone, and invalid email',
      fn: () => {
        const weak = validateOwnerRegistrationInput({
          fullName: 'Owner',
          email: 'owner@cafedurga.in',
          phone: '9090149595',
          password: 'short',
          confirmPassword: 'short',
        });
        assert.equal(weak.ok, false);

        const badPhone = validateOwnerRegistrationInput({
          fullName: 'Owner',
          email: 'owner@cafedurga.in',
          phone: '12345',
          password: 'StrongPassword123!',
          confirmPassword: 'StrongPassword123!',
        });
        assert.equal(badPhone.ok, false);

        const badEmail = validateOwnerRegistrationInput({
          fullName: 'Owner',
          email: 'not-an-email',
          phone: '9090149595',
          password: 'StrongPassword123!',
          confirmPassword: 'StrongPassword123!',
        });
        assert.equal(badEmail.ok, false);
      },
    },
    {
      name: '4. Owner (/owner-login) -> active Café Durga owner routes to /owner',
      fn: async () => {
        const ownerId = 'bbbb2222-2222-2222-2222-222222222222';
        const profile = makeProfile({
          id: ownerId,
          email: 'owner@cafedurga.in',
          role: 'owner',
        });
        const membership = makeMembership({
          user_id: ownerId,
          member_role: 'owner',
          is_active: true,
        });
        const client: IdentityQueryClient = {
          fetchProfileById: async () => ({ data: profile, error: null }),
          fetchActiveMemberships: async () => ({ data: [membership], error: null }),
        };
        const identity = await fetchAndValidateIdentity(client, {
          id: ownerId,
          email: 'owner@cafedurga.in',
        });
        assert.equal(identity.ok, true);
        assert.equal(loginRouteForRole('owner'), '/owner-login');
        assert.deepEqual(
          validatePortalRoleAccess('owner', identity.profile, identity.memberships, ownerId),
          { ok: true, route: '/owner' }
        );
      },
    },
    {
      name: '5. Owner blocked from /admin_login and /manager_login (portal separation)',
      fn: () => {
        const ownerProfile = makeProfile({
          id: 'bbbb2222-2222-2222-2222-222222222222',
          email: 'owner@cafedurga.in',
          role: 'owner',
        });
        const adminAttempt = validatePortalRoleAccess('super_admin', ownerProfile, []);
        assert.equal(adminAttempt.ok, false);
        if (!adminAttempt.ok) assert.equal(adminAttempt.error.code, 'wrong_portal');

        const mgrAttempt = validatePortalRoleAccess('manager', ownerProfile, []);
        assert.equal(mgrAttempt.ok, false);
        if (!mgrAttempt.ok) assert.equal(mgrAttempt.error.code, 'wrong_portal');
      },
    },
    {
      name: '6. Owner creates manager with unique username + password -> normalized & validated',
      fn: () => {
        assert.equal(normalizeUsername('  Suresh.Floor  '), 'suresh.floor');
        const created = validateManagerCreationInput({
          fullName: 'Suresh Patil',
          username: '  Suresh.Floor ',
          password: 'ManagerPassword99!',
          confirmPassword: 'ManagerPassword99!',
        });
        assert.deepEqual(created, { ok: true, username: 'suresh.floor' });
      },
    },
    {
      name: '7. Invalid manager username formats rejected (spaces, email symbols, too short)',
      fn: () => {
        assert.equal(validateUsername('ab').ok, false);
        assert.equal(validateUsername('bad user').ok, false);
        assert.equal(validateUsername('user@cafedurga.in').ok, false);
        assert.equal(validateUsername('-leadinghyphen').ok, false);
        assert.equal(validateUsername('valid_user-1').ok, true);
      },
    },
    {
      name: '8. Manager (/manager_login) -> active Café Durga manager routes to /manager',
      fn: async () => {
        const mgrId = 'cccc3333-3333-3333-3333-333333333333';
        const profile = makeProfile({
          id: mgrId,
          email: 'mgr.suresh.abc12345@managers.cafedurga.internal',
          username: 'suresh.floor',
          role: 'manager',
        });
        const membership = makeMembership({
          user_id: mgrId,
          member_role: 'manager',
          is_active: true,
        });
        const client: IdentityQueryClient = {
          fetchProfileById: async () => ({ data: profile, error: null }),
          fetchActiveMemberships: async () => ({ data: [membership], error: null }),
        };
        const identity = await fetchAndValidateIdentity(client, {
          id: mgrId,
          email: profile.email,
        });
        assert.equal(identity.ok, true);
        assert.equal(loginRouteForRole('manager'), '/manager_login');
        assert.equal(hasActiveCafeDurgaMembership(identity.memberships, 'manager'), true);
        assert.deepEqual(
          validatePortalRoleAccess('manager', identity.profile, identity.memberships),
          { ok: true, route: '/manager' }
        );
      },
    },
    {
      name: '9. Invalid credentials -> visible error without leaking tokens or secrets',
      fn: () => {
        const err = classifyAuthSignInError({
          message: 'Invalid login credentials',
          status: 400,
        });
        assert.equal(err.code, 'invalid_credentials');
        assert.ok(err.message.includes('Invalid email or password'));

        const sanitized = sanitizeDiagnosticMessage(
          'Failed Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature123456 sb_secret_abc123'
        );
        assert.ok(!sanitized.includes('eyJhbGci'));
        assert.ok(!sanitized.includes('sb_secret_abc123'));
      },
    },
    {
      name: '10. Manager blocked from /owner-login and /owner role checks',
      fn: () => {
        const mgrProfile = makeProfile({
          id: 'cccc3333-3333-3333-3333-333333333333',
          email: 'mgr.suresh@managers.cafedurga.internal',
          username: 'suresh.floor',
          role: 'manager',
        });
        const ownerAttempt = validatePortalRoleAccess('owner', mgrProfile, []);
        assert.equal(ownerAttempt.ok, false);
        if (!ownerAttempt.ok) assert.equal(ownerAttempt.error.code, 'wrong_portal');
        assert.equal(dashboardRouteForRole('manager'), '/manager');
      },
    },
    {
      name: '11. Manager blocked from /admin_login and Super Admin role checks',
      fn: () => {
        const mgrProfile = makeProfile({
          id: 'cccc3333-3333-3333-3333-333333333333',
          email: 'mgr.suresh@managers.cafedurga.internal',
          username: 'suresh.floor',
          role: 'manager',
        });
        const adminAttempt = validatePortalRoleAccess('super_admin', mgrProfile, []);
        assert.equal(adminAttempt.ok, false);
        if (!adminAttempt.ok) assert.equal(adminAttempt.error.code, 'wrong_portal');
      },
    },
    {
      name: '12. Inactive or revoked manager blocked from /manager_login and /manager',
      fn: () => {
        const inactiveProfile = makeProfile({
          id: 'dddd4444-4444-4444-4444-444444444444',
          email: 'mgr.inactive@managers.cafedurga.internal',
          username: 'inactive.mgr',
          role: 'manager',
          account_status: 'inactive',
        });
        const inactiveRes = validatePortalRoleAccess('manager', inactiveProfile, [
          makeMembership({ user_id: inactiveProfile.id, is_active: true }),
        ]);
        assert.equal(inactiveRes.ok, false);
        if (!inactiveRes.ok) assert.equal(inactiveRes.error.code, 'inactive_account');

        const activeProfileNoMembership = makeProfile({
          id: 'eeee5555-5555-5555-5555-555555555555',
          email: 'mgr.revoked@managers.cafedurga.internal',
          username: 'revoked.mgr',
          role: 'manager',
          account_status: 'active',
        });
        const revokedRes = validatePortalRoleAccess('manager', activeProfileNoMembership, [
          makeMembership({ user_id: activeProfileNoMembership.id, is_active: false }),
        ]);
        assert.equal(revokedRes.ok, false);
        if (!revokedRes.ok) assert.equal(revokedRes.error.code, 'inactive_membership');
      },
    },
    {
      name: '13. Default manager permissions strictly disable elevated privileges by default',
      fn: () => {
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_manage_orders, true);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_update_order_status, true);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_complete_orders, false);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_edit_items, false);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_edit_prices, false);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_view_analytics, false);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_manage_managers, false);
      },
    },
    {
      name: '14. Missing profile, RLS 42501 error, and unknown role never fall back to /manager',
      fn: async () => {
        const missingIdentity = await fetchAndValidateIdentity(
          {
            fetchProfileById: async () => ({ data: null, error: null }),
            fetchActiveMemberships: async () => ({ data: [], error: null }),
          },
          { id: 'ffff6666-6666-6666-6666-666666666666', email: 'dwijnaranje12@gmail.com' }
        );
        assert.equal(missingIdentity.ok, false);
        assert.equal(missingIdentity.error?.code, 'missing_profile');
        assert.equal(resolveDashboardRoute(missingIdentity.profile, []).ok, false);

        const rlsIdentity = await fetchAndValidateIdentity(
          {
            fetchProfileById: async () => ({
              data: null,
              error: { code: '42501', message: 'permission denied for table profiles' },
            }),
            fetchActiveMemberships: async () => ({ data: [], error: null }),
          },
          { id: 'ffff6666-6666-6666-6666-666666666666', email: 'dwijnaranje12@gmail.com' }
        );
        assert.equal(rlsIdentity.ok, false);
        assert.equal(rlsIdentity.error?.code, 'rls_permission');

        const badRoleRoute = resolveDashboardRoute(
          makeProfile({ role: 'unknown_role' as Profile['role'] }),
          []
        );
        assert.equal(badRoleRoute.ok, false);
      },
    },
    {
      name: '15. Super Admin blocked from /owner-login and /manager_login; unlinked owner blocked',
      fn: () => {
        const adminProfile = makeProfile({ role: 'super_admin' });
        const ownerPortalRes = validatePortalRoleAccess('owner', adminProfile, []);
        assert.equal(ownerPortalRes.ok, false);
        if (!ownerPortalRes.ok) assert.equal(ownerPortalRes.error.code, 'wrong_portal');

        const mgrPortalRes = validatePortalRoleAccess('manager', adminProfile, []);
        assert.equal(mgrPortalRes.ok, false);
        if (!mgrPortalRes.ok) assert.equal(mgrPortalRes.error.code, 'wrong_portal');

        const unlinkedOwner = makeProfile({
          id: '99999999-9999-9999-9999-999999999999',
          email: 'other@cafedurga.in',
          role: 'owner',
        });
        const unlinkedRes = validatePortalRoleAccess(
          'owner',
          unlinkedOwner,
          [],
          'bbbb2222-2222-2222-2222-222222222222'
        );
        assert.equal(unlinkedRes.ok, false);
        if (!unlinkedRes.ok) assert.equal(unlinkedRes.error.code, 'inactive_membership');
      },
    },
  ];

  const results: string[] = [];
  for (const tc of cases) {
    await tc.fn();
    results.push(`PASS: ${tc.name}`);
  }
  return { passed: results.length, results };
}

if (typeof process !== 'undefined' && process.argv[1]?.endsWith('authRouting.test.ts')) {
  runRoleRoutingTests()
    .then(({ passed, results }) => {
      for (const line of results) console.log(line);
      console.log(`ALL ${passed} SINGLE-RESTAURANT AUTH & ROLE TESTS PASSED`);
    })
    .catch((err) => {
      console.error('SINGLE-RESTAURANT AUTH TEST FAILED:', err);
      process.exit(1);
    });
}
