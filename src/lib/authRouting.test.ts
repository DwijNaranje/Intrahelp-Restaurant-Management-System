import assert from 'node:assert/strict';
import {
  classifyAuthSignInError,
  fetchAndValidateIdentity,
  resolveDashboardRoute,
  sanitizeDiagnosticMessage,
  type IdentityQueryClient,
} from './authRouting.ts';
import type { Profile, RestaurantMember } from '../types.ts';

const NOW = '2026-12-02T00:00:00.000Z';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    full_name: 'Test User',
    email: 'dwijnaranje12@gmail.com',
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
    restaurant_id: '33333333-3333-3333-3333-333333333333',
    user_id: '11111111-1111-1111-1111-111111111111',
    member_role: 'manager',
    display_name: 'Branch Manager',
    contact_phone: '9090149595',
    permissions: {
      can_edit_prices: false,
      can_edit_items: true,
      can_complete_orders: true,
      can_view_analytics: false,
      can_manage_managers: false,
    },
    is_active: true,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

export async function runRoleRoutingTests(): Promise<{ passed: number; results: string[] }> {
  const cases: Array<{ name: string; fn: () => Promise<void> | void }> = [
    {
      name: '1. Super Admin profile -> /admin',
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
        assert.equal(identity.profile?.role, 'super_admin');
        assert.deepEqual(resolveDashboardRoute(identity.profile, identity.memberships), {
          ok: true,
          route: '/admin',
        });
      },
    },
    {
      name: '2. Owner profile -> /owner',
      fn: async () => {
        const profile = makeProfile({
          id: 'bbbb2222-2222-2222-2222-222222222222',
          email: 'owner@cafedurga.in',
          role: 'owner',
        });
        const client: IdentityQueryClient = {
          fetchProfileById: async () => ({ data: profile, error: null }),
          fetchActiveMemberships: async () => ({
            data: [makeMembership({ user_id: profile.id, member_role: 'owner', is_active: true })],
            error: null,
          }),
        };
        const identity = await fetchAndValidateIdentity(client, {
          id: profile.id,
          email: 'owner@cafedurga.in',
        });
        assert.equal(identity.ok, true);
        assert.deepEqual(resolveDashboardRoute(identity.profile, identity.memberships), {
          ok: true,
          route: '/owner',
        });
      },
    },
    {
      name: '3. Manager profile with active membership -> /manager',
      fn: async () => {
        const profile = makeProfile({
          id: 'cccc3333-3333-3333-3333-333333333333',
          email: 'manager@cafedurga.in',
          role: 'manager',
        });
        const membership = makeMembership({
          user_id: profile.id,
          member_role: 'manager',
          is_active: true,
        });
        const client: IdentityQueryClient = {
          fetchProfileById: async () => ({ data: profile, error: null }),
          fetchActiveMemberships: async () => ({ data: [membership], error: null }),
        };
        const identity = await fetchAndValidateIdentity(client, {
          id: profile.id,
          email: 'manager@cafedurga.in',
        });
        assert.equal(identity.ok, true);
        assert.equal(identity.memberships.length, 1);
        assert.deepEqual(resolveDashboardRoute(identity.profile, identity.memberships), {
          ok: true,
          route: '/manager',
        });
      },
    },
    {
      name: '4. Missing profile -> visible error, no /manager redirect',
      fn: async () => {
        const userId = 'dddd4444-4444-4444-4444-444444444444';
        const client: IdentityQueryClient = {
          fetchProfileById: async () => ({ data: null, error: null }),
          fetchActiveMemberships: async () => ({ data: [], error: null }),
        };
        const identity = await fetchAndValidateIdentity(client, {
          id: userId,
          email: 'dwijnaranje12@gmail.com',
        });
        assert.equal(identity.ok, false);
        assert.equal(identity.error?.code, 'missing_profile');
        assert.ok(identity.error?.message.includes('public.profiles'));
        assert.ok(identity.error?.message.includes(userId));

        const routeRes = resolveDashboardRoute(identity.profile, identity.memberships);
        assert.equal(routeRes.ok, false);
      },
    },
    {
      name: '5. Profile lookup RLS/permission error -> visible error, no /manager redirect',
      fn: async () => {
        const client: IdentityQueryClient = {
          fetchProfileById: async () => ({
            data: null,
            error: { code: '42501', message: 'permission denied for table profiles' },
          }),
          fetchActiveMemberships: async () => ({ data: [], error: null }),
        };
        const identity = await fetchAndValidateIdentity(client, {
          id: 'eeee5555-5555-5555-5555-555555555555',
          email: 'dwijnaranje12@gmail.com',
        });
        assert.equal(identity.ok, false);
        assert.equal(identity.error?.code, 'rls_permission');
        assert.ok(identity.error?.message.includes('permission denied for table profiles'));
        assert.ok(identity.error?.message.includes('42501'));

        const routeRes = resolveDashboardRoute(identity.profile, identity.memberships);
        assert.equal(routeRes.ok, false);
      },
    },
    {
      name: '6. Inactive/suspended account -> blocked with clear message',
      fn: async () => {
        const suspendedProfile = makeProfile({
          id: 'ffff6666-6666-6666-6666-666666666666',
          email: 'staff@cafedurga.in',
          role: 'owner',
          account_status: 'suspended',
        });
        const client: IdentityQueryClient = {
          fetchProfileById: async () => ({ data: suspendedProfile, error: null }),
          fetchActiveMemberships: async () => ({ data: [], error: null }),
        };
        const identity = await fetchAndValidateIdentity(client, {
          id: suspendedProfile.id,
          email: 'staff@cafedurga.in',
        });
        assert.equal(identity.ok, false);
        assert.equal(identity.error?.code, 'inactive_account');
        assert.ok(identity.error?.message.toLowerCase().includes('suspended'));

        const routeRes = resolveDashboardRoute(suspendedProfile, []);
        assert.equal(routeRes.ok, false);
      },
    },
    {
      name: '7. Invalid password -> visible login error without exposing tokens/secrets',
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
      name: '8. Unrecognized role, email mismatch, and missing migrations -> visible error, no /manager redirect',
      fn: async () => {
        const badRoleRoute = resolveDashboardRoute(
          makeProfile({ role: 'unknown_role' as Profile['role'] }),
          []
        );
        assert.equal(badRoleRoute.ok, false);
        if (!badRoleRoute.ok) assert.equal(badRoleRoute.error.code, 'invalid_role');

        const mismatchProfile = makeProfile({ email: 'other@cafedurga.in' });
        const mismatchRes = await fetchAndValidateIdentity(
          {
            fetchProfileById: async () => ({ data: mismatchProfile, error: null }),
            fetchActiveMemberships: async () => ({ data: [], error: null }),
          },
          { id: mismatchProfile.id, email: 'dwijnaranje12@gmail.com' }
        );
        assert.equal(mismatchRes.ok, false);
        assert.equal(mismatchRes.error?.code, 'email_mismatch');

        const schemaRes = await fetchAndValidateIdentity(
          {
            fetchProfileById: async () => ({
              data: null,
              error: {
                code: 'PGRST205',
                message: "Could not find the table 'public.profiles' in the schema cache",
              },
            }),
            fetchActiveMemberships: async () => ({ data: [], error: null }),
          },
          { id: '11111111-1111-1111-1111-111111111111', email: 'dwijnaranje12@gmail.com' }
        );
        assert.equal(schemaRes.ok, false);
        assert.equal(schemaRes.schemaMissing, true);
        assert.equal(schemaRes.error?.code, 'missing_schema');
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
      console.log(`ALL ${passed} ROLE-ROUTING TESTS PASSED`);
    })
    .catch((err) => {
      console.error('ROLE-ROUTING TEST FAILED:', err);
      process.exit(1);
    });
}
