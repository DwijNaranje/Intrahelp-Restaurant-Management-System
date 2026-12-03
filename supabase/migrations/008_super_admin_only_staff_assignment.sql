-- ============================================================================
-- Café Durga – Hinjawadi Branch: Super Admin-Only Staff Assignment Enforcement
-- Migration: 008_super_admin_only_staff_assignment.sql
-- Execution Order: 8 of 8 (Additive & Idempotent; run AFTER 001 through 007)
--
-- PURPOSE:
--   1. Enforces at the database layer that ONLY Super Admin (public.is_super_admin())
--      may assign, replace, activate, deactivate, edit permissions for, or revoke
--      Owner and Manager assignments.
--   2. Hardens public.owner_assign_manager(...) to require public.is_super_admin()
--      unconditionally—rejecting Owner and Manager callers and removing
--      public.is_restaurant_owner() and public.manager_has_permission() bypasses.
--   3. Restricts direct INSERT, UPDATE, and DELETE on public.restaurant_members
--      exclusively to Super Admin via RLS policies AND BEFORE triggers.
--   4. Adds Super Admin-only audited RPCs for verified auth+profile staff listing
--      (admin_get_verified_profiles), manager assignment updates
--      (admin_update_manager_assignment), and manager revocation
--      (admin_revoke_manager_assignment).
--   5. Verifies real auth.users + public.profiles existence before assigning
--      Owner or Manager roles—never fabricates accounts.
--
-- DATA SAFETY:
--   - 100% additive and idempotent.
--   - Zero DROP TABLE, zero TRUNCATE, zero DELETE on existing business data.
--   - Preserves all existing orders, menu items, tables, reviews, QR codes,
--     and authenticated accounts.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Restrict public.restaurant_members direct INSERT, UPDATE, DELETE to
--    Super Admin ONLY via explicit RLS policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "restaurant_members_manage_owner_or_admin" ON public.restaurant_members;
DROP POLICY IF EXISTS "restaurant_members_insert_super_admin_only" ON public.restaurant_members;
DROP POLICY IF EXISTS "restaurant_members_update_super_admin_only" ON public.restaurant_members;
DROP POLICY IF EXISTS "restaurant_members_delete_super_admin_only" ON public.restaurant_members;

CREATE POLICY "restaurant_members_insert_super_admin_only"
  ON public.restaurant_members FOR INSERT
  TO authenticated
  WITH CHECK (public.is_super_admin());

CREATE POLICY "restaurant_members_update_super_admin_only"
  ON public.restaurant_members FOR UPDATE
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

CREATE POLICY "restaurant_members_delete_super_admin_only"
  ON public.restaurant_members FOR DELETE
  TO authenticated
  USING (public.is_super_admin());

-- Tighten public.profiles SELECT policy so staff cannot enumerate other accounts
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.is_super_admin()
  );

-- ----------------------------------------------------------------------------
-- 2. Defense-in-depth triggers on public.restaurant_members:
--    Unconditionally block non-Super-Admin INSERT, UPDATE, or DELETE
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_restaurant_member_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow privileged DBA SQL Editor / service_role operations
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: only Super Admin can assign or modify restaurant staff memberships.';
  END IF;

  -- Never allow granting can_manage_managers to managers (staff management is Super Admin-only)
  IF NEW.member_role = 'manager' AND NEW.permissions IS NOT NULL THEN
    NEW.permissions := jsonb_set(NEW.permissions, '{can_manage_managers}', 'false'::jsonb, TRUE);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_restaurant_members_protect_escalation ON public.restaurant_members;
CREATE TRIGGER trg_restaurant_members_protect_escalation
  BEFORE INSERT OR UPDATE ON public.restaurant_members
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_restaurant_member_escalation();

REVOKE ALL ON FUNCTION public.protect_restaurant_member_escalation() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.protect_restaurant_member_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow privileged DBA SQL Editor / service_role operations
  IF auth.uid() IS NULL THEN
    RETURN OLD;
  END IF;

  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: only Super Admin can revoke restaurant staff memberships.';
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
-- 3. Harden owner_assign_manager() -> Super Admin ONLY unconditionally
--    - Removes public.is_restaurant_owner() and public.manager_has_permission()
--    - Rejects Owner and Manager callers
--    - Requires an actual auth.users account with a matching public.profiles row
--    - Forces can_manage_managers = FALSE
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

  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: only Super Admin can assign or manage restaurant managers.';
  END IF;

  IF p_restaurant_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.restaurants r WHERE r.id = p_restaurant_id
  ) THEN
    RAISE EXCEPTION 'Restaurant not found.';
  END IF;

  IF v_clean_email = '' THEN
    RAISE EXCEPTION 'Manager email address is required.';
  END IF;

  -- Require an actual Supabase Auth user AND a matching public.profiles record
  SELECT p.* INTO v_profile
  FROM public.profiles p
  INNER JOIN auth.users u ON u.id = p.id
  WHERE lower(p.email) = v_clean_email
    AND lower(COALESCE(u.email, '')) = v_clean_email
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No verified Supabase Auth account with a matching public.profiles record was found for %. Create the user in Supabase Auth first.', v_clean_email;
  END IF;

  IF v_profile.role = 'super_admin' THEN
    RAISE EXCEPTION 'Cannot assign a Super Admin account as a restaurant manager.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.restaurants r
    WHERE r.id = p_restaurant_id AND r.owner_id = v_profile.id
  ) OR EXISTS (
    SELECT 1 FROM public.restaurant_members rm
    WHERE rm.restaurant_id = p_restaurant_id
      AND rm.user_id = v_profile.id
      AND rm.member_role = 'owner'
      AND rm.is_active = TRUE
  ) THEN
    RAISE EXCEPTION 'Cannot assign the active Café Durga Owner account as a manager. Unlink or transfer ownership first.';
  END IF;

  IF v_profile.account_status <> 'active' THEN
    RAISE EXCEPTION 'Cannot assign % because this account is currently %. Activate the account first.', v_clean_email, v_profile.account_status;
  END IF;

  -- Update profile contact info & enforce role = 'manager'
  UPDATE public.profiles
  SET
    full_name = COALESCE(NULLIF(trim(p_display_name), ''), full_name),
    phone = COALESCE(NULLIF(trim(p_contact_phone), ''), phone),
    role = 'manager'
  WHERE id = v_profile.id;

  -- Staff management is Super Admin-only: can_manage_managers is always FALSE
  v_safe_perms := jsonb_build_object(
    'can_manage_orders', COALESCE((p_permissions ->> 'can_manage_orders')::BOOLEAN, TRUE),
    'can_update_order_status', COALESCE((p_permissions ->> 'can_update_order_status')::BOOLEAN, TRUE),
    'can_edit_prices', COALESCE((p_permissions ->> 'can_edit_prices')::BOOLEAN, FALSE),
    'can_edit_items', COALESCE((p_permissions ->> 'can_edit_items')::BOOLEAN, FALSE),
    'can_complete_orders', COALESCE((p_permissions ->> 'can_complete_orders')::BOOLEAN, FALSE),
    'can_view_analytics', COALESCE((p_permissions ->> 'can_view_analytics')::BOOLEAN, FALSE),
    'can_manage_managers', FALSE
  );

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
    member_role = 'manager',
    display_name = EXCLUDED.display_name,
    contact_phone = EXCLUDED.contact_phone,
    permissions = EXCLUDED.permissions,
    is_active = EXCLUDED.is_active
  WHERE public.restaurant_members.member_role = 'manager'
     OR public.restaurant_members.is_active = FALSE
  RETURNING * INTO v_member;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cannot overwrite an active restaurant owner membership record.';
  END IF;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    'super_admin_manager_assigned',
    'restaurant_members',
    v_member.id,
    jsonb_build_object(
      'restaurant_id', p_restaurant_id,
      'manager_user_id', v_profile.id,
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

-- ----------------------------------------------------------------------------
-- 4. Harden admin_assign_restaurant_owner() to require real auth.users +
--    matching public.profiles row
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
    'can_manage_managers', FALSE
  );
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required.';
  END IF;

  IF v_clean_email = '' THEN
    RAISE EXCEPTION 'Owner email address is required.';
  END IF;

  -- Require an actual Supabase Auth user AND a matching public.profiles record
  SELECT p.* INTO v_profile
  FROM public.profiles p
  INNER JOIN auth.users u ON u.id = p.id
  WHERE lower(p.email) = v_clean_email
    AND lower(COALESCE(u.email, '')) = v_clean_email
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No verified Supabase Auth account with a matching public.profiles record was found for %. Create the user in Supabase Auth first.', v_clean_email;
  END IF;

  IF v_profile.role = 'super_admin' THEN
    RAISE EXCEPTION 'Cannot assign a Super Admin account as the Restaurant Owner. Keep Super Admin and Owner accounts separate.';
  END IF;

  IF v_profile.account_status <> 'active' THEN
    RAISE EXCEPTION 'Cannot assign % as Owner because this account is currently %. Activate the account first.', v_clean_email, v_profile.account_status;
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
-- 5. Super Admin-only RPC: admin_get_verified_profiles()
--    Returns ONLY real users who exist in BOTH auth.users AND public.profiles
--    with matching id and email.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_verified_profiles()
RETURNS SETOF public.profiles
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required.';
  END IF;

  RETURN QUERY
  SELECT p.*
  FROM public.profiles p
  INNER JOIN auth.users u ON u.id = p.id
  WHERE lower(COALESCE(u.email, '')) = lower(p.email)
  ORDER BY p.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_verified_profiles() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_verified_profiles() TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Super Admin-only audited RPC: admin_update_manager_assignment()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_manager_assignment(
  p_member_id UUID,
  p_display_name TEXT DEFAULT NULL,
  p_contact_phone TEXT DEFAULT NULL,
  p_permissions JSONB DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member public.restaurant_members%ROWTYPE;
  v_next_perms JSONB;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: only Super Admin can modify manager assignments.';
  END IF;

  SELECT * INTO v_member
  FROM public.restaurant_members
  WHERE id = p_member_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Manager assignment not found.';
  END IF;

  IF v_member.member_role <> 'manager' THEN
    RAISE EXCEPTION 'Cannot update an owner membership through manager assignment controls.';
  END IF;

  IF p_permissions IS NOT NULL THEN
    v_next_perms := jsonb_build_object(
      'can_manage_orders', COALESCE((p_permissions ->> 'can_manage_orders')::BOOLEAN, TRUE),
      'can_update_order_status', COALESCE((p_permissions ->> 'can_update_order_status')::BOOLEAN, TRUE),
      'can_edit_prices', COALESCE((p_permissions ->> 'can_edit_prices')::BOOLEAN, FALSE),
      'can_edit_items', COALESCE((p_permissions ->> 'can_edit_items')::BOOLEAN, FALSE),
      'can_complete_orders', COALESCE((p_permissions ->> 'can_complete_orders')::BOOLEAN, FALSE),
      'can_view_analytics', COALESCE((p_permissions ->> 'can_view_analytics')::BOOLEAN, FALSE),
      'can_manage_managers', FALSE
    );
  ELSE
    v_next_perms := jsonb_set(v_member.permissions, '{can_manage_managers}', 'false'::jsonb, TRUE);
  END IF;

  UPDATE public.restaurant_members
  SET
    display_name = COALESCE(NULLIF(trim(p_display_name), ''), display_name),
    contact_phone = COALESCE(p_contact_phone, contact_phone),
    permissions = v_next_perms,
    is_active = COALESCE(p_is_active, is_active)
  WHERE id = v_member.id
  RETURNING * INTO v_member;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    'super_admin_manager_updated',
    'restaurant_members',
    v_member.id,
    jsonb_build_object(
      'restaurant_id', v_member.restaurant_id,
      'user_id', v_member.user_id,
      'is_active', v_member.is_active,
      'permissions', v_member.permissions
    )
  );

  RETURN to_jsonb(v_member);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_manager_assignment(UUID, TEXT, TEXT, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_manager_assignment(UUID, TEXT, TEXT, JSONB, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Super Admin-only audited RPC: admin_revoke_manager_assignment()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_revoke_manager_assignment(
  p_member_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member public.restaurant_members%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: only Super Admin can revoke manager assignments.';
  END IF;

  SELECT * INTO v_member
  FROM public.restaurant_members
  WHERE id = p_member_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Manager assignment not found.';
  END IF;

  IF v_member.member_role <> 'manager' THEN
    RAISE EXCEPTION 'Cannot revoke an owner membership here. Use owner unlink/transfer instead.';
  END IF;

  DELETE FROM public.restaurant_members
  WHERE id = v_member.id;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    'super_admin_manager_revoked',
    'restaurant_members',
    v_member.id,
    jsonb_build_object(
      'restaurant_id', v_member.restaurant_id,
      'user_id', v_member.user_id
    )
  );

  RETURN jsonb_build_object('revoked', TRUE, 'member_id', v_member.id, 'user_id', v_member.user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_revoke_manager_assignment(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_manager_assignment(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
