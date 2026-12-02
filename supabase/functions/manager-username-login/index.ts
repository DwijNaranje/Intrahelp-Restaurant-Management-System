import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';

const CAFE_DURGA_SLUG = 'cafe-durga';
const GENERIC_INVALID_ERROR = 'Invalid manager username or password.';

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
    return jsonResponse(req, { error: 'Server authentication service is not configured.' }, 500);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse(req, { error: 'Invalid JSON request body.' }, 400);
  }

  const username = String(body.username ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');

  if (!username || !password) {
    return jsonResponse(
      req,
      { error: 'Please enter both manager username and password.' },
      400
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Resolve username strictly on the server; NEVER expose email addresses to the client
  const { data: profile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, email, username, role, account_status')
    .ilike('username', username)
    .maybeSingle();

  if (profErr || !profile || !profile.email) {
    return jsonResponse(req, { error: GENERIC_INVALID_ERROR }, 401);
  }

  // Verify credentials via Supabase Auth BEFORE revealing role/status details
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: signInData, error: signInErr } = await authClient.auth.signInWithPassword({
    email: profile.email,
    password,
  });

  if (signInErr || !signInData.session || !signInData.user) {
    return jsonResponse(req, { error: GENERIC_INVALID_ERROR }, 401);
  }

  if (profile.role !== 'manager') {
    await authClient.auth.signOut().catch(() => {});
    return jsonResponse(
      req,
      {
        error:
          'This login page is exclusively for Café Durga managers. Owners and Super Admins must use their dedicated login page.',
      },
      403
    );
  }

  // Verify active profile status
  if (profile.account_status !== 'active') {
    await authClient.auth.signOut().catch(() => {});
    return jsonResponse(
      req,
      {
        error: `Your manager account is currently ${profile.account_status}. Please contact the Café Durga owner.`,
      },
      403
    );
  }

  // Verify active membership for Café Durga – Hinjawadi Branch
  const { data: restaurant } = await adminClient
    .from('restaurants')
    .select('id')
    .eq('slug', CAFE_DURGA_SLUG)
    .maybeSingle();

  if (!restaurant) {
    await authClient.auth.signOut().catch(() => {});
    return jsonResponse(req, { error: 'Café Durga restaurant configuration was not found.' }, 500);
  }

  const { data: membership } = await adminClient
    .from('restaurant_members')
    .select('id, is_active, member_role')
    .eq('restaurant_id', restaurant.id)
    .eq('user_id', profile.id)
    .eq('member_role', 'manager')
    .eq('is_active', true)
    .maybeSingle();

  if (!membership) {
    await authClient.auth.signOut().catch(() => {});
    return jsonResponse(
      req,
      {
        error:
          'Your manager access for Café Durga – Hinjawadi Branch is inactive or has been revoked. Please contact the owner.',
      },
      403
    );
  }

  // Return ONLY the authenticated session tokens (never expose internal email)
  return jsonResponse(req, {
    ok: true,
    access_token: signInData.session.access_token,
    refresh_token: signInData.session.refresh_token,
  });
});
