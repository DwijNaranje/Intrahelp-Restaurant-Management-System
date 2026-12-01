-- ============================================================================
-- Intrahelp Restaurant Management System — RLS Policies & Secure RPCs
-- Migration: 002_rls_and_rpcs.sql
-- ============================================================================
--
-- SUPER ADMIN BOOTSTRAP PROCEDURE (Controlled DBA-only setup):
-- Normal users can NEVER self-assign 'super_admin' via signup or profile update.
-- After registering your admin user via Supabase Auth, run the following SQL
-- ONCE inside the Supabase SQL Editor (which runs with privileged service access):
--
--   UPDATE public.profiles
--   SET role = 'super_admin', account_status = 'active'
--   WHERE email = 'your-admin-email@example.com';
--
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helper authorization functions (SECURITY DEFINER with pinned search_path)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'super_admin'
      AND account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_restaurant_owner(p_restaurant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.restaurants r
    JOIN public.profiles p ON p.id = r.owner_id
    WHERE r.id = p_restaurant_id
      AND r.owner_id = auth.uid()
      AND p.account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_restaurant(p_restaurant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_super_admin()
    OR public.is_restaurant_owner(p_restaurant_id)
    OR EXISTS (
      SELECT 1
      FROM public.restaurant_members rm
      JOIN public.profiles p ON p.id = rm.user_id
      WHERE rm.restaurant_id = p_restaurant_id
        AND rm.user_id = auth.uid()
        AND rm.is_active = TRUE
        AND p.account_status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION public.has_active_subscription(p_restaurant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.subscriptions s
    WHERE s.restaurant_id = p_restaurant_id
      AND s.status = 'active'
      AND (s.expiry_date IS NULL OR s.expiry_date > NOW())
  );
$$;

-- ----------------------------------------------------------------------------
-- Enable Row Level Security on EVERY table
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_inquiries ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 1. profiles policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_super_admin())
  WITH CHECK (id = auth.uid() OR public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 2. restaurants policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "restaurants_select_scoped" ON public.restaurants;
CREATE POLICY "restaurants_select_scoped"
  ON public.restaurants FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(id));

DROP POLICY IF EXISTS "restaurants_insert_owner" ON public.restaurants;
CREATE POLICY "restaurants_insert_owner"
  ON public.restaurants FOR INSERT
  TO authenticated
  WITH CHECK (
    (owner_id = auth.uid() AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.account_status = 'active'
    ))
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "restaurants_update_scoped" ON public.restaurants;
CREATE POLICY "restaurants_update_scoped"
  ON public.restaurants FOR UPDATE
  TO authenticated
  USING (public.can_manage_restaurant(id))
  WITH CHECK (
    public.is_super_admin()
    OR (owner_id = auth.uid() AND public.is_restaurant_owner(id))
  );

DROP POLICY IF EXISTS "restaurants_delete_owner_or_admin" ON public.restaurants;
CREATE POLICY "restaurants_delete_owner_or_admin"
  ON public.restaurants FOR DELETE
  TO authenticated
  USING (public.is_restaurant_owner(id) OR public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 3. restaurant_members policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "restaurant_members_select_scoped" ON public.restaurant_members;
CREATE POLICY "restaurant_members_select_scoped"
  ON public.restaurant_members FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id) OR user_id = auth.uid());

DROP POLICY IF EXISTS "restaurant_members_manage_owner_or_admin" ON public.restaurant_members;
CREATE POLICY "restaurant_members_manage_owner_or_admin"
  ON public.restaurant_members FOR ALL
  TO authenticated
  USING (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin())
  WITH CHECK (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 4. restaurant_settings policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "restaurant_settings_select_scoped" ON public.restaurant_settings;
CREATE POLICY "restaurant_settings_select_scoped"
  ON public.restaurant_settings FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

DROP POLICY IF EXISTS "restaurant_settings_update_scoped" ON public.restaurant_settings;
CREATE POLICY "restaurant_settings_update_scoped"
  ON public.restaurant_settings FOR UPDATE
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id))
  WITH CHECK (public.can_manage_restaurant(restaurant_id));

-- ----------------------------------------------------------------------------
-- 5. menu_categories policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "menu_categories_all_scoped" ON public.menu_categories;
CREATE POLICY "menu_categories_all_scoped"
  ON public.menu_categories FOR ALL
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id))
  WITH CHECK (public.can_manage_restaurant(restaurant_id));

-- ----------------------------------------------------------------------------
-- 6. menu_items policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "menu_items_all_scoped" ON public.menu_items;
CREATE POLICY "menu_items_all_scoped"
  ON public.menu_items FOR ALL
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id))
  WITH CHECK (public.can_manage_restaurant(restaurant_id));

-- ----------------------------------------------------------------------------
-- 7. restaurant_tables policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "restaurant_tables_all_scoped" ON public.restaurant_tables;
CREATE POLICY "restaurant_tables_all_scoped"
  ON public.restaurant_tables FOR ALL
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id))
  WITH CHECK (public.can_manage_restaurant(restaurant_id));

-- ----------------------------------------------------------------------------
-- 8. orders policies (public inserts happen ONLY via place_public_order RPC)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "orders_select_scoped" ON public.orders;
CREATE POLICY "orders_select_scoped"
  ON public.orders FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

DROP POLICY IF EXISTS "orders_update_scoped" ON public.orders;
CREATE POLICY "orders_update_scoped"
  ON public.orders FOR UPDATE
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id))
  WITH CHECK (public.can_manage_restaurant(restaurant_id));

-- ----------------------------------------------------------------------------
-- 9. order_items policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "order_items_select_scoped" ON public.order_items;
CREATE POLICY "order_items_select_scoped"
  ON public.order_items FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

-- ----------------------------------------------------------------------------
-- 10. reviews policies (public inserts happen ONLY via submit_public_review RPC)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "reviews_select_scoped" ON public.reviews;
CREATE POLICY "reviews_select_scoped"
  ON public.reviews FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

DROP POLICY IF EXISTS "reviews_update_admin" ON public.reviews;
CREATE POLICY "reviews_update_admin"
  ON public.reviews FOR UPDATE
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "reviews_delete_admin" ON public.reviews;
CREATE POLICY "reviews_delete_admin"
  ON public.reviews FOR DELETE
  TO authenticated
  USING (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 11. subscriptions policies (owners can ONLY read; mutations via RPC / Super Admin)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "subscriptions_select_scoped" ON public.subscriptions;
CREATE POLICY "subscriptions_select_scoped"
  ON public.subscriptions FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

DROP POLICY IF EXISTS "subscriptions_admin_all" ON public.subscriptions;
CREATE POLICY "subscriptions_admin_all"
  ON public.subscriptions FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 12. subscription_history policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "subscription_history_select_scoped" ON public.subscription_history;
CREATE POLICY "subscription_history_select_scoped"
  ON public.subscription_history FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

DROP POLICY IF EXISTS "subscription_history_admin_insert" ON public.subscription_history;
CREATE POLICY "subscription_history_admin_insert"
  ON public.subscription_history FOR INSERT
  TO authenticated
  WITH CHECK (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 13. admin_audit_logs policies (Super Admin ONLY)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "admin_audit_logs_super_admin_select" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_super_admin_select"
  ON public.admin_audit_logs FOR SELECT
  TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS "admin_audit_logs_super_admin_insert" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_super_admin_insert"
  ON public.admin_audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 14. contact_inquiries policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "contact_inquiries_public_insert" ON public.contact_inquiries;
CREATE POLICY "contact_inquiries_public_insert"
  ON public.contact_inquiries FOR INSERT
  TO anon, authenticated
  WITH CHECK (char_length(trim(name)) >= 1 AND char_length(trim(phone)) >= 7);

DROP POLICY IF EXISTS "contact_inquiries_admin_select" ON public.contact_inquiries;
CREATE POLICY "contact_inquiries_admin_select"
  ON public.contact_inquiries FOR SELECT
  TO authenticated
  USING (public.is_super_admin());

-- ============================================================================
-- SECURE PUBLIC & PRIVILEGED RPC FUNCTIONS
-- ============================================================================

-- ----------------------------------------------------------------------------
-- RPC 1: get_public_restaurant_menu
-- Returns sanitized public menu payload (no private owner email/subscription internals)
-- Supports ?table=4 (table_number) OR ?table=<uuid> (table_id)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_restaurant_menu(
  p_slug TEXT,
  p_table_param TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_restaurant public.restaurants%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_table public.restaurant_tables%ROWTYPE;
  v_has_table BOOLEAN := FALSE;
  v_table_inactive BOOLEAN := FALSE;
  v_sub_active BOOLEAN := FALSE;
  v_categories JSONB;
  v_items JSONB;
  v_recent_reviews JSONB;
  v_avg_rating NUMERIC(3, 2) := 0;
  v_total_reviews INTEGER := 0;
  v_table_num INTEGER;
BEGIN
  SELECT * INTO v_restaurant
  FROM public.restaurants
  WHERE slug = lower(trim(p_slug))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF NOT v_restaurant.is_active THEN
    RETURN jsonb_build_object(
      'status', 'inactive',
      'restaurant', jsonb_build_object(
        'name', v_restaurant.name,
        'slug', v_restaurant.slug,
        'logo_url', v_restaurant.logo_url
      )
    );
  END IF;

  v_sub_active := public.has_active_subscription(v_restaurant.id);
  IF NOT v_sub_active THEN
    RETURN jsonb_build_object(
      'status', 'subscription_expired',
      'restaurant', jsonb_build_object(
        'name', v_restaurant.name,
        'slug', v_restaurant.slug,
        'logo_url', v_restaurant.logo_url
      )
    );
  END IF;

  SELECT * INTO v_settings
  FROM public.restaurant_settings
  WHERE restaurant_id = v_restaurant.id
  LIMIT 1;

  -- Resolve optional table parameter (supports integer table_number OR table UUID)
  IF p_table_param IS NOT NULL AND trim(p_table_param) <> '' THEN
    IF trim(p_table_param) ~ '^[0-9]+$' THEN
      v_table_num := trim(p_table_param)::INTEGER;
      SELECT * INTO v_table
      FROM public.restaurant_tables
      WHERE restaurant_id = v_restaurant.id AND table_number = v_table_num
      LIMIT 1;
    ELSIF trim(p_table_param) ~ '^[0-9a-fA-F-]{36}$' THEN
      SELECT * INTO v_table
      FROM public.restaurant_tables
      WHERE restaurant_id = v_restaurant.id AND id = trim(p_table_param)::UUID
      LIMIT 1;
    END IF;

    IF FOUND THEN
      IF v_table.is_active THEN
        v_has_table := TRUE;
      ELSE
        v_table_inactive := TRUE;
      END IF;
    END IF;
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'description', c.description,
      'display_order', c.display_order
    ) ORDER BY c.display_order ASC, c.created_at ASC
  ), '[]'::jsonb)
  INTO v_categories
  FROM public.menu_categories c
  WHERE c.restaurant_id = v_restaurant.id
    AND c.is_active = TRUE;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', i.id,
      'category_id', i.category_id,
      'name', i.name,
      'description', i.description,
      'price', i.price,
      'image_url', i.image_url,
      'food_type', i.food_type,
      'is_available', i.is_available,
      'is_featured', i.is_featured,
      'display_order', i.display_order
    ) ORDER BY i.display_order ASC, i.created_at ASC
  ), '[]'::jsonb)
  INTO v_items
  FROM public.menu_items i
  JOIN public.menu_categories c ON c.id = i.category_id
  WHERE i.restaurant_id = v_restaurant.id
    AND c.is_active = TRUE;

  SELECT
    COALESCE(ROUND(AVG(r.rating)::numeric, 1), 0),
    COUNT(*)::INTEGER
  INTO v_avg_rating, v_total_reviews
  FROM public.reviews r
  WHERE r.restaurant_id = v_restaurant.id
    AND r.is_published = TRUE;

  SELECT COALESCE(jsonb_agg(sub), '[]'::jsonb)
  INTO v_recent_reviews
  FROM (
    SELECT
      r.id,
      r.customer_name,
      r.rating,
      r.comment,
      r.created_at
    FROM public.reviews r
    WHERE r.restaurant_id = v_restaurant.id
      AND r.is_published = TRUE
    ORDER BY r.created_at DESC
    LIMIT 5
  ) sub;

  RETURN jsonb_build_object(
    'status', 'ok',
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id,
      'name', v_restaurant.name,
      'slug', v_restaurant.slug,
      'description', v_restaurant.description,
      'logo_url', v_restaurant.logo_url,
      'cover_image_url', v_restaurant.cover_image_url,
      'address', v_restaurant.address,
      'city', v_restaurant.city,
      'state', v_restaurant.state,
      'contact_number', v_restaurant.contact_number,
      'whatsapp_number', v_restaurant.whatsapp_number,
      'opening_hours', v_restaurant.opening_hours
    ),
    'settings', jsonb_build_object(
      'currency_code', COALESCE(v_settings.currency_code, 'INR'),
      'currency_symbol', COALESCE(v_settings.currency_symbol, '₹'),
      'whatsapp_order_prefix', COALESCE(v_settings.whatsapp_order_prefix, 'NEW ORDER - INTRAHELP'),
      'allow_whatsapp_orders', COALESCE(v_settings.allow_whatsapp_orders, TRUE),
      'require_customer_phone', COALESCE(v_settings.require_customer_phone, FALSE),
      'tax_note', COALESCE(v_settings.tax_note, ''),
      'welcome_message', COALESCE(v_settings.welcome_message, '')
    ),
    'table', CASE
      WHEN v_has_table THEN jsonb_build_object(
        'id', v_table.id,
        'table_number', v_table.table_number,
        'table_name', v_table.table_name
      )
      ELSE NULL
    END,
    'table_inactive', v_table_inactive,
    'categories', v_categories,
    'items', v_items,
    'reviews_summary', jsonb_build_object(
      'average_rating', v_avg_rating,
      'total_reviews', v_total_reviews,
      'recent', v_recent_reviews
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 2: get_featured_public_restaurant (for landing page live menu shortcut)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_featured_public_restaurant()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_build_object(
        'slug', r.slug,
        'name', r.name,
        'table_number', (
          SELECT t.table_number
          FROM public.restaurant_tables t
          WHERE t.restaurant_id = r.id AND t.is_active = TRUE
          ORDER BY t.table_number ASC
          LIMIT 1
        )
      )
      FROM public.restaurants r
      JOIN public.subscriptions s ON s.restaurant_id = r.id
      WHERE r.is_active = TRUE
        AND s.status = 'active'
        AND (s.expiry_date IS NULL OR s.expiry_date > NOW())
      ORDER BY r.created_at ASC
      LIMIT 1
    ),
    NULL
  );
$$;

-- ----------------------------------------------------------------------------
-- RPC 3: place_public_order
-- Authoritative server-side order creation with price verification,
-- subscription validation, availability validation, and idempotency protection.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.place_public_order(
  p_restaurant_slug TEXT,
  p_table_param TEXT DEFAULT NULL,
  p_customer_name TEXT DEFAULT '',
  p_customer_phone TEXT DEFAULT '',
  p_special_instructions TEXT DEFAULT '',
  p_items JSONB DEFAULT '[]'::jsonb,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_restaurant public.restaurants%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_table public.restaurant_tables%ROWTYPE;
  v_existing_order public.orders%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_item JSONB;
  v_menu_item public.menu_items%ROWTYPE;
  v_qty INTEGER;
  v_line_total NUMERIC(10, 2);
  v_grand_total NUMERIC(10, 2) := 0;
  v_order_code TEXT;
  v_clean_name TEXT := trim(COALESCE(p_customer_name, ''));
  v_clean_phone TEXT := trim(COALESCE(p_customer_phone, ''));
  v_clean_notes TEXT := left(trim(COALESCE(p_special_instructions, '')), 500);
  v_clean_idem TEXT := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_table_id UUID := NULL;
  v_table_num INTEGER := NULL;
  v_table_name TEXT := 'Walk-in / Counter';
  v_items_payload JSONB := '[]'::jsonb;
BEGIN
  -- 1. Validate customer name & items array
  IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 80 THEN
    RAISE EXCEPTION 'Please enter your name (2 to 80 characters).';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Your cart is empty. Add at least one dish before ordering.';
  END IF;

  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Too many items in a single order.';
  END IF;

  -- 2. Resolve restaurant & enforce active status + active subscription
  SELECT * INTO v_restaurant
  FROM public.restaurants
  WHERE slug = lower(trim(p_restaurant_slug))
  LIMIT 1;

  IF NOT FOUND OR NOT v_restaurant.is_active THEN
    RAISE EXCEPTION 'This restaurant is currently unavailable for ordering.';
  END IF;

  IF NOT public.has_active_subscription(v_restaurant.id) THEN
    RAISE EXCEPTION 'This restaurant menu is temporarily paused. Please contact the staff.';
  END IF;

  SELECT * INTO v_settings
  FROM public.restaurant_settings
  WHERE restaurant_id = v_restaurant.id
  LIMIT 1;

  IF COALESCE(v_settings.allow_whatsapp_orders, TRUE) = FALSE THEN
    RAISE EXCEPTION 'Online WhatsApp ordering is temporarily disabled for this restaurant.';
  END IF;

  IF COALESCE(v_settings.require_customer_phone, FALSE) = TRUE AND char_length(v_clean_phone) < 7 THEN
    RAISE EXCEPTION 'Please enter your mobile number to place this order.';
  END IF;

  -- 3. Idempotency check: prevent duplicate orders on double-tap or retries
  IF v_clean_idem IS NOT NULL THEN
    SELECT * INTO v_existing_order
    FROM public.orders
    WHERE idempotency_key = v_clean_idem
      AND restaurant_id = v_restaurant.id
    LIMIT 1;

    IF FOUND THEN
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
          'id', oi.id,
          'menu_item_id', oi.menu_item_id,
          'name', oi.item_name_snapshot,
          'unit_price', oi.unit_price_snapshot,
          'quantity', oi.quantity,
          'line_total', oi.line_total
        ) ORDER BY oi.created_at ASC
      ), '[]'::jsonb)
      INTO v_items_payload
      FROM public.order_items oi
      WHERE oi.order_id = v_existing_order.id;

      RETURN jsonb_build_object(
        'order_id', v_existing_order.id,
        'order_code', v_existing_order.order_code,
        'restaurant_name', v_restaurant.name,
        'whatsapp_number', v_restaurant.whatsapp_number,
        'whatsapp_order_prefix', COALESCE(v_settings.whatsapp_order_prefix, 'NEW ORDER - INTRAHELP'),
        'table_number', v_existing_order.table_number_snapshot,
        'table_name', v_existing_order.table_name_snapshot,
        'customer_name', v_existing_order.customer_name,
        'customer_phone', v_existing_order.customer_phone,
        'special_instructions', v_existing_order.special_instructions,
        'total_amount', v_existing_order.total_amount,
        'status', v_existing_order.status,
        'created_at', v_existing_order.created_at,
        'items', v_items_payload,
        'deduplicated', TRUE
      );
    END IF;
  END IF;

  -- 4. Resolve optional table
  IF p_table_param IS NOT NULL AND trim(p_table_param) <> '' THEN
    IF trim(p_table_param) ~ '^[0-9]+$' THEN
      SELECT * INTO v_table
      FROM public.restaurant_tables
      WHERE restaurant_id = v_restaurant.id
        AND table_number = trim(p_table_param)::INTEGER
      LIMIT 1;
    ELSIF trim(p_table_param) ~ '^[0-9a-fA-F-]{36}$' THEN
      SELECT * INTO v_table
      FROM public.restaurant_tables
      WHERE restaurant_id = v_restaurant.id
        AND id = trim(p_table_param)::UUID
      LIMIT 1;
    END IF;

    IF FOUND THEN
      IF NOT v_table.is_active THEN
        RAISE EXCEPTION 'This table QR code is currently inactive. Please ask staff for assistance.';
      END IF;
      v_table_id := v_table.id;
      v_table_num := v_table.table_number;
      v_table_name := v_table.table_name;
    END IF;
  END IF;

  -- 5. Compute authoritative total strictly from DB prices and check availability
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item ->> 'quantity')::INTEGER, 0);
    IF v_qty < 1 OR v_qty > 99 THEN
      RAISE EXCEPTION 'Each item quantity must be between 1 and 99.';
    END IF;

    SELECT mi.* INTO v_menu_item
    FROM public.menu_items mi
    JOIN public.menu_categories mc ON mc.id = mi.category_id
    WHERE mi.id = (v_item ->> 'menu_item_id')::UUID
      AND mi.restaurant_id = v_restaurant.id
      AND mc.is_active = TRUE
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'One or more menu items are no longer available.';
    END IF;

    IF NOT v_menu_item.is_available THEN
      RAISE EXCEPTION '"%" is currently sold out. Please remove it from your cart.', v_menu_item.name;
    END IF;

    v_line_total := ROUND((v_menu_item.price * v_qty)::numeric, 2);
    v_grand_total := v_grand_total + v_line_total;
  END LOOP;

  -- 6. Insert order + order_items atomically
  v_order_code := 'ORD-' || nextval('public.order_code_seq')::TEXT;

  INSERT INTO public.orders (
    restaurant_id,
    table_id,
    table_number_snapshot,
    table_name_snapshot,
    order_code,
    idempotency_key,
    customer_name,
    customer_phone,
    special_instructions,
    total_amount,
    status
  )
  VALUES (
    v_restaurant.id,
    v_table_id,
    v_table_num,
    v_table_name,
    v_order_code,
    v_clean_idem,
    v_clean_name,
    v_clean_phone,
    v_clean_notes,
    v_grand_total,
    'pending'
  )
  RETURNING * INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    SELECT * INTO v_menu_item
    FROM public.menu_items
    WHERE id = (v_item ->> 'menu_item_id')::UUID
      AND restaurant_id = v_restaurant.id
    LIMIT 1;

    v_line_total := ROUND((v_menu_item.price * v_qty)::numeric, 2);

    INSERT INTO public.order_items (
      order_id,
      restaurant_id,
      menu_item_id,
      item_name_snapshot,
      unit_price_snapshot,
      quantity,
      line_total
    )
    VALUES (
      v_order.id,
      v_restaurant.id,
      v_menu_item.id,
      v_menu_item.name,
      v_menu_item.price,
      v_qty,
      v_line_total
    );

    v_items_payload := v_items_payload || jsonb_build_object(
      'menu_item_id', v_menu_item.id,
      'name', v_menu_item.name,
      'unit_price', v_menu_item.price,
      'quantity', v_qty,
      'line_total', v_line_total
    );
  END LOOP;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'order_code', v_order.order_code,
    'restaurant_name', v_restaurant.name,
    'whatsapp_number', v_restaurant.whatsapp_number,
    'whatsapp_order_prefix', COALESCE(v_settings.whatsapp_order_prefix, 'NEW ORDER - INTRAHELP'),
    'table_number', v_order.table_number_snapshot,
    'table_name', v_order.table_name_snapshot,
    'customer_name', v_order.customer_name,
    'customer_phone', v_order.customer_phone,
    'special_instructions', v_order.special_instructions,
    'total_amount', v_order.total_amount,
    'status', v_order.status,
    'created_at', v_order.created_at,
    'items', v_items_payload,
    'deduplicated', FALSE
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 4: submit_public_review
-- Allows customers to submit a rating (1-5) and optional comment safely.
-- Prevents duplicate reviews per order_id.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_public_review(
  p_restaurant_slug TEXT,
  p_order_id UUID DEFAULT NULL,
  p_customer_name TEXT DEFAULT '',
  p_rating INTEGER DEFAULT 5,
  p_comment TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_restaurant public.restaurants%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_review public.reviews%ROWTYPE;
  v_clean_name TEXT := trim(COALESCE(p_customer_name, ''));
  v_clean_comment TEXT := left(trim(COALESCE(p_comment, '')), 600);
  v_order_code TEXT := '';
BEGIN
  IF p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'Rating must be between 1 and 5 stars.';
  END IF;

  IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 80 THEN
    RAISE EXCEPTION 'Please enter your name.';
  END IF;

  SELECT * INTO v_restaurant
  FROM public.restaurants
  WHERE slug = lower(trim(p_restaurant_slug))
    AND is_active = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found.';
  END IF;

  IF p_order_id IS NOT NULL THEN
    SELECT * INTO v_order
    FROM public.orders
    WHERE id = p_order_id
      AND restaurant_id = v_restaurant.id
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order reference is invalid for this restaurant.';
    END IF;

    IF EXISTS (SELECT 1 FROM public.reviews WHERE order_id = p_order_id) THEN
      RAISE EXCEPTION 'You have already submitted a review for this order.';
    END IF;

    v_order_code := v_order.order_code;
  END IF;

  INSERT INTO public.reviews (
    restaurant_id,
    order_id,
    order_code_snapshot,
    customer_name,
    rating,
    comment,
    is_published
  )
  VALUES (
    v_restaurant.id,
    p_order_id,
    v_order_code,
    v_clean_name,
    p_rating,
    v_clean_comment,
    TRUE
  )
  RETURNING * INTO v_review;

  RETURN jsonb_build_object(
    'id', v_review.id,
    'rating', v_review.rating,
    'comment', v_review.comment,
    'customer_name', v_review.customer_name,
    'created_at', v_review.created_at
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 5: admin_manage_subscription (Super Admin ONLY)
-- Actions: 'activate', 'extend', 'expire', 'suspend'
-- Never deletes any restaurant, menu, table, or order data.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_manage_subscription(
  p_subscription_id UUID,
  p_action TEXT,
  p_days INTEGER DEFAULT 30,
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub public.subscriptions%ROWTYPE;
  v_prev_expiry TIMESTAMPTZ;
  v_new_start TIMESTAMPTZ;
  v_new_expiry TIMESTAMPTZ;
  v_new_status TEXT;
  v_history_action TEXT;
  v_days INTEGER := GREATEST(1, LEAST(COALESCE(p_days, 30), 365));
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required.';
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE id = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found.';
  END IF;

  v_prev_expiry := v_sub.expiry_date;

  IF p_action = 'activate' THEN
    v_new_status := 'active';
    v_new_start := NOW();
    v_new_expiry := NOW() + make_interval(days => v_days);
    v_history_action := 'activated';
  ELSIF p_action = 'extend' THEN
    v_new_status := 'active';
    v_new_start := COALESCE(v_sub.start_date, NOW());
    v_new_expiry := GREATEST(COALESCE(v_sub.expiry_date, NOW()), NOW()) + make_interval(days => v_days);
    v_history_action := 'extended';
  ELSIF p_action = 'expire' THEN
    v_new_status := 'expired';
    v_new_start := v_sub.start_date;
    v_new_expiry := LEAST(COALESCE(v_sub.expiry_date, NOW()), NOW());
    v_history_action := 'expired';
    v_days := 0;
  ELSIF p_action = 'suspend' THEN
    v_new_status := 'suspended';
    v_new_start := v_sub.start_date;
    v_new_expiry := v_sub.expiry_date;
    v_history_action := 'suspended';
    v_days := 0;
  ELSE
    RAISE EXCEPTION 'Unsupported subscription action: %', p_action;
  END IF;

  UPDATE public.subscriptions
  SET
    status = v_new_status,
    start_date = v_new_start,
    expiry_date = v_new_expiry
  WHERE id = v_sub.id
  RETURNING * INTO v_sub;

  INSERT INTO public.subscription_history (
    subscription_id,
    restaurant_id,
    owner_id,
    action,
    amount,
    duration_days,
    previous_expiry_date,
    new_expiry_date,
    is_demo,
    notes,
    performed_by
  )
  VALUES (
    v_sub.id,
    v_sub.restaurant_id,
    v_sub.owner_id,
    v_history_action,
    CASE WHEN v_days > 0 THEN v_sub.monthly_amount ELSE 0 END,
    v_days,
    v_prev_expiry,
    v_new_expiry,
    FALSE,
    COALESCE(NULLIF(trim(p_notes), ''), 'Updated by Super Admin'),
    auth.uid()
  );

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    'subscription_' || v_history_action,
    'subscriptions',
    v_sub.id,
    jsonb_build_object(
      'restaurant_id', v_sub.restaurant_id,
      'previous_expiry', v_prev_expiry,
      'new_expiry', v_new_expiry,
      'status', v_new_status,
      'days', v_days,
      'notes', p_notes
    )
  );

  RETURN to_jsonb(v_sub);
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 6: admin_set_owner_status (Super Admin ONLY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_owner_status(
  p_owner_id UUID,
  p_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required.';
  END IF;

  IF p_status NOT IN ('active', 'inactive', 'suspended') THEN
    RAISE EXCEPTION 'Invalid account status.';
  END IF;

  IF p_owner_id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot change your own Super Admin account status.';
  END IF;

  UPDATE public.profiles
  SET account_status = p_status
  WHERE id = p_owner_id
  RETURNING * INTO v_profile;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Owner profile not found.';
  END IF;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    'owner_status_changed',
    'profiles',
    p_owner_id,
    jsonb_build_object('new_status', p_status, 'email', v_profile.email)
  );

  RETURN to_jsonb(v_profile);
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 7: admin_set_restaurant_active (Super Admin ONLY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_restaurant_active(
  p_restaurant_id UUID,
  p_is_active BOOLEAN,
  p_note TEXT DEFAULT ''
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
  SET is_active = p_is_active
  WHERE id = p_restaurant_id
  RETURNING * INTO v_rest;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found.';
  END IF;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    CASE WHEN p_is_active THEN 'restaurant_activated' ELSE 'restaurant_deactivated' END,
    'restaurants',
    p_restaurant_id,
    jsonb_build_object('name', v_rest.name, 'slug', v_rest.slug, 'note', p_note)
  );

  RETURN to_jsonb(v_rest);
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 8: admin_moderate_review (Super Admin ONLY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_moderate_review(
  p_review_id UUID,
  p_is_published BOOLEAN,
  p_note TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_review public.reviews%ROWTYPE;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required.';
  END IF;

  UPDATE public.reviews
  SET
    is_published = p_is_published,
    moderated_by = auth.uid(),
    moderation_note = COALESCE(p_note, '')
  WHERE id = p_review_id
  RETURNING * INTO v_review;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Review not found.';
  END IF;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    CASE WHEN p_is_published THEN 'review_published' ELSE 'review_hidden' END,
    'reviews',
    p_review_id,
    jsonb_build_object('restaurant_id', v_review.restaurant_id, 'note', p_note)
  );

  RETURN to_jsonb(v_review);
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 9: owner_request_demo_renewal (CLEARLY LABELED DEMO ONLY — NO REAL MONEY)
-- Idempotent 30-day demo renewal for testing expired subscription reactivation
-- before configuring live billing or manual Super Admin renewals.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_request_demo_renewal(
  p_restaurant_id UUID,
  p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub public.subscriptions%ROWTYPE;
  v_prev_expiry TIMESTAMPTZ;
  v_new_expiry TIMESTAMPTZ;
  v_clean_idem TEXT := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
BEGIN
  IF NOT public.is_restaurant_owner(p_restaurant_id) THEN
    RAISE EXCEPTION 'Forbidden: Only the restaurant owner can trigger a demo renewal.';
  END IF;

  IF v_clean_idem IS NULL THEN
    RAISE EXCEPTION 'Idempotency key is required.';
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE restaurant_id = p_restaurant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription record not found.';
  END IF;

  -- Idempotency protection: repeated clicks never extend twice
  IF EXISTS (
    SELECT 1 FROM public.subscription_history
    WHERE idempotency_key = v_clean_idem
  ) THEN
    RETURN to_jsonb(v_sub);
  END IF;

  v_prev_expiry := v_sub.expiry_date;
  v_new_expiry := GREATEST(COALESCE(v_sub.expiry_date, NOW()), NOW()) + INTERVAL '30 days';

  UPDATE public.subscriptions
  SET
    status = 'active',
    start_date = COALESCE(start_date, NOW()),
    expiry_date = v_new_expiry
  WHERE id = v_sub.id
  RETURNING * INTO v_sub;

  INSERT INTO public.subscription_history (
    subscription_id,
    restaurant_id,
    owner_id,
    action,
    amount,
    duration_days,
    previous_expiry_date,
    new_expiry_date,
    is_demo,
    idempotency_key,
    notes,
    performed_by
  )
  VALUES (
    v_sub.id,
    v_sub.restaurant_id,
    v_sub.owner_id,
    'demo_renewal',
    v_sub.monthly_amount,
    30,
    v_prev_expiry,
    v_new_expiry,
    TRUE,
    v_clean_idem,
    'DEMO ONLY — Simulated 30-day renewal (no real payment processed)',
    auth.uid()
  );

  RETURN to_jsonb(v_sub);
END;
$$;

-- Grant explicit RPC execution permissions
GRANT EXECUTE ON FUNCTION public.get_public_restaurant_menu(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_featured_public_restaurant() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_public_order(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_review(TEXT, UUID, TEXT, INTEGER, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_manage_subscription(UUID, TEXT, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_owner_status(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_restaurant_active(UUID, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_moderate_review(UUID, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_request_demo_renewal(UUID, TEXT) TO authenticated;
