import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyAuthSignInError,
  dashboardRouteForRole,
  evaluateDashboardAccess,
  fetchAndValidateIdentity,
  hasActiveCafeDurgaMembership,
  isAssignedCafeDurgaOwner,
  isAuthorizedCafeDurgaManager,
  isAuthorizedSuperAdmin,
  loginRouteForDashboard,
  loginRouteForRole,
  resolveDashboardRoute,
  sanitizeDiagnosticMessage,
  validatePortalRoleAccess,
  type IdentityQueryClient,
} from './authRouting.ts';
import {
  buildTableMenuPath,
  buildWhatsAppOrderMessage,
  buildWhatsAppUrl,
  isValidIndianPhone,
  normalizeWhatsAppNumber,
} from './whatsapp.ts';
import { getAbsoluteTableUrl, normalizePublicOrigin } from './qr.ts';
import {
  CAFE_DURGA_SLUG,
  DEFAULT_MANAGER_PERMISSIONS,
  formatINR,
  type FoodType,
  type PlacedOrderResult,
  type Profile,
  type RestaurantMember,
} from '../types.ts';

const NOW = '2026-12-02T00:00:00.000Z';
const CAFE_DURGA_RESTAURANT_ID = '33333333-3333-3333-3333-333333333333';
const REPO_ROOT = process.cwd();

interface ParsedSeedCategory {
  name: string;
  isActive: boolean;
  isExtras: boolean;
}

interface ParsedSeedItem {
  category: string;
  name: string;
  description: string;
  price: number;
  foodType: FoodType;
  isExtraCharge: boolean;
}

function parseSeedMigration(): {
  categories: ParsedSeedCategory[];
  items: ParsedSeedItem[];
} {
  const seedPath = path.join(REPO_ROOT, 'supabase/migrations/004_cafe_durga_seed.sql');
  const sql = fs.readFileSync(seedPath, 'utf8');

  const categories: ParsedSeedCategory[] = [];
  const catBlockMatch = sql.match(
    /INSERT INTO public\.menu_categories[\s\S]*?VALUES([\s\S]*?)ON CONFLICT/
  );
  assert.ok(catBlockMatch, 'Could not find menu_categories INSERT block in 004_cafe_durga_seed.sql');
  const catRegex =
    /\(v_rest_id,\s*'((?:[^']|'')+)',\s*'((?:[^']|'')*)',\s*(\d+),\s*(TRUE|FALSE),\s*(TRUE|FALSE)\)/g;
  for (const m of catBlockMatch[1].matchAll(catRegex)) {
    categories.push({
      name: m[1].replace(/''/g, "'"),
      isActive: m[4] === 'TRUE',
      isExtras: m[5] === 'TRUE',
    });
  }

  const items: ParsedSeedItem[] = [];
  const sections = sql.split(
    /SELECT id INTO v_cat_id FROM public\.menu_categories WHERE restaurant_id = v_rest_id AND name = '/
  );
  for (let i = 1; i < sections.length; i++) {
    const section = sections[i];
    const catNameEnd = section.indexOf("';");
    assert.ok(catNameEnd > 0, 'Malformed category lookup in seed SQL');
    const categoryName = section.slice(0, catNameEnd).replace(/''/g, "'");
    const valuesMatch = section.match(/VALUES([\s\S]*?)ON CONFLICT/);
    assert.ok(valuesMatch, `Missing VALUES block for category ${categoryName}`);
    const rowRegex =
      /\(v_rest_id,\s*v_cat_id,\s*'((?:[^']|'')+)',\s*'((?:[^']|'')*)',\s*(\d+(?:\.\d+)?),\s*'(veg|non_veg|egg)',\s*(TRUE|FALSE),\s*(TRUE|FALSE),\s*(TRUE|FALSE),\s*'((?:[^']|'')*)',\s*(\d+)\)/g;
    for (const r of valuesMatch[1].matchAll(rowRegex)) {
      items.push({
        category: categoryName,
        name: r[1].replace(/''/g, "'"),
        description: r[2].replace(/''/g, "'"),
        price: Number(r[3]),
        foodType: r[4] as FoodType,
        isExtraCharge: r[6] === 'TRUE',
      });
    }
  }

  return { categories, items };
}

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
      out.push(full);
    }
  }
  return out;
}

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

export async function runCafeDurgaVerificationSuite(): Promise<{
  passed: number;
  results: string[];
}> {
  const seed = parseSeedMigration();
  const mig002 = fs.readFileSync(
    path.join(REPO_ROOT, 'supabase/migrations/002_cafe_durga_rls_and_rpcs.sql'),
    'utf8'
  );
  const mig006 = fs.readFileSync(
    path.join(REPO_ROOT, 'supabase/migrations/006_remove_subscription_dependency.sql'),
    'utf8'
  );

  const cases: Array<{ name: string; fn: () => Promise<void> | void }> = [
    {
      name: '1. Public /menu loads without any subscription record (migration 006 removes subscriptions check)',
      fn: () => {
        const fnMatch = mig006.match(
          /CREATE OR REPLACE FUNCTION public\.has_active_subscription\(p_restaurant_id UUID\)[\s\S]*?\$\$;/
        );
        assert.ok(fnMatch, '006 must replace public.has_active_subscription(UUID)');
        assert.ok(
          !fnMatch[0].includes('public.subscriptions'),
          'has_active_subscription must not query public.subscriptions'
        );
        assert.ok(
          fnMatch[0].includes('FROM public.restaurants r') && fnMatch[0].includes('r.is_active = TRUE'),
          'has_active_subscription must check restaurants.is_active = TRUE'
        );
        assert.ok(
          mig006.includes('GRANT EXECUTE ON FUNCTION public.get_public_restaurant_menu(TEXT, TEXT) TO anon, authenticated;'),
          'get_public_restaurant_menu must remain executable by anon and authenticated'
        );
      },
    },
    {
      name: '2. All 18 active Café Durga categories and 162 active menu items (156 dishes + 6 extras) exist without duplicates',
      fn: () => {
        assert.equal(seed.categories.length, 18);
        assert.ok(seed.categories.every((c) => c.isActive));
        assert.equal(seed.items.length, 162);

        const regularDishes = seed.items.filter((i) => !i.isExtraCharge);
        const extraCharges = seed.items.filter((i) => i.isExtraCharge);
        assert.equal(regularDishes.length, 156);
        assert.equal(extraCharges.length, 6);

        const seenKeys = new Set<string>();
        for (const item of seed.items) {
          assert.ok(item.price > 0, `Expected positive price for ${item.name}`);
          const key = `${item.category.toLowerCase()}::${item.name.trim().toLowerCase()}`;
          assert.ok(!seenKeys.has(key), `Duplicate menu item detected: ${key}`);
          seenKeys.add(key);
        }
      },
    },
    {
      name: '3. Category filtering accurately partitions Café Durga dishes',
      fn: () => {
        const beverages = seed.items.filter((i) => i.category === 'Beverages');
        const southIndian = seed.items.filter((i) => i.category === 'South Indian');
        const pavBhaji = seed.items.filter((i) => i.category === 'Pav Bhaji');
        const extra = seed.items.filter((i) => i.category === 'Extra');
        assert.equal(beverages.length, 22);
        assert.equal(southIndian.length, 20);
        assert.equal(pavBhaji.length, 7);
        assert.equal(extra.length, 4);
      },
    },
    {
      name: '4. Dish search finds items case-insensitively across categories',
      fn: () => {
        const search = (q: string) =>
          seed.items.filter(
            (i) =>
              i.name.toLowerCase().includes(q.toLowerCase()) ||
              i.description.toLowerCase().includes(q.toLowerCase())
          );
        assert.ok(search('cold coffee').some((i) => i.name === 'Cold Coffee' && i.price === 50));
        assert.ok(search('masala dosa').some((i) => i.name === 'Masala Dosa' && i.price === 75));
        assert.ok(search('chicken thali').some((i) => i.name === 'Chicken Thali' && i.price === 190));
      },
    },
    {
      name: '5. Veg / Non-Veg / Egg dietary filtering covers all three food types',
      fn: () => {
        const veg = seed.items.filter((i) => i.foodType === 'veg');
        const nonVeg = seed.items.filter((i) => i.foodType === 'non_veg');
        const egg = seed.items.filter((i) => i.foodType === 'egg');
        assert.ok(veg.length > 100, 'Expected majority veg dishes');
        assert.ok(nonVeg.length >= 10, 'Expected non-veg dishes');
        assert.ok(egg.length >= 10, 'Expected egg dishes');
        assert.equal(veg.length + nonVeg.length + egg.length, 162);
      },
    },
    {
      name: '6. Cart subtotal, extra charges, and grand total calculations match INR formatting',
      fn: () => {
        const coldCoffee = seed.items.find((i) => i.name === 'Cold Coffee')!;
        const pavBhaji = seed.items.find((i) => i.name === 'Pav Bhaji')!;
        const extraPav = seed.items.find((i) => i.name === 'Extra Pav (Pav Bhaji 1 Jodi)')!;
        const cart = [
          { item: coldCoffee, quantity: 2 },
          { item: pavBhaji, quantity: 1 },
          { item: extraPav, quantity: 1 },
        ];
        const subtotal = cart
          .filter((l) => !l.item.isExtraCharge)
          .reduce((sum, l) => sum + l.item.price * l.quantity, 0);
        const extras = cart
          .filter((l) => l.item.isExtraCharge)
          .reduce((sum, l) => sum + l.item.price * l.quantity, 0);
        const total = subtotal + extras;
        assert.equal(subtotal, 210);
        assert.equal(extras, 20);
        assert.equal(total, 230);
        assert.equal(formatINR(total), '₹230');
      },
    },
    {
      name: '7. Public order placement (place_public_order) is callable by anon without subscription dependency',
      fn: () => {
        assert.ok(
          mig006.includes(
            'GRANT EXECUTE ON FUNCTION public.place_public_order(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) TO anon, authenticated;'
          )
        );
        assert.ok(
          !mig006.toLowerCase().includes('drop table'),
          'Migration 006 must be strictly non-destructive'
        );
      },
    },
    {
      name: '8. Authoritative order totals are computed strictly from database menu_items.price in place_public_order',
      fn: () => {
        assert.ok(
          mig002.includes('FROM public.menu_items mi') &&
            mig002.includes('v_line_total := ROUND((v_menu_item.price * v_qty)::numeric, 2);'),
          'place_public_order must compute line totals from public.menu_items.price on the server'
        );
      },
    },
    {
      name: '9. Deactivating Café Durga (restaurants.is_active = false) still blocks public menu and ordering',
      fn: () => {
        assert.ok(mig002.includes('IF NOT v_restaurant.is_active THEN'));
        assert.ok(mig002.includes('IF NOT FOUND OR NOT v_restaurant.is_active THEN'));
        assert.ok(mig006.includes('AND r.is_active = TRUE'));
        const menuPage = fs.readFileSync(path.join(REPO_ROOT, 'src/pages/MenuPage.tsx'), 'utf8');
        const cartPage = fs.readFileSync(path.join(REPO_ROOT, 'src/pages/CartPage.tsx'), 'utf8');
        assert.ok(menuPage.includes("menuData?.status === 'inactive'"));
        assert.ok(cartPage.includes("menuMeta?.status === 'inactive'"));
      },
    },
    {
      name: '10. Super Admin login (/admin_login -> /admin) preserves dwijnaranje12@gmail.com and blocks other roles',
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
        const mgrAttempt = validatePortalRoleAccess(
          'super_admin',
          makeProfile({ role: 'manager', email: 'mgr@cafedurga.in' }),
          []
        );
        assert.equal(mgrAttempt.ok, false);
      },
    },
    {
      name: '11. Owner login (/owner-login -> /owner) enforces active Café Durga ownership and blocks other portals',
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
        assert.equal(validatePortalRoleAccess('super_admin', profile, []).ok, false);
        assert.equal(validatePortalRoleAccess('manager', profile, []).ok, false);
        assert.equal(
          validatePortalRoleAccess(
            'owner',
            makeProfile({ id: '99999999-9999-9999-9999-999999999999', role: 'owner', email: 'other@cafedurga.in' }),
            [],
            ownerId
          ).ok,
          false
        );
      },
    },
    {
      name: '12. Manager login (/manager_login -> /manager) uses Supabase Auth email+password, active membership & least-privilege defaults',
      fn: async () => {
        const mgrId = 'cccc3333-3333-3333-3333-333333333333';
        const profile = makeProfile({
          id: mgrId,
          email: 'manager@cafedurga.in',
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
        assert.equal(dashboardRouteForRole('manager'), '/manager');
        assert.equal(hasActiveCafeDurgaMembership(identity.memberships, 'manager'), true);
        assert.deepEqual(
          validatePortalRoleAccess('manager', identity.profile, identity.memberships),
          { ok: true, route: '/manager' }
        );

        // Inactive or revoked manager is blocked
        const revoked = validatePortalRoleAccess('manager', profile, [
          makeMembership({ user_id: mgrId, is_active: false }),
        ]);
        assert.equal(revoked.ok, false);
        if (!revoked.ok) assert.equal(revoked.error.code, 'inactive_membership');

        // Default manager permissions disable elevated actions
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_manage_orders, true);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_update_order_status, true);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_edit_prices, false);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_edit_items, false);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_complete_orders, false);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_view_analytics, false);
        assert.equal(DEFAULT_MANAGER_PERMISSIONS.can_manage_managers, false);

        // Verify ManagerLoginPage uses standard signInForRole(..., 'manager') with zero PIN/Edge Function bypass
        const mgrLoginSrc = fs.readFileSync(
          path.join(REPO_ROOT, 'src/pages/ManagerLoginPage.tsx'),
          'utf8'
        );
        assert.ok(mgrLoginSrc.includes("signInForRole(cleanEmail, password, 'manager')"));
        assert.ok(!mgrLoginSrc.includes('functions.invoke'));
      },
    },
    {
      name: '13. QR table ordering builds valid locked table menu URLs (?restaurant=cafe-durga&table=1)',
      fn: () => {
        assert.equal(buildTableMenuPath('cafe-durga', 1), '/menu?restaurant=cafe-durga&table=1');
        assert.equal(
          buildTableMenuPath('cafe-durga', 4, 2),
          '/menu?restaurant=cafe-durga&table=4&v=2'
        );
        assert.equal(
          normalizePublicOrigin('https://cafedurga.vercel.app/menu'),
          'https://cafedurga.vercel.app'
        );
        assert.equal(
          getAbsoluteTableUrl('cafe-durga', 1, 1, 'https://cafedurga.vercel.app'),
          'https://cafedurga.vercel.app/menu?restaurant=cafe-durga&table=1'
        );
      },
    },
    {
      name: '14. WhatsApp ordering formats phone numbers, message body, and wa.me URL accurately',
      fn: () => {
        assert.equal(normalizeWhatsAppNumber('9090149595'), '919090149595');
        assert.equal(isValidIndianPhone('9090149595'), true);
        assert.equal(isValidIndianPhone('12345'), false);

        const order: PlacedOrderResult = {
          order_id: 'order-1',
          order_code: 'CD-20261202-0001',
          tracking_token: 'tok-1234',
          restaurant_name: 'Café Durga',
          branch_name: 'Hinjawadi Branch',
          whatsapp_number: '919090149595',
          whatsapp_order_prefix: 'NEW ORDER - CAFE DURGA',
          table_number: 3,
          table_name: 'Table 03',
          customer_name: 'Rohan Kulkarni',
          customer_phone: '9876543210',
          special_instructions: 'Less sugar',
          subtotal_amount: 160,
          extras_amount: 20,
          total_amount: 180,
          status: 'pending',
          created_at: NOW,
          items: [
            {
              menu_item_id: 'item-1',
              name: 'Cold Coffee',
              unit_price: 50,
              is_extra_charge: false,
              quantity: 1,
              line_total: 50,
            },
            {
              menu_item_id: 'item-2',
              name: 'Pav Bhaji',
              unit_price: 110,
              is_extra_charge: false,
              quantity: 1,
              line_total: 110,
            },
            {
              menu_item_id: 'item-3',
              name: 'Extra Pav (Pav Bhaji 1 Jodi)',
              unit_price: 20,
              is_extra_charge: true,
              quantity: 1,
              line_total: 20,
            },
          ],
        };

        const msg = buildWhatsAppOrderMessage(order, '₹');
        assert.ok(msg.includes('NEW ORDER - CAFE DURGA'));
        assert.ok(msg.includes('Order ID: CD-20261202-0001'));
        assert.ok(msg.includes('Table: 03'));
        assert.ok(msg.includes('GRAND TOTAL: ₹180'));
        const url = buildWhatsAppUrl(order.whatsapp_number, msg);
        assert.ok(url.startsWith('https://wa.me/919090149595?text='));
      },
    },
    {
      name: '15. Zero subscription UI, zero ₹5,000 pricing, and zero undeployed Edge Function calls remain in src/',
      fn: () => {
        const files = walkSourceFiles(path.join(REPO_ROOT, 'src'));
        for (const file of files) {
          const content = fs.readFileSync(file, 'utf8');
          assert.ok(
            !content.includes('subscription_inactive'),
            `Found leftover subscription_inactive in ${file}`
          );
          assert.ok(
            !content.includes('functions.invoke'),
            `Found undeployed Edge Function invocation in ${file}`
          );
          assert.ok(
            !content.includes('admin_manage_subscription'),
            `Found leftover admin_manage_subscription in ${file}`
          );
          assert.ok(
            !content.includes('isSubscriptionActive'),
            `Found leftover isSubscriptionActive in ${file}`
          );
          assert.ok(!content.includes('₹5,000'), `Found leftover ₹5,000 fee in ${file}`);
        }
      },
    },
    {
      name: '16. Auth errors, missing profile, RLS 42501, and unknown role never fall back to /manager or leak tokens',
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

        const authErr = classifyAuthSignInError({
          message: 'Invalid login credentials',
          status: 400,
        });
        assert.equal(authErr.code, 'invalid_credentials');

        const sanitized = sanitizeDiagnosticMessage(
          'Failed Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature123456 sb_secret_abc123'
        );
        assert.ok(!sanitized.includes('eyJhbGci'));
        assert.ok(!sanitized.includes('sb_secret_abc123'));
      },
    },
    {
      name: '17. Centralized route guard enforces strict /admin, /owner, /manager isolation and cross-role redirects',
      fn: () => {
        const superAdmin = makeProfile({
          id: 'aaaa1111-1111-1111-1111-111111111111',
          role: 'super_admin',
          account_status: 'active',
        });
        const owner = makeProfile({
          id: 'bbbb2222-2222-2222-2222-222222222222',
          email: 'owner@cafedurga.in',
          role: 'owner',
          account_status: 'active',
        });
        const ownerMembership = makeMembership({
          user_id: owner.id,
          member_role: 'owner',
          is_active: true,
        });
        const manager = makeProfile({
          id: 'cccc3333-3333-3333-3333-333333333333',
          email: 'manager@cafedurga.in',
          role: 'manager',
          account_status: 'active',
        });
        const managerMembership = makeMembership({
          user_id: manager.id,
          member_role: 'manager',
          is_active: true,
        });

        // Unauthenticated visitors redirect to matching role login page
        assert.deepEqual(evaluateDashboardAccess('/admin', null, [], null), {
          status: 'redirect_login',
          to: '/admin_login',
          shouldSignOut: false,
        });
        assert.deepEqual(evaluateDashboardAccess('/owner', null, [], null), {
          status: 'redirect_login',
          to: '/owner-login',
          shouldSignOut: false,
        });
        assert.deepEqual(evaluateDashboardAccess('/manager', null, [], null), {
          status: 'redirect_login',
          to: '/manager_login',
          shouldSignOut: false,
        });
        assert.equal(loginRouteForDashboard('/admin'), '/admin_login');
        assert.equal(loginRouteForDashboard('/owner'), '/owner-login');
        assert.equal(loginRouteForDashboard('/manager'), '/manager_login');

        // Super Admin: /admin allowed, /owner and /manager redirect to /admin
        assert.equal(isAuthorizedSuperAdmin(superAdmin), true);
        assert.deepEqual(evaluateDashboardAccess('/admin', superAdmin, [], null), {
          status: 'allow',
        });
        assert.deepEqual(evaluateDashboardAccess('/owner', superAdmin, [], null), {
          status: 'redirect_own_dashboard',
          to: '/admin',
        });
        assert.deepEqual(evaluateDashboardAccess('/manager', superAdmin, [], null), {
          status: 'redirect_own_dashboard',
          to: '/admin',
        });

        // Owner assigned via restaurants.owner_id OR active owner membership: /owner allowed, others redirect to /owner
        assert.equal(isAssignedCafeDurgaOwner(owner, [], owner.id), true);
        assert.equal(isAssignedCafeDurgaOwner(owner, [ownerMembership], null), true);
        assert.equal(isAssignedCafeDurgaOwner(owner, [], 'other-owner-id'), false);
        assert.deepEqual(evaluateDashboardAccess('/owner', owner, [], owner.id), {
          status: 'allow',
        });
        assert.deepEqual(evaluateDashboardAccess('/owner', owner, [ownerMembership], null), {
          status: 'allow',
        });
        assert.deepEqual(evaluateDashboardAccess('/admin', owner, [], owner.id), {
          status: 'redirect_own_dashboard',
          to: '/owner',
        });
        assert.deepEqual(evaluateDashboardAccess('/manager', owner, [], owner.id), {
          status: 'redirect_own_dashboard',
          to: '/owner',
        });

        // Unassigned owner is denied and signed out
        const unassignedOwnerDecision = evaluateDashboardAccess('/owner', owner, [], 'someone-else');
        assert.equal(unassignedOwnerDecision.status, 'redirect_login');
        if (unassignedOwnerDecision.status === 'redirect_login') {
          assert.equal(unassignedOwnerDecision.to, '/owner-login');
          assert.equal(unassignedOwnerDecision.shouldSignOut, true);
        }

        // Manager with active Café Durga membership: /manager allowed, /admin and /owner redirect to /manager
        assert.equal(isAuthorizedCafeDurgaManager(manager, [managerMembership]), true);
        assert.deepEqual(evaluateDashboardAccess('/manager', manager, [managerMembership], null), {
          status: 'allow',
        });
        assert.deepEqual(evaluateDashboardAccess('/admin', manager, [managerMembership], null), {
          status: 'redirect_own_dashboard',
          to: '/manager',
        });
        assert.deepEqual(evaluateDashboardAccess('/owner', manager, [managerMembership], null), {
          status: 'redirect_own_dashboard',
          to: '/manager',
        });

        // Revoked / inactive manager is denied and signed out
        const revokedDecision = evaluateDashboardAccess(
          '/manager',
          manager,
          [{ ...managerMembership, is_active: false }],
          null
        );
        assert.equal(revokedDecision.status, 'redirect_login');
        if (revokedDecision.status === 'redirect_login') {
          assert.equal(revokedDecision.to, '/manager_login');
          assert.equal(revokedDecision.shouldSignOut, true);
        }

        // Suspended Super Admin is denied
        const suspendedAdmin = evaluateDashboardAccess(
          '/admin',
          { ...superAdmin, account_status: 'suspended' },
          [],
          null
        );
        assert.equal(suspendedAdmin.status, 'redirect_login');
        if (suspendedAdmin.status === 'redirect_login') {
          assert.equal(suspendedAdmin.shouldSignOut, true);
        }

        // Verify App.tsx wraps /admin, /owner, /manager with ProtectedDashboardRoute
        const appSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/App.tsx'), 'utf8');
        assert.ok(appSrc.includes('ProtectedDashboardRoute'));
        assert.ok(appSrc.includes('targetRoute="/admin"'));
        assert.ok(appSrc.includes('targetRoute="/owner"'));
        assert.ok(appSrc.includes('targetRoute="/manager"'));

        // Verify AdminPortal does not link Super Admin to /owner and OwnerDashboard does not allow super_admin
        const adminPortalSrc = fs.readFileSync(
          path.join(REPO_ROOT, 'src/pages/AdminPortal.tsx'),
          'utf8'
        );
        const ownerDashSrc = fs.readFileSync(
          path.join(REPO_ROOT, 'src/pages/OwnerDashboard.tsx'),
          'utf8'
        );
        assert.ok(!adminPortalSrc.includes("onNavigate('/owner')"));
        assert.ok(!ownerDashSrc.includes("profile?.role === 'super_admin'"));
      },
    },
    {
      name: '18. Migration 007 enforces strict DB RBAC, fixes order_status_history restaurant_id, and protects staff RPCs',
      fn: () => {
        const mig007 = fs.readFileSync(
          path.join(REPO_ROOT, 'supabase/migrations/007_rbac_and_staff_management.sql'),
          'utf8'
        );
        assert.ok(mig007.includes("AND p.role = 'owner'"), 'is_restaurant_owner must require role = owner');
        assert.ok(
          mig007.includes("AND rm.member_role = 'owner'") && mig007.includes('AND rm.is_active = TRUE'),
          'is_restaurant_owner must recognize active owner membership'
        );
        assert.ok(
          mig007.includes('INSERT INTO public.order_status_history') &&
            mig007.includes('v_order.restaurant_id'),
          'update_order_workflow must populate NOT NULL restaurant_id in order_status_history'
        );
        assert.ok(
          mig007.includes('Cannot assign a Super Admin account as the Restaurant Owner'),
          'admin_assign_restaurant_owner must reject super_admin target'
        );
        assert.ok(
          mig007.includes('CREATE OR REPLACE FUNCTION public.admin_update_account_status'),
          'migration 007 must define admin_update_account_status RPC'
        );
        assert.ok(
          mig007.includes('CREATE OR REPLACE FUNCTION public.admin_remove_restaurant_owner'),
          'migration 007 must define admin_remove_restaurant_owner RPC'
        );
        assert.ok(
          mig007.includes('trg_restaurant_members_protect_delete'),
          'migration 007 must protect restaurant_members against unauthorized owner/self deletion'
        );
        assert.ok(
          mig007.includes('trg_restaurants_protect_owner_id'),
          'migration 007 must protect restaurants.owner_id from non-super-admin edits'
        );
      },
    },
    {
      name: '19. Owner cannot assign a Manager through UI or direct RPC (migration 008 enforces Super Admin-only staff assignment)',
      fn: () => {
        const ownerDashSrc = fs.readFileSync(
          path.join(REPO_ROOT, 'src/pages/OwnerDashboard.tsx'),
          'utf8'
        );
        const forbiddenOwnerTokens = [
          'owner_assign_manager',
          'ownerAssignManager',
          'adminAssignManager',
          'adminUpdateManagerAssignment',
          'adminRevokeManagerAssignment',
          'fetchRestaurantManagers',
          'updateManagerMember',
          'revokeManagerMember',
          'handleAssignManager',
          'handleRevokeManager',
          'handleToggleManagerPermission',
          'handleToggleManagerActive',
          "tab === 'managers'",
          "id: 'managers'",
        ];
        for (const token of forbiddenOwnerTokens) {
          assert.ok(
            !ownerDashSrc.includes(token),
            `OwnerDashboard.tsx must not contain manager assignment token: ${token}`
          );
        }

        const mig008 = fs.readFileSync(
          path.join(REPO_ROOT, 'supabase/migrations/008_super_admin_only_staff_assignment.sql'),
          'utf8'
        );
        const ownerAssignFnMatch = mig008.match(
          /CREATE OR REPLACE FUNCTION public\.owner_assign_manager\([\s\S]*?\$\$;/
        );
        assert.ok(ownerAssignFnMatch, 'Migration 008 must replace public.owner_assign_manager');
        const ownerAssignBody = ownerAssignFnMatch[0];
        assert.ok(
          ownerAssignBody.includes('IF NOT public.is_super_admin() THEN'),
          'owner_assign_manager must require public.is_super_admin() unconditionally'
        );
        assert.ok(
          !ownerAssignBody.includes('is_restaurant_owner'),
          'owner_assign_manager must not allow public.is_restaurant_owner() as an authorization alternative'
        );
        assert.ok(
          !ownerAssignBody.includes('manager_has_permission'),
          'owner_assign_manager must not allow manager_has_permission() as an authorization alternative'
        );
        assert.ok(
          ownerAssignBody.includes('INNER JOIN auth.users u ON u.id = p.id'),
          'owner_assign_manager must verify an actual auth.users + public.profiles account'
        );
        assert.ok(
          mig008.includes('REVOKE ALL ON FUNCTION public.owner_assign_manager(UUID, TEXT, TEXT, TEXT, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;') &&
            mig008.includes('GRANT EXECUTE ON FUNCTION public.owner_assign_manager(UUID, TEXT, TEXT, TEXT, JSONB, BOOLEAN) TO authenticated;'),
          'Migration 008 must revoke and re-grant execute privileges on owner_assign_manager appropriately'
        );

        // Direct INSERT, UPDATE, DELETE on restaurant_members restricted strictly to Super Admin via RLS & triggers
        assert.ok(mig008.includes('CREATE POLICY "restaurant_members_insert_super_admin_only"'));
        assert.ok(mig008.includes('CREATE POLICY "restaurant_members_update_super_admin_only"'));
        assert.ok(mig008.includes('CREATE POLICY "restaurant_members_delete_super_admin_only"'));
        assert.ok(mig008.includes('trg_restaurant_members_protect_escalation'));
        assert.ok(mig008.includes('trg_restaurant_members_protect_delete'));
      },
    },
    {
      name: '20. Manager cannot assign another Manager through UI, direct table writes, or RPCs',
      fn: () => {
        const mgrDashSrc = fs.readFileSync(
          path.join(REPO_ROOT, 'src/pages/ManagerDashboard.tsx'),
          'utf8'
        );
        const forbiddenManagerTokens = [
          'owner_assign_manager',
          'ownerAssignManager',
          'adminAssignManager',
          'fetchRestaurantManagers',
          'updateManagerMember',
          'revokeManagerMember',
          'handleAddPeerManager',
          "tab === 'team'",
          "id: 'team'",
          'can_manage_managers',
        ];
        for (const token of forbiddenManagerTokens) {
          assert.ok(
            !mgrDashSrc.includes(token),
            `ManagerDashboard.tsx must not contain peer-manager assignment token: ${token}`
          );
        }

        const mig008 = fs.readFileSync(
          path.join(REPO_ROOT, 'supabase/migrations/008_super_admin_only_staff_assignment.sql'),
          'utf8'
        );
        assert.ok(
          mig008.includes("'can_manage_managers', FALSE") &&
            mig008.includes("jsonb_set(NEW.permissions, '{can_manage_managers}', 'false'::jsonb, TRUE)"),
          'Migration 008 must force can_manage_managers = FALSE for all manager rows'
        );
        assert.ok(
          mig008.includes('CREATE OR REPLACE FUNCTION public.admin_update_manager_assignment') &&
            mig008.includes('CREATE OR REPLACE FUNCTION public.admin_revoke_manager_assignment'),
          'Migration 008 must gate manager update and revocation strictly inside Super Admin RPCs'
        );
      },
    },
    {
      name: '21. Only Super Admin UI can assign Owner/Manager and displays verified Hotel Staff directory',
      fn: () => {
        const dataSvcSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/dataService.ts'), 'utf8');
        assert.ok(!dataSvcSrc.includes('export async function ownerAssignManager'));
        assert.ok(!dataSvcSrc.includes('export async function fetchRestaurantManagers'));
        assert.ok(!dataSvcSrc.includes('export async function updateManagerMember'));
        assert.ok(!dataSvcSrc.includes('export async function revokeManagerMember'));
        assert.ok(dataSvcSrc.includes("client.rpc('admin_get_verified_profiles')"));

        // Verify AdminPortal is the ONLY page calling staff assignment wrappers
        const staffFnNames = [
          'adminAssignOwner',
          'adminRemoveOwner',
          'adminAssignManager',
          'adminUpdateManagerAssignment',
          'adminRevokeManagerAssignment',
        ];
        const allSrcFiles = walkSourceFiles(path.join(REPO_ROOT, 'src'));
        for (const file of allSrcFiles) {
          const rel = path.relative(REPO_ROOT, file);
          if (rel === 'src/lib/dataService.ts' || rel === 'src/pages/AdminPortal.tsx') continue;
          const content = fs.readFileSync(file, 'utf8');
          for (const fnName of staffFnNames) {
            assert.ok(
              !content.includes(fnName),
              `Only AdminPortal.tsx may invoke ${fnName}; found in ${rel}`
            );
          }
        }

        // Verify Hotel Staff table columns and separate Assigned vs Eligible Registered Users sections
        const adminPortalSrc = fs.readFileSync(
          path.join(REPO_ROOT, 'src/pages/AdminPortal.tsx'),
          'utf8'
        );
        for (const requiredColumn of [
          'Name',
          'Email',
          'Role',
          'Assigned Restaurant',
          'Assignment Status',
          'Account Status',
        ]) {
          assert.ok(
            adminPortalSrc.includes(`>${requiredColumn}</th>`),
            `AdminPortal Hotel Staff table missing required column: ${requiredColumn}`
          );
        }
        assert.ok(adminPortalSrc.includes('Assigned Hotel Staff (Owner &amp; Managers)'));
        assert.ok(adminPortalSrc.includes('Eligible Registered Users (Unassigned)'));
        assert.ok(
          adminPortalSrc.includes('isAuthorizedSuperAdmin(profile)'),
          'AdminPortal must require active super_admin role'
        );
      },
    },
    {
      name: '22. Unassigned accounts cannot access /admin, /owner, or /manager dashboards',
      fn: () => {
        const unassignedOwner = makeProfile({
          id: 'dddd4444-4444-4444-4444-444444444444',
          email: 'unassigned.owner@cafedurga.in',
          role: 'owner',
          account_status: 'active',
        });
        const unassignedManager = makeProfile({
          id: 'eeee5555-5555-5555-5555-555555555555',
          email: 'unassigned.mgr@cafedurga.in',
          role: 'manager',
          account_status: 'active',
        });
        const inactiveManager = makeMembership({
          user_id: unassignedManager.id,
          member_role: 'manager',
          is_active: false,
        });

        // Unassigned owner blocked from /owner, /manager, /admin
        for (const target of ['/owner', '/manager', '/admin'] as const) {
          const decision = evaluateDashboardAccess(target, unassignedOwner, [], 'different-owner-id');
          assert.equal(decision.status, 'redirect_login', `Unassigned owner must be blocked from ${target}`);
          if (decision.status === 'redirect_login') {
            assert.equal(decision.shouldSignOut, true);
          }
        }
        assert.equal(resolveDashboardRoute(unassignedOwner, [], 'different-owner-id').ok, false);
        assert.equal(
          validatePortalRoleAccess('owner', unassignedOwner, [], 'different-owner-id').ok,
          false
        );

        // Unassigned manager (no membership rows) blocked from /manager, /owner, /admin
        for (const target of ['/manager', '/owner', '/admin'] as const) {
          const decision = evaluateDashboardAccess(target, unassignedManager, [], null);
          assert.equal(decision.status, 'redirect_login', `Unassigned manager must be blocked from ${target}`);
          if (decision.status === 'redirect_login') {
            assert.equal(decision.shouldSignOut, true);
          }
        }
        assert.equal(resolveDashboardRoute(unassignedManager, [], null).ok, false);
        assert.equal(validatePortalRoleAccess('manager', unassignedManager, []).ok, false);

        // Deactivated manager membership also blocked from all dashboards
        for (const target of ['/manager', '/owner', '/admin'] as const) {
          const decision = evaluateDashboardAccess(target, unassignedManager, [inactiveManager], null);
          assert.equal(decision.status, 'redirect_login', `Inactive manager must be blocked from ${target}`);
        }
        assert.equal(resolveDashboardRoute(unassignedManager, [inactiveManager], null).ok, false);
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
  runCafeDurgaVerificationSuite()
    .then(({ passed, results }) => {
      for (const line of results) console.log(line);
      console.log(`ALL ${passed} CAFÉ DURGA SINGLE-RESTAURANT VERIFICATION TESTS PASSED`);
    })
    .catch((err) => {
      console.error('CAFÉ DURGA VERIFICATION TEST FAILED:', err);
      process.exit(1);
    });
}
