-- ============================================================================
-- Café Durga – Hinjawadi Branch: Strict RBAC & Staff Management Hardening
-- Migration: 007_rbac_and_staff_management.sql
-- Execution Order: 7 of 7 (Additive & Idempotent; run AFTER 001 through 006)
--
-- PURPOSE:
--   1. Aligns public.is_restaurant_owner(UUID) with strict owner checks:
--      requires profiles.role = 'owner', account_status = 'active', AND
--      assignment via restaurants.owner_id OR an active owner membership.
--   2. Fixes update_order_workflow() regression from 005 by restoring the
--      NOT NULL restaurant_id column on order_status_history inserts while
--      preserving all 7 granular manager permission checks.
--   3. Fixes admin_assign_restaurant_owner() so ownership transfers cleanly
--      deactivate any previous owner membership before inserting the new
--      owner (preventing unique index collisions), rejects assigning a
--      super_admin as owner, and safely backfills missing profile rows for
--      existing auth.users accounts.
--   4. Fixes owner_assign_manager() so updating manager details never trips
--      trg_profiles_prevent_escalation, safely backfills missing profile
--      rows for existing auth.users accounts, and blocks assigning
--      inactive/suspended accounts until reactivated by Super Admin.
--   5. Adds audited Super Admin RPCs for account status management
--      (admin_update_account_status), owner unlinking
--      (admin_remove_restaurant_owner), and branch active status toggling
--      (admin_toggle_restaurant_active).
--   6. Protects restaurant_members against unauthorized DELETE of owner rows
--      or self-deletion, and prevents non-super-admins from mutating
--      restaurants.owner_id.
--
-- DATA SAFETY:
--   - 100% additive and idempotent.
--   - Zero DROP TABLE, zero TRUNCATE, zero DELETE on existing business data.
--   - Preserves all existing orders, menu items, tables, reviews, and accounts.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Strict Owner Authorization Helper
--    Requires role = 'owner', account_status = 'active', AND assignment to the
--    restaurant via restaurants.owner_id OR an active 'owner' membership row.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_restaurant_owner(p_restaurant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_restaurant_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'owner'
        AND p.account_status = 'active'
    )
    AND (
      EXISTS (
        SELECT 1
        FROM public.restaurants r
        WHERE r.id = p_restaurant_id
          AND r.owner_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1
        FROM public.restaurant_members rm
        WHERE rm.restaurant_id = p_restaurant_id
          AND rm.user_id = auth.uid()
          AND rm.member_role = 'owner'
          AND rm.is_active = TRUE
      )
    );
$$;

REVOKE ALL ON FUNCTION public.is_restaurant_owner(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_restaurant_owner(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Protect restaurants.owner_id from non-super-admin mutation and align RLS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_restaurant_owner_id_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_super_admin() THEN
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
      RAISE EXCEPTION 'Forbidden: only Super Admin can change restaurant ownership.';
    END IF;
    IF NEW.slug IS DISTINCT FROM OLD.slug THEN
      RAISE EXCEPTION 'Forbidden: restaurant slug cannot be modified.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_restaurants_protect_owner_id ON public.restaurants;
CREATE TRIGGER trg_restaurants_protect_owner_id
  BEFORE UPDATE ON public.restaurants
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_restaurant_owner_id_change();

REVOKE ALL ON FUNCTION public.protect_restaurant_owner_id_change() FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "restaurants_update_owner_or_admin" ON public.restaurants;
CREATE POLICY "restaurants_update_owner_or_admin"
  ON public.restaurants FOR UPDATE
  TO authenticated
  USING (public.is_restaurant_owner(id) OR public.is_super_admin())
  WITH CHECK (public.is_restaurant_owner(id) OR public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 3. Align restaurant_members escalation & delete protection with strict owner
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_restaurant_member_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF public.is_super_admin() THEN
    RETURN NEW;
  END IF;

  IF public.is_restaurant_owner(NEW.restaurant_id) THEN
    IF NEW.member_role = 'owner' AND NEW.user_id <> auth.uid() THEN
      RAISE EXCEPTION 'Forbidden: only Super Admin can assign restaurant ownership.';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.member_role = 'owner' AND NEW.member_role <> 'owner' THEN
      RAISE EXCEPTION 'Forbidden: only Super Admin can modify an owner membership.';
    END IF;
    RETURN NEW;
  END IF;

  -- Caller is a delegated manager (not owner/admin)
  IF NEW.user_id = auth.uid() THEN
    RAISE EXCEPTION 'Forbidden: managers cannot modify their own membership or permissions.';
  END IF;

  IF NEW.member_role <> 'manager' THEN
    RAISE EXCEPTION 'Forbidden: managers cannot assign owner role.';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.permissions IS DISTINCT FROM OLD.permissions THEN
    RAISE EXCEPTION 'Forbidden: only the restaurant owner can modify manager permissions.';
  END IF;

  IF TG_OP = 'INSERT' AND (
    COALESCE((NEW.permissions ->> 'can_edit_prices')::BOOLEAN, FALSE)
    OR COALESCE((NEW.permissions ->> 'can_edit_items')::BOOLEAN, FALSE)
    OR COALESCE((NEW.permissions ->> 'can_complete_orders')::BOOLEAN, FALSE)
    OR COALESCE((NEW.permissions ->> 'can_view_analytics')::BOOLEAN, FALSE)
    OR COALESCE((NEW.permissions ->> 'can_manage_managers')::BOOLEAN, FALSE)
  ) THEN
    RAISE EXCEPTION 'Forbidden: only the restaurant owner can grant elevated manager permissions.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_restaurant_member_escalation() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.protect_restaurant_member_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_super_admin() THEN
    RETURN OLD;
  END IF;

  IF OLD.member_role = 'owner' THEN
    RAISE EXCEPTION 'Forbidden: only Super Admin can remove an owner membership.';
  END IF;

  IF OLD.user_id = auth.uid() THEN
    RAISE EXCEPTION 'Forbidden: you cannot revoke your own staff membership.';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_restaurant_members_protect_delete ON public.restaurant_members;
CREATE TRIGGER trg_restaurant_members_protect_delete
  BEFORE DELETE ON public.restaurant_members
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_restaurant_member_delete();

REVOKE ALL ON FUNCTION public.protect_restaurant_member_delete() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Fix update_order_workflow(): restore NOT NULL restaurant_id in
--    order_status_history while preserving all 7 granular manager permissions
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
      AND member_role = 'manager'
      AND is_active = TRUE
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Forbidden: no active manager membership found.';
    END IF;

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

  IF v_target_status IS DISTINCT FROM v_prev_status
     OR (p_history_note IS NOT NULL AND trim(p_history_note) <> '') THEN
    INSERT INTO public.order_status_history (
      order_id,
      restaurant_id,
      previous_status,
      new_status,
      changed_by,
      changed_by_name,
      note
    )
    VALUES (
      v_order.id,
      v_order.restaurant_id,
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
-- 5. Hardened admin_assign_restaurant_owner (Super Admin ONLY)
--    - Rejects assigning a super_admin account as owner
--    - Deactivates any previous owner membership before upserting the new one
--    - Backfills public.profiles from auth.users if missing
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_assign_restaurant_owner(
  p_restaurant_id UUID,
  p_owner_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_email TEXT := lower(trim(COALESCE(p_owner_email, '')));
  v_profile public.profiles%ROWTYPE;
  v_rest public.restaurants%ROWTYPE;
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
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required.';
  END IF;

  IF v_clean_email = '' THEN
    RAISE EXCEPTION 'Owner email address is required.';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE lower(email) = v_clean_email
  LIMIT 1;

  -- Safely backfill from auth.users if the user exists in Supabase Auth without a profile row
  IF NOT FOUND THEN
    INSERT INTO public.profiles (id, full_name, email, phone, role, account_status)
    SELECT
      u.id,
      COALESCE(NULLIF(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(COALESCE(u.email, ''), '@', 1)),
      lower(u.email),
      COALESCE(trim(u.raw_user_meta_data ->> 'phone'), ''),
      'owner',
      'active'
    FROM auth.users u
    WHERE lower(u.email) = v_clean_email
    LIMIT 1
    ON CONFLICT (id) DO NOTHING;

    SELECT * INTO v_profile
    FROM public.profiles
    WHERE lower(email) = v_clean_email
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Supabase Auth user found for %. Create the user in Supabase Dashboard -> Authentication -> Users first, then assign them here.', v_clean_email;
  END IF;

  IF v_profile.role = 'super_admin' THEN
    RAISE EXCEPTION 'Cannot assign a Super Admin account as the Restaurant Owner. Keep Super Admin and Owner accounts separate.';
  END IF;

  SELECT * INTO v_rest
  FROM public.restaurants
  WHERE id = p_restaurant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found.';
  END IF;

  UPDATE public.profiles
  SET
    role = 'owner',
    account_status = 'active'
  WHERE id = v_profile.id;

  -- Deactivate any previous active owner membership to honor single-active-owner constraint
  UPDATE public.restaurant_members
  SET is_active = FALSE
  WHERE restaurant_id = p_restaurant_id
    AND member_role = 'owner'
    AND user_id <> v_profile.id
    AND is_active = TRUE;

  UPDATE public.restaurants
  SET owner_id = v_profile.id
  WHERE id = p_restaurant_id
  RETURNING * INTO v_rest;

  INSERT INTO public.restaurant_members (
    restaurant_id,
    user_id,
    member_role,
    display_name,
    contact_phone,
    is_active,
    permissions
  )
  VALUES (
    p_restaurant_id,
    v_profile.id,
    'owner',
    v_profile.full_name,
    v_profile.phone,
    TRUE,
    v_owner_perms
  )
  ON CONFLICT (restaurant_id, user_id) DO UPDATE
  SET
    member_role = 'owner',
    display_name = COALESCE(NULLIF(EXCLUDED.display_name, ''), public.restaurant_members.display_name),
    contact_phone = COALESCE(NULLIF(EXCLUDED.contact_phone, ''), public.restaurant_members.contact_phone),
    permissions = v_owner_perms,
    is_active = TRUE;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    'owner_assigned',
    'restaurants',
    p_restaurant_id,
    jsonb_build_object('owner_id', v_profile.id, 'owner_email', v_profile.email)
  );

  RETURN to_jsonb(v_rest);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_assign_restaurant_owner(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_restaurant_owner(UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. New Super Admin RPC: admin_remove_restaurant_owner
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_remove_restaurant_owner(
  p_restaurant_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rest public.restaurants%ROWTYPE;
  v_prev_owner UUID;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required.';
  END IF;

  SELECT * INTO v_rest
  FROM public.restaurants
  WHERE id = p_restaurant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found.';
  END IF;

  v_prev_owner := v_rest.owner_id;

  UPDATE public.restaurant_members
  SET is_active = FALSE
  WHERE restaurant_id = p_restaurant_id
    AND member_role = 'owner'
    AND is_active = TRUE;

  UPDATE public.restaurants
  SET owner_id = NULL
  WHERE id = p_restaurant_id
  RETURNING * INTO v_rest;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    'owner_unlinked',
    'restaurants',
    p_restaurant_id,
    jsonb_build_object('previous_owner_id', v_prev_owner)
  );

  RETURN to_jsonb(v_rest);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_remove_restaurant_owner(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_restaurant_owner(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. New Super Admin RPC: admin_update_account_status
--    Safely activates, deactivates, or suspends non-super-admin accounts and
--    syncs restaurant_members.is_active when disabling access.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_account_status(
  p_target_user_id UUID,
  p_account_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target public.profiles%ROWTYPE;
  v_clean_status TEXT := lower(trim(COALESCE(p_account_status, '')));
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required.';
  END IF;

  IF v_clean_status NOT IN ('active', 'inactive', 'suspended') THEN
    RAISE EXCEPTION 'Unsupported account status: %', p_account_status;
  END IF;

  IF p_target_user_id IS NULL OR p_target_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Forbidden: you cannot modify your own Super Admin account status.';
  END IF;

  SELECT * INTO v_target
  FROM public.profiles
  WHERE id = p_target_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target account profile not found.';
  END IF;

  IF v_target.role = 'super_admin' THEN
    RAISE EXCEPTION 'Forbidden: cannot modify another Super Admin account status from this panel.';
  END IF;

  UPDATE public.profiles
  SET account_status = v_clean_status
  WHERE id = v_target.id
  RETURNING * INTO v_target;

  -- Immediately deactivate all staff memberships when disabling an account
  IF v_clean_status <> 'active' THEN
    UPDATE public.restaurant_members
    SET is_active = FALSE
    WHERE user_id = v_target.id
      AND is_active = TRUE;
  END IF;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    'account_status_updated',
    'profiles',
    v_target.id,
    jsonb_build_object(
      'target_email', v_target.email,
      'target_role', v_target.role,
      'account_status', v_clean_status
    )
  );

  RETURN to_jsonb(v_target);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_account_status(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_account_status(UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. New Super Admin RPC: admin_toggle_restaurant_active
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_toggle_restaurant_active(
  p_restaurant_id UUID,
  p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rest public.restaurants%ROWTYPE;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required.';
  END IF;

  UPDATE public.restaurants
  SET is_active = COALESCE(p_is_active, TRUE)
  WHERE id = p_restaurant_id
  RETURNING * INTO v_rest;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found.';
  END IF;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    'restaurant_status_updated',
    'restaurants',
    v_rest.id,
    jsonb_build_object('is_active', v_rest.is_active)
  );

  RETURN to_jsonb(v_rest);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_toggle_restaurant_active(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_toggle_restaurant_active(UUID, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 9. Hardened owner_assign_manager
--    - Avoids mutating role/account_status on UPDATE so non-super-admin
--      owners never hit trg_profiles_prevent_escalation
--    - Backfills missing profile row from auth.users if user exists in Auth
--    - Blocks assigning suspended/inactive accounts until Super Admin activates
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_assign_manager(
  p_restaurant_id UUID,
  p_email TEXT,
  p_display_name TEXT DEFAULT '',
  p_contact_phone TEXT DEFAULT '',
  p_permissions JSONB DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_member public.restaurant_members%ROWTYPE;
  v_clean_email TEXT := lower(trim(COALESCE(p_email, '')));
  v_safe_perms JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT (
    public.is_super_admin()
    OR public.is_restaurant_owner(p_restaurant_id)
    OR public.manager_has_permission(p_restaurant_id, 'can_manage_managers')
  ) THEN
    RAISE EXCEPTION 'Forbidden: only the restaurant owner or an authorized manager can manage staff.';
  END IF;

  IF v_clean_email = '' THEN
    RAISE EXCEPTION 'Manager email address is required.';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE lower(email) = v_clean_email
  LIMIT 1;

  -- Backfill profile safely from auth.users if the user exists in Supabase Auth
  IF NOT FOUND THEN
    INSERT INTO public.profiles (id, full_name, email, phone, role, account_status)
    SELECT
      u.id,
      COALESCE(NULLIF(trim(p_display_name), ''), NULLIF(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(COALESCE(u.email, ''), '@', 1)),
      lower(u.email),
      COALESCE(NULLIF(trim(p_contact_phone), ''), trim(COALESCE(u.raw_user_meta_data ->> 'phone', ''))),
      'manager',
      'active'
    FROM auth.users u
    WHERE lower(u.email) = v_clean_email
    LIMIT 1
    ON CONFLICT (id) DO NOTHING;

    SELECT * INTO v_profile
    FROM public.profiles
    WHERE lower(email) = v_clean_email
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Supabase Auth user found for %. Create the user in Supabase Dashboard -> Authentication -> Users first, then assign them here.', v_clean_email;
  END IF;

  IF v_profile.role = 'super_admin' THEN
    RAISE EXCEPTION 'Cannot reassign a Super Admin account as a restaurant manager.';
  END IF;

  IF v_profile.role = 'owner' THEN
    RAISE EXCEPTION 'Cannot reassign the Café Durga Owner account as a manager.';
  END IF;

  IF v_profile.account_status <> 'active' THEN
    RAISE EXCEPTION 'Cannot assign % because this account is currently %. Ask the Super Admin to reactivate it first.', v_clean_email, v_profile.account_status;
  END IF;

  IF v_profile.id = auth.uid() AND NOT public.is_restaurant_owner(p_restaurant_id) THEN
    RAISE EXCEPTION 'You cannot modify your own manager permissions.';
  END IF;

  -- Safely update contact info ONLY (does not mutate role or account_status,
  -- respecting trg_profiles_prevent_escalation)
  UPDATE public.profiles
  SET
    full_name = COALESCE(NULLIF(trim(p_display_name), ''), full_name),
    phone = COALESCE(NULLIF(trim(p_contact_phone), ''), phone)
  WHERE id = v_profile.id;

  IF public.is_super_admin() OR public.is_restaurant_owner(p_restaurant_id) THEN
    v_safe_perms := jsonb_build_object(
      'can_manage_orders', COALESCE((p_permissions ->> 'can_manage_orders')::BOOLEAN, TRUE),
      'can_update_order_status', COALESCE((p_permissions ->> 'can_update_order_status')::BOOLEAN, TRUE),
      'can_edit_prices', COALESCE((p_permissions ->> 'can_edit_prices')::BOOLEAN, FALSE),
      'can_edit_items', COALESCE((p_permissions ->> 'can_edit_items')::BOOLEAN, FALSE),
      'can_complete_orders', COALESCE((p_permissions ->> 'can_complete_orders')::BOOLEAN, FALSE),
      'can_view_analytics', COALESCE((p_permissions ->> 'can_view_analytics')::BOOLEAN, FALSE),
      'can_manage_managers', COALESCE((p_permissions ->> 'can_manage_managers')::BOOLEAN, FALSE)
    );
  ELSE
    v_safe_perms := jsonb_build_object(
      'can_manage_orders', TRUE,
      'can_update_order_status', TRUE,
      'can_edit_prices', FALSE,
      'can_edit_items', FALSE,
      'can_complete_orders', FALSE,
      'can_view_analytics', FALSE,
      'can_manage_managers', FALSE
    );
  END IF;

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
    p_restaurant_id,
    v_profile.id,
    'manager',
    COALESCE(NULLIF(trim(p_display_name), ''), v_profile.full_name),
    COALESCE(NULLIF(trim(p_contact_phone), ''), v_profile.phone),
    v_safe_perms,
    COALESCE(p_is_active, TRUE)
  )
  ON CONFLICT (restaurant_id, user_id) DO UPDATE
  SET
    display_name = EXCLUDED.display_name,
    contact_phone = EXCLUDED.contact_phone,
    permissions = EXCLUDED.permissions,
    is_active = EXCLUDED.is_active
  WHERE public.restaurant_members.member_role = 'manager'
  RETURNING * INTO v_member;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cannot overwrite the restaurant owner membership record.';
  END IF;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    'manager_upserted',
    'restaurant_members',
    v_member.id,
    jsonb_build_object(
      'restaurant_id', p_restaurant_id,
      'manager_email', v_clean_email,
      'is_active', v_member.is_active,
      'permissions', v_safe_perms
    )
  );

  RETURN to_jsonb(v_member);
END;
$$;

REVOKE ALL ON FUNCTION public.owner_assign_manager(UUID, TEXT, TEXT, TEXT, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_assign_manager(UUID, TEXT, TEXT, TEXT, JSONB, BOOLEAN) TO authenticated;

NOTIFY pgrst, 'reload schema';
