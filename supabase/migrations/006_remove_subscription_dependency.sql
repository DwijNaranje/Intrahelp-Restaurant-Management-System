-- ============================================================================
-- Café Durga – Hinjawadi Branch: Remove Subscription Dependency & Simplify
-- Migration: 006_remove_subscription_dependency.sql
-- Execution Order: 6 of 6 (Additive; run AFTER 001 through 005)
--
-- PURPOSE:
--   Café Durga – Hinjawadi Branch is a dedicated single-restaurant system with
--   NO monthly SaaS subscription, trial, expiry, or payment gate.
--
--   1. Replaces public.has_active_subscription(UUID) so public menu loading
--      (get_public_restaurant_menu) and public order placement (place_public_order)
--      never fail with 'subscription_inactive' or paused-subscription errors,
--      while strictly preserving restaurants.is_active checks, DB price
--      validation, order integrity, and Row Level Security.
--   2. Updates public.owner_assign_manager(...) to persist all 7 granular
--      manager permissions (including can_manage_orders and
--      can_update_order_status) so Owners can assign existing Supabase Auth
--      users by email directly via PostgreSQL RPC without undeployed Edge
--      Functions.
--   3. Non-destructive: does NOT drop public.subscriptions or
--      public.subscription_history, and does NOT delete or overwrite any
--      restaurant, menu, order, review, or user account data.
-- ============================================================================

-- 1. Remove subscription table check while preserving restaurants.is_active gate
CREATE OR REPLACE FUNCTION public.has_active_subscription(p_restaurant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.restaurants r
    WHERE r.id = p_restaurant_id
      AND r.is_active = TRUE
  );
$$;

-- Preserve least-privilege execute permissions matching migration 002
REVOKE ALL ON FUNCTION public.has_active_subscription(UUID) FROM PUBLIC, anon, authenticated;

-- Confirm public menu and ordering RPCs remain callable by anon & authenticated
GRANT EXECUTE ON FUNCTION public.get_public_restaurant_menu(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_public_order(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) TO anon, authenticated;

-- 2. Keep owner_assign_manager aligned with all 7 granular manager permissions
--    so Owners can assign existing Supabase Auth users by email without Edge Functions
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

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Supabase Auth user profile found for %. Create the user in Supabase Dashboard -> Authentication -> Users first, then assign them here.', v_clean_email;
  END IF;

  IF v_profile.role = 'super_admin' THEN
    RAISE EXCEPTION 'Cannot reassign a Super Admin account as a restaurant manager.';
  END IF;

  IF v_profile.role = 'owner' THEN
    RAISE EXCEPTION 'Cannot reassign the Café Durga Owner account as a manager.';
  END IF;

  IF v_profile.id = auth.uid() AND NOT public.is_restaurant_owner(p_restaurant_id) THEN
    RAISE EXCEPTION 'You cannot modify your own manager permissions.';
  END IF;

  -- Update profile contact info safely (never escalate role above 'manager')
  UPDATE public.profiles
  SET
    full_name = COALESCE(NULLIF(trim(p_display_name), ''), full_name),
    phone = COALESCE(NULLIF(trim(p_contact_phone), ''), phone),
    role = 'manager',
    account_status = CASE WHEN COALESCE(p_is_active, TRUE) THEN 'active' ELSE account_status END
  WHERE id = v_profile.id;

  -- Only Super Admin or Restaurant Owner may grant elevated manager permissions;
  -- delegated managers can only provision base order-handling managers.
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
