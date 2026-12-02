-- ============================================================================
-- Café Durga – Hinjawadi Branch: Single-Restaurant & Role Provisioning Upgrade
-- Migration: 005_single_restaurant_cafe_durga.sql
-- Execution Order: 5 of 5 (Run AFTER 001, 002, 003, and 004)
--
-- PURPOSE:
--   1. Converts the system cleanly to single-restaurant mode exclusively for
--      the existing Café Durga – Hinjawadi Branch record (preserves all data).
--   2. Adds unique manager usernames on public.profiles without modifying or
--      deleting any existing accounts, menu items, orders, reviews, or tables.
--   3. Enforces an atomic database-level one-active-owner lock for Café Durga
--      with a service_role-only claim_cafe_durga_owner() RPC.
--   4. Extends manager permission enforcement on update_order_workflow() to
--      cover can_manage_orders and can_update_order_status in addition to
--      can_complete_orders, can_edit_items, can_edit_prices, can_view_analytics,
--      and can_manage_managers.
--   5. Blocks creation of any second restaurant record at the database layer.
--
-- DATA SAFETY:
--   - 100% additive and idempotent.
--   - Zero DROP TABLE, zero TRUNCATE, zero DELETE on existing production data.
--   - Preserves existing Super Admin account (dwijnaranje12@gmail.com) and RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Add unique username support on public.profiles (nullable for owner/admin)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS username TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND conname = 'profiles_username_format_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_username_format_check
      CHECK (
        username IS NULL
        OR trim(username) = ''
        OR lower(trim(username)) ~ '^[a-z0-9][a-z0-9._-]{2,31}$'
      );
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_unique
  ON public.profiles (lower(trim(username)))
  WHERE username IS NOT NULL AND trim(username) <> '';

-- ----------------------------------------------------------------------------
-- 2. Extend profile anti-escalation trigger to protect username changes too
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_super_admin BOOLEAN := FALSE;
BEGIN
  -- Allow privileged DBA SQL Editor and Supabase service_role operations
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'super_admin'
      AND account_status = 'active'
  ) INTO caller_is_super_admin;

  IF NOT caller_is_super_admin THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Forbidden: profile id cannot be modified';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Forbidden: profile email cannot be modified directly';
    END IF;
    IF NEW.username IS DISTINCT FROM OLD.username THEN
      RAISE EXCEPTION 'Forbidden: username cannot be modified directly';
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Forbidden: role cannot be modified by non-admin users';
    END IF;
    IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      RAISE EXCEPTION 'Forbidden: account_status cannot be modified by non-admin users';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_profile_role_escalation() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Single-restaurant database guard (Café Durga – Hinjawadi Branch only)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_single_restaurant_cafe_durga()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.restaurants) THEN
    RAISE EXCEPTION 'Single-restaurant mode: only Café Durga – Hinjawadi Branch is supported. Additional restaurants cannot be created.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_restaurants_single_restaurant_guard ON public.restaurants;
CREATE TRIGGER trg_restaurants_single_restaurant_guard
  BEFORE INSERT ON public.restaurants
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_single_restaurant_cafe_durga();

REVOKE ALL ON FUNCTION public.enforce_single_restaurant_cafe_durga() FROM PUBLIC, anon, authenticated;

-- Block restaurant INSERT via RLS even for authenticated clients
DROP POLICY IF EXISTS "restaurants_insert_admin_only" ON public.restaurants;
CREATE POLICY "restaurants_insert_admin_only"
  ON public.restaurants FOR INSERT
  TO authenticated
  WITH CHECK (FALSE);

-- ----------------------------------------------------------------------------
-- 4. Atomic one-active-owner constraint & service_role claim RPC for Café Durga
-- ----------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_members_single_active_owner
  ON public.restaurant_members (restaurant_id)
  WHERE member_role = 'owner' AND is_active = TRUE;

-- Public read-only boolean check (exposes ZERO emails, names, or UUIDs)
CREATE OR REPLACE FUNCTION public.cafe_durga_owner_exists()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.restaurants r
    WHERE r.slug = 'cafe-durga'
      AND (
        (
          r.owner_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = r.owner_id
              AND p.role = 'owner'
              AND p.account_status = 'active'
          )
        )
        OR EXISTS (
          SELECT 1
          FROM public.restaurant_members rm
          JOIN public.profiles p ON p.id = rm.user_id
          WHERE rm.restaurant_id = r.id
            AND rm.member_role = 'owner'
            AND rm.is_active = TRUE
            AND p.account_status = 'active'
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.cafe_durga_owner_exists() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cafe_durga_owner_exists() TO anon, authenticated;

-- Atomic server-side owner claim RPC (callable ONLY by Supabase Edge Functions via service_role)
CREATE OR REPLACE FUNCTION public.claim_cafe_durga_owner(
  p_user_id UUID,
  p_full_name TEXT,
  p_email TEXT,
  p_phone TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rest public.restaurants%ROWTYPE;
  v_clean_email TEXT := lower(trim(COALESCE(p_email, '')));
  v_clean_name TEXT := trim(COALESCE(p_full_name, ''));
  v_clean_phone TEXT := trim(COALESCE(p_phone, ''));
  v_owner_perms JSONB := jsonb_build_object(
    'can_manage_orders', TRUE,
    'can_update_order_status', TRUE,
    'can_complete_orders', TRUE,
    'can_edit_items', TRUE,
    'can_edit_prices', TRUE,
    'can_view_analytics', TRUE,
    'can_manage_managers', TRUE
  );
BEGIN
  IF p_user_id IS NULL OR v_clean_email = '' OR char_length(v_clean_name) < 2 THEN
    RAISE EXCEPTION 'Invalid owner registration details.';
  END IF;

  -- Lock the Café Durga restaurant row to prevent simultaneous owner registration races
  SELECT * INTO v_rest
  FROM public.restaurants
  WHERE slug = 'cafe-durga'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Café Durga – Hinjawadi Branch record was not found. Run migration 004_cafe_durga_seed.sql first.';
  END IF;

  -- Check if an active owner already exists on restaurants.owner_id or restaurant_members
  IF (
    v_rest.owner_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = v_rest.owner_id
        AND p.role = 'owner'
        AND p.account_status = 'active'
    )
  ) OR EXISTS (
    SELECT 1
    FROM public.restaurant_members rm
    JOIN public.profiles p ON p.id = rm.user_id
    WHERE rm.restaurant_id = v_rest.id
      AND rm.member_role = 'owner'
      AND rm.is_active = TRUE
      AND p.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'OWNER_ALREADY_EXISTS: Café Durga already has an owner account. Please use Owner Login.';
  END IF;

  -- Upsert owner profile (never overwrites an existing super_admin)
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND role = 'super_admin') THEN
    RAISE EXCEPTION 'Cannot register a Super Admin account as a restaurant owner.';
  END IF;

  INSERT INTO public.profiles (id, full_name, email, phone, role, account_status)
  VALUES (p_user_id, v_clean_name, v_clean_email, v_clean_phone, 'owner', 'active')
  ON CONFLICT (id) DO UPDATE
  SET
    full_name = EXCLUDED.full_name,
    email = EXCLUDED.email,
    phone = EXCLUDED.phone,
    role = 'owner',
    account_status = 'active',
    updated_at = NOW();

  -- Link owner to existing Café Durga record
  UPDATE public.restaurants
  SET owner_id = p_user_id
  WHERE id = v_rest.id;

  -- Create or activate owner membership
  INSERT INTO public.restaurant_members (
    restaurant_id,
    user_id,
    member_role,
    display_name,
    contact_phone,
    permissions,
    is_active
  )
  VALUES (
    v_rest.id,
    p_user_id,
    'owner',
    v_clean_name,
    v_clean_phone,
    v_owner_perms,
    TRUE
  )
  ON CONFLICT (restaurant_id, user_id) DO UPDATE
  SET
    member_role = 'owner',
    display_name = EXCLUDED.display_name,
    contact_phone = EXCLUDED.contact_phone,
    permissions = v_owner_perms,
    is_active = TRUE,
    updated_at = NOW();

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    p_user_id,
    'owner_registered',
    'restaurants',
    v_rest.id,
    jsonb_build_object('owner_email', v_clean_email, 'restaurant_slug', v_rest.slug)
  );

  RETURN jsonb_build_object(
    'restaurant_id', v_rest.id,
    'restaurant_slug', v_rest.slug,
    'owner_id', p_user_id,
    'role', 'owner'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_cafe_durga_owner(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_cafe_durga_owner(UUID, TEXT, TEXT, TEXT) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Extend update_order_workflow() to enforce can_manage_orders &
--    can_update_order_status while remaining backward-compatible with older rows
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_order_workflow(
  p_order_id UUID,
  p_new_status TEXT DEFAULT NULL,
  p_internal_notes TEXT DEFAULT NULL,
  p_history_note TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_actor public.profiles%ROWTYPE;
  v_member public.restaurant_members%ROWTYPE;
  v_is_owner_or_admin BOOLEAN := FALSE;
  v_prev_status TEXT;
  v_target_status TEXT;
  v_next_notes TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF NOT public.can_manage_restaurant(v_order.restaurant_id) THEN
    RAISE EXCEPTION 'Forbidden: you do not have access to this restaurant.';
  END IF;

  SELECT * INTO v_actor FROM public.profiles WHERE id = auth.uid() LIMIT 1;
  v_is_owner_or_admin := public.is_super_admin() OR public.is_restaurant_owner(v_order.restaurant_id);

  IF NOT v_is_owner_or_admin THEN
    SELECT * INTO v_member
    FROM public.restaurant_members
    WHERE restaurant_id = v_order.restaurant_id
      AND user_id = auth.uid()
      AND is_active = TRUE
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Forbidden: no active manager membership found.';
    END IF;

    -- Default TRUE if key was omitted in legacy rows; block when explicitly FALSE
    IF COALESCE((v_member.permissions ->> 'can_manage_orders')::BOOLEAN, TRUE) = FALSE THEN
      RAISE EXCEPTION 'Forbidden: your manager permissions do not allow managing orders.';
    END IF;
  END IF;

  v_prev_status := v_order.status;
  v_target_status := COALESCE(NULLIF(trim(p_new_status), ''), v_prev_status);
  IF v_target_status NOT IN ('pending', 'accepted', 'rejected', 'preparing', 'ready', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Unsupported order status: %', v_target_status;
  END IF;

  IF NOT v_is_owner_or_admin AND v_target_status IS DISTINCT FROM v_prev_status THEN
    IF COALESCE((v_member.permissions ->> 'can_update_order_status')::BOOLEAN, TRUE) = FALSE THEN
      RAISE EXCEPTION 'Forbidden: your manager permissions do not allow updating order status.';
    END IF;
  END IF;

  -- Check manager permission if marking order as completed
  IF v_target_status = 'completed'
     AND NOT public.manager_has_permission(v_order.restaurant_id, 'can_complete_orders') THEN
    RAISE EXCEPTION 'Forbidden: your manager permissions do not allow marking orders as completed.';
  END IF;

  v_next_notes := CASE
    WHEN p_internal_notes IS NULL THEN v_order.internal_notes
    ELSE left(trim(p_internal_notes), 1000)
  END;

  UPDATE public.orders
  SET
    status = v_target_status,
    internal_notes = v_next_notes
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  IF v_target_status IS DISTINCT FROM v_prev_status THEN
    INSERT INTO public.order_status_history (
      order_id,
      previous_status,
      new_status,
      changed_by,
      changed_by_name,
      note
    )
    VALUES (
      v_order.id,
      v_prev_status,
      v_target_status,
      auth.uid(),
      COALESCE(NULLIF(v_actor.full_name, ''), v_actor.email, 'Staff'),
      left(trim(COALESCE(p_history_note, '')), 500)
    );
  END IF;

  RETURN to_jsonb(v_order);
END;
$$;

REVOKE ALL ON FUNCTION public.update_order_workflow(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_order_workflow(UUID, TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Preserve explicit table grants required for authenticated RLS evaluation
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, UPDATE ON public.restaurants TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.restaurant_members TO authenticated;

NOTIFY pgrst, 'reload schema';
