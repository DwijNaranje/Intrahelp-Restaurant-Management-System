import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { getCorsHeaders, jsonResponse } from '../_shared/cors.ts';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: getCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      req,
      { error: 'Server configuration missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.' },
      500
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse(req, { error: 'Invalid JSON request body.' }, 400);
  }

  // Strictly ignore any client-supplied role field; role is always fixed to 'owner' on the server.
  const fullName = String(body.fullName ?? '').trim();
  const email = String(body.email ?? '').trim().toLowerCase();
  const phone = String(body.phone ?? '').trim();
  const password = String(body.password ?? '');
  const confirmPassword = String(body.confirmPassword ?? '');

  if (fullName.length < 2) {
    return jsonResponse(
      req,
      { error: 'Please enter the owner full name (at least 2 characters).' },
      400
    );
  }
  if (!EMAIL_RE.test(email)) {
    return jsonResponse(req, { error: 'Please enter a valid email address.' }, 400);
  }
  const phoneDigits = phone.replace(/\D/g, '');
  if (phoneDigits.length < 10 || phoneDigits.length > 15) {
    return jsonResponse(req, { error: 'Please enter a valid 10-digit phone number.' }, 400);
  }
  if (password.length < 8) {
    return jsonResponse(req, { error: 'Password must be at least 8 characters long.' }, 400);
  }
  if (password !== confirmPassword) {
    return jsonResponse(req, { error: 'Password and confirm password do not match.' }, 400);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Fast pre-check before creating an Auth account
  const { data: ownerAlreadyExists, error: checkErr } = await adminClient.rpc(
    'cafe_durga_owner_exists'
  );
  if (checkErr) {
    return jsonResponse(
      req,
      { error: `Unable to verify Café Durga owner status: ${checkErr.message}` },
      500
    );
  }
  if (ownerAlreadyExists === true) {
    return jsonResponse(
      req,
      { error: 'Café Durga already has an owner account. Please use Owner Login.' },
      409
    );
  }

  // Create Auth user with email confirmed so the single Café Durga owner can sign in immediately
  const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: fullName,
      phone,
    },
  });

  if (createErr || !created.user) {
    const msg = (createErr?.message ?? '').toLowerCase();
    if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
      return jsonResponse(
        req,
        {
          error:
            'An account with this email already exists. Please use a different email or sign in via Owner Login.',
        },
        409
      );
    }
    return jsonResponse(
      req,
      { error: createErr?.message || 'Unable to create owner authentication account.' },
      400
    );
  }

  // Atomically claim Café Durga ownership with a FOR UPDATE lock on public.restaurants
  const { data: claimData, error: claimErr } = await adminClient.rpc('claim_cafe_durga_owner', {
    p_user_id: created.user.id,
    p_full_name: fullName,
    p_email: email,
    p_phone: phone,
  });

  if (claimErr) {
    // Roll back the freshly created Auth user if simultaneous registration raced or claim failed
    await adminClient.auth.admin.deleteUser(created.user.id).catch(() => {});

    const errMsg = claimErr.message || 'Unable to register owner account.';
    if (errMsg.includes('OWNER_ALREADY_EXISTS')) {
      return jsonResponse(
        req,
        { error: 'Café Durga already has an owner account. Please use Owner Login.' },
        409
      );
    }
    return jsonResponse(req, { error: errMsg }, 409);
  }

  return jsonResponse(
    req,
    {
      ok: true,
      owner: claimData,
    },
    201
  );
});
