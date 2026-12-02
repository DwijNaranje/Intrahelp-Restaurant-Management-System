-- ============================================================================
-- Café Durga (Intrahelp Platform) — RLS Policies & Trusted RPC Functions
-- Migration: 002_cafe_durga_rls_and_rpcs.sql
-- Execution Order: 2 of 4 (Run AFTER 001_cafe_durga_schema.sql)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helper Authorization Functions (SECURITY DEFINER, pinned search_path)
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
  SELECT
    p_restaurant_id IS NOT NULL
    AND EXISTS (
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
    p_restaurant_id IS NOT NULL
    AND (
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
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.manager_has_permission(p_restaurant_id UUID, p_perm TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_restaurant_id IS NOT NULL
    AND (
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
          AND COALESCE((rm.permissions ->> p_perm)::BOOLEAN, FALSE) = TRUE
      )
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
    JOIN public.restaurants r ON r.id = s.restaurant_id
    LEFT JOIN public.profiles p ON p.id = r.owner_id
    WHERE s.restaurant_id = p_restaurant_id
      AND r.is_active = TRUE
      AND (r.owner_id IS NULL OR p.account_status = 'active')
      AND s.status = 'active'
      AND (s.expiry_date IS NULL OR s.expiry_date > NOW())
  );
$$;

-- ----------------------------------------------------------------------------
-- Enable RLS on ALL 14 tables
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
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 1. profiles policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.restaurant_members rm
      WHERE rm.user_id = profiles.id
        AND (
          public.is_restaurant_owner(rm.restaurant_id)
          OR public.manager_has_permission(rm.restaurant_id, 'can_manage_managers')
        )
    )
  );

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_super_admin())
  WITH CHECK (id = auth.uid() OR public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 2. restaurants policies (only owner or super_admin may mutate restaurant settings)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "restaurants_select_scoped" ON public.restaurants;
CREATE POLICY "restaurants_select_scoped"
  ON public.restaurants FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(id));

DROP POLICY IF EXISTS "restaurants_insert_admin_only" ON public.restaurants;
CREATE POLICY "restaurants_insert_admin_only"
  ON public.restaurants FOR INSERT
  TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "restaurants_update_owner_or_admin" ON public.restaurants;
CREATE POLICY "restaurants_update_owner_or_admin"
  ON public.restaurants FOR UPDATE
  TO authenticated
  USING (public.is_restaurant_owner(id) OR public.is_super_admin())
  WITH CHECK (
    public.is_super_admin()
    OR (owner_id = auth.uid() AND public.is_restaurant_owner(id))
  );

DROP POLICY IF EXISTS "restaurants_delete_admin_only" ON public.restaurants;
CREATE POLICY "restaurants_delete_admin_only"
  ON public.restaurants FOR DELETE
  TO authenticated
  USING (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 3. restaurant_members policies (owners & permitted managers manage staff)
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
  USING (
    public.is_super_admin()
    OR public.is_restaurant_owner(restaurant_id)
    OR (
      member_role = 'manager'
      AND user_id <> auth.uid()
      AND public.manager_has_permission(restaurant_id, 'can_manage_managers')
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      public.is_restaurant_owner(restaurant_id)
      AND member_role IN ('owner', 'manager')
    )
    OR (
      member_role = 'manager'
      AND user_id <> auth.uid()
      AND public.manager_has_permission(restaurant_id, 'can_manage_managers')
    )
  );

-- ----------------------------------------------------------------------------
-- 4. restaurant_settings policies (managers read-only; owner/admin update)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "restaurant_settings_select_scoped" ON public.restaurant_settings;
CREATE POLICY "restaurant_settings_select_scoped"
  ON public.restaurant_settings FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

DROP POLICY IF EXISTS "restaurant_settings_update_owner_or_admin" ON public.restaurant_settings;
CREATE POLICY "restaurant_settings_update_owner_or_admin"
  ON public.restaurant_settings FOR UPDATE
  TO authenticated
  USING (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin())
  WITH CHECK (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 5. menu_categories policies (managers read; owner/admin full CRUD)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "menu_categories_select_scoped" ON public.menu_categories;
CREATE POLICY "menu_categories_select_scoped"
  ON public.menu_categories FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

DROP POLICY IF EXISTS "menu_categories_write_owner_or_admin" ON public.menu_categories;
CREATE POLICY "menu_categories_write_owner_or_admin"
  ON public.menu_categories FOR ALL
  TO authenticated
  USING (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin())
  WITH CHECK (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 6. menu_items policies (managers read & update via permission-checked RPC; owner/admin full CRUD)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "menu_items_select_scoped" ON public.menu_items;
CREATE POLICY "menu_items_select_scoped"
  ON public.menu_items FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

DROP POLICY IF EXISTS "menu_items_write_owner_or_admin" ON public.menu_items;
CREATE POLICY "menu_items_write_owner_or_admin"
  ON public.menu_items FOR ALL
  TO authenticated
  USING (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin())
  WITH CHECK (
    (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin())
    AND EXISTS (
      SELECT 1 FROM public.menu_categories mc
      WHERE mc.id = category_id
        AND mc.restaurant_id = menu_items.restaurant_id
    )
  );

-- ----------------------------------------------------------------------------
-- 7. restaurant_tables policies (managers read; owner/admin full CRUD)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "restaurant_tables_select_scoped" ON public.restaurant_tables;
CREATE POLICY "restaurant_tables_select_scoped"
  ON public.restaurant_tables FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

DROP POLICY IF EXISTS "restaurant_tables_write_owner_or_admin" ON public.restaurant_tables;
CREATE POLICY "restaurant_tables_write_owner_or_admin"
  ON public.restaurant_tables FOR ALL
  TO authenticated
  USING (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin())
  WITH CHECK (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 8. orders policies (NO anon access; mutations go through update_order_workflow RPC)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "orders_select_scoped" ON public.orders;
CREATE POLICY "orders_select_scoped"
  ON public.orders FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

-- ----------------------------------------------------------------------------
-- 9. order_items policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "order_items_select_scoped" ON public.order_items;
CREATE POLICY "order_items_select_scoped"
  ON public.order_items FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

-- ----------------------------------------------------------------------------
-- 10. order_status_history policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "order_status_history_select_scoped" ON public.order_status_history;
CREATE POLICY "order_status_history_select_scoped"
  ON public.order_status_history FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

-- ----------------------------------------------------------------------------
-- 11. reviews policies (managers & owners view; owner & super_admin moderate)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "reviews_select_scoped" ON public.reviews;
CREATE POLICY "reviews_select_scoped"
  ON public.reviews FOR SELECT
  TO authenticated
  USING (public.can_manage_restaurant(restaurant_id));

DROP POLICY IF EXISTS "reviews_moderate_owner_or_admin" ON public.reviews;
CREATE POLICY "reviews_moderate_owner_or_admin"
  ON public.reviews FOR UPDATE
  TO authenticated
  USING (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin())
  WITH CHECK (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin());

DROP POLICY IF EXISTS "reviews_delete_admin" ON public.reviews;
CREATE POLICY "reviews_delete_admin"
  ON public.reviews FOR DELETE
  TO authenticated
  USING (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 12. subscriptions policies (owners read-only; Super Admin exclusively mutates)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "subscriptions_select_owner_or_admin" ON public.subscriptions;
CREATE POLICY "subscriptions_select_owner_or_admin"
  ON public.subscriptions FOR SELECT
  TO authenticated
  USING (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin());

DROP POLICY IF EXISTS "subscriptions_admin_all" ON public.subscriptions;
CREATE POLICY "subscriptions_admin_all"
  ON public.subscriptions FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 13. subscription_history policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "subscription_history_select_owner_or_admin" ON public.subscription_history;
CREATE POLICY "subscription_history_select_owner_or_admin"
  ON public.subscription_history FOR SELECT
  TO authenticated
  USING (public.is_restaurant_owner(restaurant_id) OR public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 14. admin_audit_logs policies (Super Admin ONLY)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "admin_audit_logs_super_admin_select" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_super_admin_select"
  ON public.admin_audit_logs FOR SELECT
  TO authenticated
  USING (public.is_super_admin());

-- ============================================================================
-- SECURE PUBLIC & STAFF RPC FUNCTIONS
-- ============================================================================

-- ----------------------------------------------------------------------------
-- RPC 1: get_public_restaurant_menu
-- Returns public restaurant profile, categories, items, extras, active table,
-- and ONLY approved (is_published = TRUE) customer reviews.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_restaurant_menu(
  p_slug TEXT DEFAULT 'cafe-durga',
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
  v_categories JSONB;
  v_items JSONB;
  v_approved_reviews JSONB;
  v_avg_rating NUMERIC(3, 1) := 0;
  v_total_reviews INTEGER := 0;
  v_table_num INTEGER;
  v_table_uuid UUID;
BEGIN
  SELECT * INTO v_restaurant
  FROM public.restaurants
  WHERE slug = lower(trim(COALESCE(NULLIF(p_slug, ''), 'cafe-durga')))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF NOT v_restaurant.is_active THEN
    RETURN jsonb_build_object(
      'status', 'inactive',
      'restaurant', jsonb_build_object(
        'name', v_restaurant.name,
        'branch_name', v_restaurant.branch_name,
        'slug', v_restaurant.slug,
        'logo_url', v_restaurant.logo_url
      )
    );
  END IF;

  IF NOT public.has_active_subscription(v_restaurant.id) THEN
    RETURN jsonb_build_object(
      'status', 'subscription_inactive',
      'restaurant', jsonb_build_object(
        'name', v_restaurant.name,
        'branch_name', v_restaurant.branch_name,
        'slug', v_restaurant.slug,
        'logo_url', v_restaurant.logo_url
      )
    );
  END IF;

  SELECT * INTO v_settings
  FROM public.restaurant_settings
  WHERE restaurant_id = v_restaurant.id
  LIMIT 1;

  IF p_table_param IS NOT NULL AND trim(p_table_param) <> '' THEN
    v_table_num := public.try_parse_positive_int(p_table_param);
    v_table_uuid := public.try_parse_uuid(p_table_param);

    IF v_table_num IS NOT NULL THEN
      SELECT * INTO v_table
      FROM public.restaurant_tables
      WHERE restaurant_id = v_restaurant.id AND table_number = v_table_num
      LIMIT 1;
    ELSIF v_table_uuid IS NOT NULL THEN
      SELECT * INTO v_table
      FROM public.restaurant_tables
      WHERE restaurant_id = v_restaurant.id AND id = v_table_uuid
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
      'display_order', c.display_order,
      'is_extras_category', c.is_extras_category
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
      'is_extra_charge', i.is_extra_charge,
      'needs_owner_verification', i.needs_owner_verification,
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
  INTO v_approved_reviews
  FROM (
    SELECT r.id, r.customer_name, r.rating, r.comment, r.created_at
    FROM public.reviews r
    WHERE r.restaurant_id = v_restaurant.id
      AND r.is_published = TRUE
    ORDER BY r.created_at DESC
    LIMIT 24
  ) sub;

  RETURN jsonb_build_object(
    'status', 'ok',
    'restaurant', jsonb_build_object(
      'name', v_restaurant.name,
      'branch_name', v_restaurant.branch_name,
      'slug', v_restaurant.slug,
      'description', v_restaurant.description,
      'logo_url', v_restaurant.logo_url,
      'cover_image_url', v_restaurant.cover_image_url,
      'address', v_restaurant.address,
      'city', v_restaurant.city,
      'state', v_restaurant.state,
      'pincode', v_restaurant.pincode,
      'contact_number', v_restaurant.contact_number,
      'secondary_contact_number', v_restaurant.secondary_contact_number,
      'whatsapp_number', v_restaurant.whatsapp_number,
      'whatsapp_verified', v_restaurant.whatsapp_verified,
      'opening_hours', v_restaurant.opening_hours,
      'google_maps_url', v_restaurant.google_maps_url,
      'instagram_url', v_restaurant.instagram_url,
      'facebook_url', v_restaurant.facebook_url,
      'hero_heading', v_restaurant.hero_heading,
      'hero_subtext', v_restaurant.hero_subtext,
      'about_story', v_restaurant.about_story
    ),
    'settings', jsonb_build_object(
      'currency_code', COALESCE(v_settings.currency_code, 'INR'),
      'currency_symbol', COALESCE(v_settings.currency_symbol, '₹'),
      'whatsapp_order_prefix', COALESCE(v_settings.whatsapp_order_prefix, 'NEW ORDER - CAFE DURGA'),
      'allow_whatsapp_orders', COALESCE(v_settings.allow_whatsapp_orders, TRUE),
      'require_customer_phone', COALESCE(v_settings.require_customer_phone, TRUE),
      'allow_walkin_orders', COALESCE(v_settings.allow_walkin_orders, FALSE),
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
      'approved', v_approved_reviews
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 2: place_public_order
-- Authoritative server-side order creation with DB pricing, table QR check,
-- race-safe idempotency, cryptographic tracking_token, and initial status history.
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
  v_existing public.orders%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_item JSONB;
  v_menu_item public.menu_items%ROWTYPE;
  v_menu_item_id UUID;
  v_qty INTEGER;
  v_seen UUID[] := ARRAY[]::UUID[];
  v_line_total NUMERIC(10, 2);
  v_subtotal NUMERIC(10, 2) := 0;
  v_extras NUMERIC(10, 2) := 0;
  v_grand_total NUMERIC(10, 2) := 0;
  v_order_code TEXT;
  v_clean_name TEXT := trim(COALESCE(p_customer_name, ''));
  v_clean_phone TEXT := left(trim(COALESCE(p_customer_phone, '')), 20);
  v_clean_notes TEXT := left(trim(COALESCE(p_special_instructions, '')), 500);
  v_clean_idem TEXT := NULLIF(left(trim(COALESCE(p_idempotency_key, '')), 120), '');
  v_table_num_param INTEGER;
  v_table_uuid_param UUID;
  v_table_id UUID := NULL;
  v_table_num INTEGER := NULL;
  v_table_name TEXT := 'Counter / Walk-in';
  v_items_payload JSONB := '[]'::jsonb;
  v_has_main_dish BOOLEAN := FALSE;
BEGIN
  IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 80 THEN
    RAISE EXCEPTION 'Please enter your name (2 to 80 characters).';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Your cart is empty. Add at least one dish before placing an order.';
  END IF;

  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Too many items in a single order.';
  END IF;

  SELECT * INTO v_restaurant
  FROM public.restaurants
  WHERE slug = lower(trim(COALESCE(NULLIF(p_restaurant_slug, ''), 'cafe-durga')))
  LIMIT 1;

  IF NOT FOUND OR NOT v_restaurant.is_active THEN
    RAISE EXCEPTION 'This restaurant is currently unavailable for ordering.';
  END IF;

  IF NOT public.has_active_subscription(v_restaurant.id) THEN
    RAISE EXCEPTION 'Online table ordering is currently paused for this restaurant.';
  END IF;

  SELECT * INTO v_settings
  FROM public.restaurant_settings
  WHERE restaurant_id = v_restaurant.id
  LIMIT 1;

  IF COALESCE(v_settings.allow_whatsapp_orders, TRUE) = FALSE THEN
    RAISE EXCEPTION 'WhatsApp ordering is temporarily disabled.';
  END IF;

  IF COALESCE(v_settings.require_customer_phone, TRUE) = TRUE
     AND length(regexp_replace(v_clean_phone, '[^0-9]', '', 'g')) < 10 THEN
    RAISE EXCEPTION 'Please enter a valid 10-digit mobile number.';
  END IF;

  -- Pre-check idempotency key for immediate deduplication
  IF v_clean_idem IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.orders
    WHERE idempotency_key = v_clean_idem
      AND restaurant_id = v_restaurant.id
    LIMIT 1;

    IF FOUND THEN
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
          'menu_item_id', oi.menu_item_id,
          'name', oi.item_name_snapshot,
          'unit_price', oi.unit_price_snapshot,
          'is_extra_charge', oi.is_extra_charge,
          'quantity', oi.quantity,
          'line_total', oi.line_total
        ) ORDER BY oi.created_at ASC
      ), '[]'::jsonb)
      INTO v_items_payload
      FROM public.order_items oi
      WHERE oi.order_id = v_existing.id;

      RETURN jsonb_build_object(
        'order_id', v_existing.id,
        'order_code', v_existing.order_code,
        'tracking_token', v_existing.tracking_token,
        'restaurant_name', v_restaurant.name,
        'branch_name', v_restaurant.branch_name,
        'whatsapp_number', v_restaurant.whatsapp_number,
        'whatsapp_order_prefix', COALESCE(v_settings.whatsapp_order_prefix, 'NEW ORDER - CAFE DURGA'),
        'table_number', v_existing.table_number_snapshot,
        'table_name', v_existing.table_name_snapshot,
        'customer_name', v_existing.customer_name,
        'customer_phone', v_existing.customer_phone,
        'special_instructions', v_existing.special_instructions,
        'subtotal_amount', v_existing.subtotal_amount,
        'extras_amount', v_existing.extras_amount,
        'total_amount', v_existing.total_amount,
        'status', v_existing.status,
        'created_at', v_existing.created_at,
        'items', v_items_payload,
        'deduplicated', TRUE
      );
    END IF;
  END IF;

  -- Strict Table QR identification
  IF p_table_param IS NOT NULL AND trim(p_table_param) <> '' THEN
    v_table_num_param := public.try_parse_positive_int(p_table_param);
    v_table_uuid_param := public.try_parse_uuid(p_table_param);

    IF v_table_num_param IS NOT NULL THEN
      SELECT * INTO v_table
      FROM public.restaurant_tables
      WHERE restaurant_id = v_restaurant.id AND table_number = v_table_num_param
      LIMIT 1;
    ELSIF v_table_uuid_param IS NOT NULL THEN
      SELECT * INTO v_table
      FROM public.restaurant_tables
      WHERE restaurant_id = v_restaurant.id AND id = v_table_uuid_param
      LIMIT 1;
    ELSE
      RAISE EXCEPTION 'Invalid table QR code. Please scan the QR code placed on your table.';
    END IF;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Table not found. Please scan a valid Café Durga table QR code.';
    END IF;

    IF NOT v_table.is_active THEN
      RAISE EXCEPTION 'This table QR code is currently inactive. Please contact restaurant staff.';
    END IF;

    v_table_id := v_table.id;
    v_table_num := v_table.table_number;
    v_table_name := v_table.table_name;
  ELSIF COALESCE(v_settings.allow_walkin_orders, FALSE) = FALSE THEN
    RAISE EXCEPTION 'Please scan the QR code on your table to place a dine-in order.';
  END IF;

  -- Authoritative DB price & availability validation
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := public.try_parse_positive_int(v_item ->> 'quantity');
    IF v_qty IS NULL OR v_qty < 1 OR v_qty > 99 THEN
      RAISE EXCEPTION 'Each item quantity must be between 1 and 99.';
    END IF;

    v_menu_item_id := public.try_parse_uuid(v_item ->> 'menu_item_id');
    IF v_menu_item_id IS NULL THEN
      RAISE EXCEPTION 'One or more menu items are invalid.';
    END IF;

    IF v_menu_item_id = ANY(v_seen) THEN
      RAISE EXCEPTION 'Duplicate menu items in the same order payload are not allowed.';
    END IF;
    v_seen := array_append(v_seen, v_menu_item_id);

    SELECT mi.* INTO v_menu_item
    FROM public.menu_items mi
    JOIN public.menu_categories mc ON mc.id = mi.category_id
    WHERE mi.id = v_menu_item_id
      AND mi.restaurant_id = v_restaurant.id
      AND mc.is_active = TRUE
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'One or more menu items are no longer on the menu.';
    END IF;

    IF NOT v_menu_item.is_available THEN
      RAISE EXCEPTION '"%" is currently out of stock. Please remove it from your cart.', v_menu_item.name;
    END IF;

    v_line_total := ROUND((v_menu_item.price * v_qty)::numeric, 2);
    IF v_menu_item.is_extra_charge THEN
      v_extras := v_extras + v_line_total;
    ELSE
      v_has_main_dish := TRUE;
      v_subtotal := v_subtotal + v_line_total;
    END IF;
  END LOOP;

  IF NOT v_has_main_dish THEN
    RAISE EXCEPTION 'Please add at least one food or beverage item alongside extra charges.';
  END IF;

  v_grand_total := ROUND((v_subtotal + v_extras)::numeric, 2);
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
    subtotal_amount,
    extras_amount,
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
    v_subtotal,
    v_extras,
    v_grand_total,
    'pending'
  )
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING * INTO v_order;

  -- Race-safe fallback if a concurrent request inserted the same idempotency_key first
  IF v_order.id IS NULL AND v_clean_idem IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.orders
    WHERE idempotency_key = v_clean_idem
      AND restaurant_id = v_restaurant.id
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order submission conflict. Please try again.';
    END IF;

    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'menu_item_id', oi.menu_item_id,
        'name', oi.item_name_snapshot,
        'unit_price', oi.unit_price_snapshot,
        'is_extra_charge', oi.is_extra_charge,
        'quantity', oi.quantity,
        'line_total', oi.line_total
      ) ORDER BY oi.created_at ASC
    ), '[]'::jsonb)
    INTO v_items_payload
    FROM public.order_items oi
    WHERE oi.order_id = v_existing.id;

    RETURN jsonb_build_object(
      'order_id', v_existing.id,
      'order_code', v_existing.order_code,
      'tracking_token', v_existing.tracking_token,
      'restaurant_name', v_restaurant.name,
      'branch_name', v_restaurant.branch_name,
      'whatsapp_number', v_restaurant.whatsapp_number,
      'whatsapp_order_prefix', COALESCE(v_settings.whatsapp_order_prefix, 'NEW ORDER - CAFE DURGA'),
      'table_number', v_existing.table_number_snapshot,
      'table_name', v_existing.table_name_snapshot,
      'customer_name', v_existing.customer_name,
      'customer_phone', v_existing.customer_phone,
      'special_instructions', v_existing.special_instructions,
      'subtotal_amount', v_existing.subtotal_amount,
      'extras_amount', v_existing.extras_amount,
      'total_amount', v_existing.total_amount,
      'status', v_existing.status,
      'created_at', v_existing.created_at,
      'items', v_items_payload,
      'deduplicated', TRUE
    );
  END IF;

  -- Insert order_items snapshots
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := public.try_parse_positive_int(v_item ->> 'quantity');
    v_menu_item_id := public.try_parse_uuid(v_item ->> 'menu_item_id');

    SELECT * INTO v_menu_item
    FROM public.menu_items
    WHERE id = v_menu_item_id AND restaurant_id = v_restaurant.id
    LIMIT 1;

    v_line_total := ROUND((v_menu_item.price * v_qty)::numeric, 2);

    INSERT INTO public.order_items (
      order_id, restaurant_id, menu_item_id, item_name_snapshot,
      unit_price_snapshot, is_extra_charge, quantity, line_total
    )
    VALUES (
      v_order.id, v_restaurant.id, v_menu_item.id, v_menu_item.name,
      v_menu_item.price, v_menu_item.is_extra_charge, v_qty, v_line_total
    );

    v_items_payload := v_items_payload || jsonb_build_object(
      'menu_item_id', v_menu_item.id,
      'name', v_menu_item.name,
      'unit_price', v_menu_item.price,
      'is_extra_charge', v_menu_item.is_extra_charge,
      'quantity', v_qty,
      'line_total', v_line_total
    );
  END LOOP;

  -- Record initial order_status_history entry
  INSERT INTO public.order_status_history (
    order_id, restaurant_id, previous_status, new_status, changed_by, changed_by_name, note
  )
  VALUES (
    v_order.id, v_restaurant.id, NULL, 'pending', NULL, v_clean_name, 'Order placed via QR menu'
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'order_code', v_order.order_code,
    'tracking_token', v_order.tracking_token,
    'restaurant_name', v_restaurant.name,
    'branch_name', v_restaurant.branch_name,
    'whatsapp_number', v_restaurant.whatsapp_number,
    'whatsapp_order_prefix', COALESCE(v_settings.whatsapp_order_prefix, 'NEW ORDER - CAFE DURGA'),
    'table_number', v_order.table_number_snapshot,
    'table_name', v_order.table_name_snapshot,
    'customer_name', v_order.customer_name,
    'customer_phone', v_order.customer_phone,
    'special_instructions', v_order.special_instructions,
    'subtotal_amount', v_order.subtotal_amount,
    'extras_amount', v_order.extras_amount,
    'total_amount', v_order.total_amount,
    'status', v_order.status,
    'created_at', v_order.created_at,
    'items', v_items_payload,
    'deduplicated', FALSE
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 3: get_order_by_tracking_token (Secure customer order tracking)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_order_by_tracking_token(p_tracking_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_restaurant public.restaurants%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_items JSONB;
  v_history JSONB;
  v_has_review BOOLEAN := FALSE;
BEGIN
  IF p_tracking_token IS NULL OR char_length(trim(p_tracking_token)) < 24 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE tracking_token = trim(p_tracking_token)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_restaurant FROM public.restaurants WHERE id = v_order.restaurant_id LIMIT 1;
  SELECT * INTO v_settings FROM public.restaurant_settings WHERE restaurant_id = v_order.restaurant_id LIMIT 1;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', oi.id,
      'menu_item_id', oi.menu_item_id,
      'name', oi.item_name_snapshot,
      'unit_price', oi.unit_price_snapshot,
      'is_extra_charge', oi.is_extra_charge,
      'quantity', oi.quantity,
      'line_total', oi.line_total
    ) ORDER BY oi.created_at ASC
  ), '[]'::jsonb)
  INTO v_items
  FROM public.order_items oi
  WHERE oi.order_id = v_order.id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', h.id,
      'previous_status', h.previous_status,
      'new_status', h.new_status,
      'created_at', h.created_at
    ) ORDER BY h.created_at ASC
  ), '[]'::jsonb)
  INTO v_history
  FROM public.order_status_history h
  WHERE h.order_id = v_order.id;

  SELECT EXISTS (SELECT 1 FROM public.reviews WHERE order_id = v_order.id) INTO v_has_review;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'order_code', v_order.order_code,
    'tracking_token', v_order.tracking_token,
    'restaurant_name', v_restaurant.name,
    'branch_name', v_restaurant.branch_name,
    'restaurant_slug', v_restaurant.slug,
    'whatsapp_number', v_restaurant.whatsapp_number,
    'whatsapp_order_prefix', COALESCE(v_settings.whatsapp_order_prefix, 'NEW ORDER - CAFE DURGA'),
    'table_number', v_order.table_number_snapshot,
    'table_name', v_order.table_name_snapshot,
    'customer_name', v_order.customer_name,
    'customer_phone', v_order.customer_phone,
    'special_instructions', v_order.special_instructions,
    'subtotal_amount', v_order.subtotal_amount,
    'extras_amount', v_order.extras_amount,
    'total_amount', v_order.total_amount,
    'status', v_order.status,
    'created_at', v_order.created_at,
    'updated_at', v_order.updated_at,
    'items', v_items,
    'status_history', v_history,
    'has_review', v_has_review
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 4: get_orders_by_tracking_tokens (Customer personal order history)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_orders_by_tracking_tokens(p_tokens TEXT[])
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_tokens TEXT[];
  v_result JSONB;
BEGIN
  IF p_tokens IS NULL OR array_length(p_tokens, 1) IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  -- Cap to 30 tokens max per lookup
  v_clean_tokens := p_tokens[1:LEAST(array_length(p_tokens, 1), 30)];

  SELECT COALESCE(jsonb_agg(row_obj ORDER BY created_at DESC), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT
      o.created_at,
      jsonb_build_object(
        'order_id', o.id,
        'order_code', o.order_code,
        'tracking_token', o.tracking_token,
        'restaurant_name', r.name,
        'branch_name', r.branch_name,
        'table_number', o.table_number_snapshot,
        'table_name', o.table_name_snapshot,
        'customer_name', o.customer_name,
        'total_amount', o.total_amount,
        'status', o.status,
        'created_at', o.created_at,
        'item_count', (SELECT COALESCE(SUM(oi.quantity), 0) FROM public.order_items oi WHERE oi.order_id = o.id),
        'has_review', EXISTS (SELECT 1 FROM public.reviews rev WHERE rev.order_id = o.id)
      ) AS row_obj
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE o.tracking_token = ANY(v_clean_tokens)
  ) sub;

  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 5: submit_public_review
-- Requires valid tracking_token; 1 review per order; defaults is_published = FALSE
-- (owner moderation required before public display).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_public_review(
  p_tracking_token TEXT,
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
  v_order public.orders%ROWTYPE;
  v_review public.reviews%ROWTYPE;
  v_clean_name TEXT := trim(COALESCE(p_customer_name, ''));
  v_clean_comment TEXT := left(trim(COALESCE(p_comment, '')), 600);
BEGIN
  IF p_tracking_token IS NULL OR char_length(trim(p_tracking_token)) < 24 THEN
    RAISE EXCEPTION 'An eligible order reference is required to submit a review.';
  END IF;

  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'Rating must be between 1 and 5 stars.';
  END IF;

  IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 80 THEN
    RAISE EXCEPTION 'Please enter your display name (2 to 80 characters).';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE tracking_token = trim(p_tracking_token)
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Eligible order not found for this review.';
  END IF;

  IF v_order.status IN ('rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Reviews can only be submitted for active or completed orders.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.reviews WHERE order_id = v_order.id) THEN
    RAISE EXCEPTION 'A review has already been submitted for this order.';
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
    v_order.restaurant_id,
    v_order.id,
    v_order.order_code,
    v_clean_name,
    p_rating,
    v_clean_comment,
    FALSE
  )
  RETURNING * INTO v_review;

  RETURN jsonb_build_object(
    'id', v_review.id,
    'order_code', v_review.order_code_snapshot,
    'rating', v_review.rating,
    'comment', v_review.comment,
    'customer_name', v_review.customer_name,
    'is_published', v_review.is_published,
    'created_at', v_review.created_at
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 6: update_order_workflow (Owner & Manager status + internal notes + history)
-- Enforces manager permission 'can_complete_orders' server-side.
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

  v_prev_status := v_order.status;
  v_target_status := COALESCE(NULLIF(trim(p_new_status), ''), v_prev_status);
  IF v_target_status NOT IN ('pending', 'accepted', 'rejected', 'preparing', 'ready', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Unsupported order status: %', v_target_status;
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

  IF v_target_status IS DISTINCT FROM v_prev_status OR (p_history_note IS NOT NULL AND trim(p_history_note) <> '') THEN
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
      left(trim(COALESCE(p_history_note, '')), 300)
    );
  END IF;

  RETURN to_jsonb(v_order);
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 7: manager_update_menu_item (Permission-enforced menu updates for managers)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manager_update_menu_item(
  p_item_id UUID,
  p_is_available BOOLEAN DEFAULT NULL,
  p_name TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_price NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.menu_items%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_item FROM public.menu_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Menu item not found.';
  END IF;

  IF NOT public.can_manage_restaurant(v_item.restaurant_id) THEN
    RAISE EXCEPTION 'Forbidden: you do not have access to this restaurant.';
  END IF;

  IF (p_name IS NOT NULL OR p_description IS NOT NULL)
     AND NOT public.manager_has_permission(v_item.restaurant_id, 'can_edit_items') THEN
    RAISE EXCEPTION 'Forbidden: you do not have permission to edit item names or descriptions.';
  END IF;

  IF p_price IS NOT NULL THEN
    IF NOT public.manager_has_permission(v_item.restaurant_id, 'can_edit_prices') THEN
      RAISE EXCEPTION 'Forbidden: you do not have permission to edit menu prices.';
    END IF;
    IF p_price < 0 THEN
      RAISE EXCEPTION 'Price must be zero or positive.';
    END IF;
  END IF;

  UPDATE public.menu_items
  SET
    is_available = COALESCE(p_is_available, is_available),
    name = COALESCE(NULLIF(trim(p_name), ''), name),
    description = COALESCE(p_description, description),
    price = COALESCE(p_price, price)
  WHERE id = v_item.id
  RETURNING * INTO v_item;

  RETURN to_jsonb(v_item);
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 8: owner_assign_manager
-- Assigns an existing Auth profile as manager for a restaurant with granular permissions.
-- Never allows assigning 'owner' or 'super_admin' role via this function.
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

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE lower(email) = v_clean_email
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No user account found for %. Create their credentials first.', v_clean_email;
  END IF;

  IF v_profile.role = 'super_admin' THEN
    RAISE EXCEPTION 'Cannot reassign a Super Admin account as a restaurant manager.';
  END IF;

  IF v_profile.id = auth.uid() AND NOT public.is_restaurant_owner(p_restaurant_id) THEN
    RAISE EXCEPTION 'You cannot modify your own manager permissions.';
  END IF;

  -- Update profile contact info safely (never escalate role above 'manager')
  UPDATE public.profiles
  SET
    full_name = COALESCE(NULLIF(trim(p_display_name), ''), full_name),
    phone = COALESCE(NULLIF(trim(p_contact_phone), ''), phone)
  WHERE id = v_profile.id;

  -- Only Super Admin or Restaurant Owner may grant elevated manager permissions;
  -- delegated managers can only provision base managers with all elevated flags false.
  IF public.is_super_admin() OR public.is_restaurant_owner(p_restaurant_id) THEN
    v_safe_perms := jsonb_build_object(
      'can_edit_prices', COALESCE((p_permissions ->> 'can_edit_prices')::BOOLEAN, FALSE),
      'can_edit_items', COALESCE((p_permissions ->> 'can_edit_items')::BOOLEAN, FALSE),
      'can_complete_orders', COALESCE((p_permissions ->> 'can_complete_orders')::BOOLEAN, FALSE),
      'can_view_analytics', COALESCE((p_permissions ->> 'can_view_analytics')::BOOLEAN, FALSE),
      'can_manage_managers', COALESCE((p_permissions ->> 'can_manage_managers')::BOOLEAN, FALSE)
    );
  ELSE
    v_safe_perms := jsonb_build_object(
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

-- ----------------------------------------------------------------------------
-- RPC 9: admin_manage_subscription (Super Admin ONLY)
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
  v_days INTEGER := GREATEST(0, LEAST(COALESCE(p_days, 30), 365));
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required.';
  END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE id = p_subscription_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found.';
  END IF;

  v_prev_expiry := v_sub.expiry_date;

  IF p_action = 'activate' THEN
    v_new_status := 'active';
    v_new_start := NOW();
    v_new_expiry := CASE WHEN v_days > 0 THEN NOW() + make_interval(days => v_days) ELSE NULL END;
    v_history_action := 'activated';
  ELSIF p_action = 'extend' THEN
    v_new_status := 'active';
    v_new_start := COALESCE(v_sub.start_date, NOW());
    v_new_expiry := GREATEST(COALESCE(v_sub.expiry_date, NOW()), NOW()) + make_interval(days => GREATEST(1, v_days));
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
    expiry_date = v_new_expiry,
    notes = COALESCE(NULLIF(trim(p_notes), ''), notes)
  WHERE id = v_sub.id
  RETURNING * INTO v_sub;

  INSERT INTO public.subscription_history (
    subscription_id, restaurant_id, owner_id, action, amount, duration_days,
    previous_expiry_date, new_expiry_date, notes, performed_by
  )
  VALUES (
    v_sub.id, v_sub.restaurant_id, v_sub.owner_id, v_history_action, 0.00, v_days,
    v_prev_expiry, v_new_expiry, COALESCE(NULLIF(trim(p_notes), ''), 'Updated by Super Admin'), auth.uid()
  );

  INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (
    auth.uid(),
    'subscription_' || v_history_action,
    'subscriptions',
    v_sub.id,
    jsonb_build_object('restaurant_id', v_sub.restaurant_id, 'status', v_new_status, 'days', v_days, 'notes', p_notes)
  );

  RETURN to_jsonb(v_sub);
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 10: admin_assign_restaurant_owner (Super Admin ONLY)
-- Safely links an owner account to a restaurant and sets profile role = 'owner'.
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
  v_profile public.profiles%ROWTYPE;
  v_rest public.restaurants%ROWTYPE;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin access required.';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE lower(email) = lower(trim(COALESCE(p_owner_email, '')))
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User profile not found for %', p_owner_email;
  END IF;

  IF v_profile.role <> 'super_admin' THEN
    UPDATE public.profiles SET role = 'owner', account_status = 'active' WHERE id = v_profile.id;
  END IF;

  UPDATE public.restaurants
  SET owner_id = v_profile.id
  WHERE id = p_restaurant_id
  RETURNING * INTO v_rest;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found.';
  END IF;

  UPDATE public.subscriptions SET owner_id = v_profile.id WHERE restaurant_id = p_restaurant_id;

  INSERT INTO public.restaurant_members (restaurant_id, user_id, member_role, display_name, contact_phone, is_active, permissions)
  VALUES (
    p_restaurant_id,
    v_profile.id,
    'owner',
    v_profile.full_name,
    v_profile.phone,
    TRUE,
    '{"can_edit_prices": true, "can_edit_items": true, "can_complete_orders": true, "can_view_analytics": true, "can_manage_managers": true}'::jsonb
  )
  ON CONFLICT (restaurant_id, user_id) DO UPDATE
  SET member_role = 'owner', is_active = TRUE;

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

-- ============================================================================
-- Least-Privilege Function EXECUTE Grants
-- ============================================================================
REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_restaurant_owner(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_manage_restaurant(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.manager_has_permission(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.has_active_subscription(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_restaurant_owner(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_restaurant(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manager_has_permission(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_public_restaurant_menu(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.place_public_order(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_order_by_tracking_token(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_orders_by_tracking_tokens(TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_public_review(TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_restaurant_menu(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_public_order(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_order_by_tracking_token(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_orders_by_tracking_tokens(TEXT[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_review(TEXT, TEXT, INTEGER, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.update_order_workflow(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.manager_update_menu_item(UUID, BOOLEAN, TEXT, TEXT, NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.owner_assign_manager(UUID, TEXT, TEXT, TEXT, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_manage_subscription(UUID, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_assign_restaurant_owner(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_order_workflow(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manager_update_menu_item(UUID, BOOLEAN, TEXT, TEXT, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_assign_manager(UUID, TEXT, TEXT, TEXT, JSONB, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_manage_subscription(UUID, TEXT, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_restaurant_owner(UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
