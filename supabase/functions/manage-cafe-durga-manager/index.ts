import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const CAFE_DURGA_SLUG = 'cafe-durga';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: getCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(
      req,
      { error: 'Edge Function environment variables are not configured.' },
      500
    );
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse(req, { error: 'Authentication required.' }, 401);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse(req, { error: 'Invalid JSON request body.' }, 400);
  }

  // Verify caller JWT strictly via Supabase Auth
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userRes, error: authErr } = await callerClient.auth.getUser();
  if (authErr || !userRes?.user) {
    return jsonResponse(req, { error: 'Invalid or expired authentication session.' }, 401);
  }
  const callerId = userRes.user.id;

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Load Café Durga record and caller authorization from database
  const { data: restaurant, error: restErr } = await adminClient
    .from('restaurants')
    .select('id, owner_id, slug')
    .eq('slug', CAFE_DURGA_SLUG)
    .single();

  if (restErr || !restaurant) {
    return jsonResponse(req, { error: 'Café Durga restaurant record not found.' }, 404);
  }

  const { data: callerProfile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, role, account_status')
    .eq('id', callerId)
    .maybeSingle();

  if (profErr || !callerProfile || callerProfile.account_status !== 'active') {
    return jsonResponse(req, { error: 'Caller account is not active.' }, 403);
  }

  const isSuperAdmin = callerProfile.role === 'super_admin';
  const isOwner = callerProfile.role === 'owner' && restaurant.owner_id === callerId;

  let canManageManagers = false;
  if (!isSuperAdmin && !isOwner) {
    const { data: callerMember } = await adminClient
      .from('restaurant_members')
      .select('is_active, member_role, permissions')
      .eq('restaurant_id', restaurant.id)
      .eq('user_id', callerId)
      .eq('is_active', true)
      .maybeSingle();

    const perms = (callerMember?.permissions ?? {}) as Record<string, unknown>;
    canManageManagers = Boolean(callerMember?.is_active && perms.can_manage_managers === true);
  }

  if (!isSuperAdmin && !isOwner && !canManageManagers) {
    return jsonResponse(
      req,
      { error: 'Forbidden: only the Café Durga owner or an authorized manager can manage staff.' },
      403
    );
  }

  const action = String(body.action ?? 'create');

  // --- ACTION 1: CREATE MANAGER WITH UNIQUE USERNAME + PASSWORD ---
  if (action === 'create') {
    const fullName = String(body.fullName ?? '').trim();
    const username = String(body.username ?? '').trim().toLowerCase();
    const phone = String(body.phone ?? '').trim();
    const password = String(body.password ?? '');
    const confirmPassword = String(body.confirmPassword ?? '');

    if (fullName.length < 2) {
      return jsonResponse(req, { error: 'Manager full name must be at least 2 characters.' }, 400);
    }
    if (!USERNAME_RE.test(username)) {
      return jsonResponse(
        req,
        {
          error:
            'Username must be 3–32 characters using lowercase letters, numbers, dots, underscores, or hyphens.',
        },
        400
      );
    }
    if (password.length < 8) {
      return jsonResponse(req, { error: 'Password must be at least 8 characters long.' }, 400);
    }
    if (password !== confirmPassword) {
      return jsonResponse(req, { error: 'Password and confirm password do not match.' }, 400);
    }

    // Enforce unique manager username
    const { data: existingUsername } = await adminClient
      .from('profiles')
      .select('id')
      .ilike('username', username)
      .maybeSingle();

    if (existingUsername) {
      return jsonResponse(
        req,
        { error: `Username "${username}" is already taken. Please choose a unique username.` },
        409
      );
    }

    // Build internal-only auth email (never exposed on public endpoints)
    const randSuffix = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
    const internalEmail = `mgr.${username.replace(/[^a-z0-9]/g, '')}.${randSuffix}@managers.cafedurga.internal`;

    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email: internalEmail,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        username,
        phone,
      },
    });

    if (createErr || !created.user) {
      return jsonResponse(
        req,
        { error: createErr?.message || 'Unable to provision manager auth account.' },
        400
      );
    }

    const rawPerms = (body.permissions ?? {}) as Record<string, unknown>;
    const sanitizedPerms =
      isSuperAdmin || isOwner
        ? {
            can_manage_orders: rawPerms.can_manage_orders !== false,
            can_update_order_status: rawPerms.can_update_order_status !== false,
            can_complete_orders: Boolean(rawPerms.can_complete_orders),
            can_edit_items: Boolean(rawPerms.can_edit_items),
            can_edit_prices: Boolean(rawPerms.can_edit_prices),
            can_view_analytics: Boolean(rawPerms.can_view_analytics),
            can_manage_managers: Boolean(rawPerms.can_manage_managers),
          }
        : {
            // Delegated managers can only provision base managers with elevated flags FALSE
            can_manage_orders: true,
            can_update_order_status: true,
            can_complete_orders: false,
            can_edit_items: false,
            can_edit_prices: false,
            can_view_analytics: false,
            can_manage_managers: false,
          };

    const { error: upsertProfErr } = await adminClient.from('profiles').upsert(
      {
        id: created.user.id,
        full_name: fullName,
        email: internalEmail,
        username,
        phone,
        role: 'manager',
        account_status: 'active',
      },
      { onConflict: 'id' }
    );

    if (upsertProfErr) {
      await adminClient.auth.admin.deleteUser(created.user.id).catch(() => {});
      const dupMsg = upsertProfErr.message.toLowerCase().includes('username')
        ? `Username "${username}" is already taken.`
        : upsertProfErr.message;
      return jsonResponse(req, { error: dupMsg }, 409);
    }

    const { data: memberRow, error: memberErr } = await adminClient
      .from('restaurant_members')
      .insert({
        restaurant_id: restaurant.id,
        user_id: created.user.id,
        member_role: 'manager',
        display_name: fullName,
        contact_phone: phone,
        permissions: sanitizedPerms,
        is_active: true,
      })
      .select('*, profile:profiles(id, full_name, email, username, phone, role, account_status)')
      .single();

    if (memberErr || !memberRow) {
      await adminClient.auth.admin.deleteUser(created.user.id).catch(() => {});
      return jsonResponse(
        req,
        { error: memberErr?.message || 'Unable to link manager membership to Café Durga.' },
        500
      );
    }

    return jsonResponse(req, { ok: true, member: memberRow }, 201);
  }

  // --- ACTION 2: OWNER PASSWORD RESET FOR MANAGER ---
  if (action === 'reset_password') {
    if (!isSuperAdmin && !isOwner) {
      return jsonResponse(
        req,
        { error: 'Forbidden: only the Café Durga owner can reset manager passwords.' },
        403
      );
    }

    const memberId = String(body.memberId ?? '').trim();
    const newPassword = String(body.newPassword ?? '');
    const confirmPassword = String(body.confirmPassword ?? '');

    if (!memberId) return jsonResponse(req, { error: 'Manager memberId is required.' }, 400);
    if (newPassword.length < 8) {
      return jsonResponse(req, { error: 'New password must be at least 8 characters long.' }, 400);
    }
    if (newPassword !== confirmPassword) {
      return jsonResponse(req, { error: 'New password and confirm password do not match.' }, 400);
    }

    const { data: targetMember, error: targetErr } = await adminClient
      .from('restaurant_members')
      .select('id, user_id, member_role, restaurant_id')
      .eq('id', memberId)
      .eq('restaurant_id', restaurant.id)
      .maybeSingle();

    if (targetErr || !targetMember || targetMember.member_role !== 'manager') {
      return jsonResponse(req, { error: 'Manager account not found for Café Durga.' }, 404);
    }

    if (targetMember.user_id === callerId) {
      return jsonResponse(
        req,
        { error: 'Use your own account settings to change your password.' },
        400
      );
    }

    const { data: targetProfile } = await adminClient
      .from('profiles')
      .select('role')
      .eq('id', targetMember.user_id)
      .maybeSingle();

    if (!targetProfile || targetProfile.role !== 'manager') {
      return jsonResponse(
        req,
        { error: 'Cannot reset password for a non-manager account here.' },
        403
      );
    }

    const { error: resetErr } = await adminClient.auth.admin.updateUserById(targetMember.user_id, {
      password: newPassword,
    });

    if (resetErr) {
      return jsonResponse(
        req,
        { error: resetErr.message || 'Failed to reset manager password.' },
        500
      );
    }

    return jsonResponse(req, { ok: true });
  }

  // --- ACTION 3: ACTIVATE / DEACTIVATE MANAGER (SYNCS PROFILE + MEMBERSHIP) ---
  if (action === 'toggle_status') {
    const memberId = String(body.memberId ?? '').trim();
    const isActive = Boolean(body.isActive);

    if (!memberId) return jsonResponse(req, { error: 'Manager memberId is required.' }, 400);

    const { data: targetMember, error: targetErr } = await adminClient
      .from('restaurant_members')
      .select('id, user_id, member_role, restaurant_id')
      .eq('id', memberId)
      .eq('restaurant_id', restaurant.id)
      .maybeSingle();

    if (targetErr || !targetMember || targetMember.member_role !== 'manager') {
      return jsonResponse(req, { error: 'Manager account not found for Café Durga.' }, 404);
    }

    if (targetMember.user_id === callerId) {
      return jsonResponse(req, { error: 'You cannot change your own active status.' }, 403);
    }

    const { error: profUpdateErr } = await adminClient
      .from('profiles')
      .update({ account_status: isActive ? 'active' : 'inactive' })
      .eq('id', targetMember.user_id)
      .eq('role', 'manager');

    if (profUpdateErr) {
      return jsonResponse(req, { error: profUpdateErr.message }, 500);
    }

    const { data: updatedMember, error: memUpdateErr } = await adminClient
      .from('restaurant_members')
      .update({ is_active: isActive })
      .eq('id', targetMember.id)
      .select('*, profile:profiles(id, full_name, email, username, phone, role, account_status)')
      .single();

    if (memUpdateErr || !updatedMember) {
      return jsonResponse(
        req,
        { error: memUpdateErr?.message || 'Failed to update manager status.' },
        500
      );
    }

    return jsonResponse(req, { ok: true, member: updatedMember });
  }

  return jsonResponse(req, { error: `Unsupported action: ${action}` }, 400);
});
