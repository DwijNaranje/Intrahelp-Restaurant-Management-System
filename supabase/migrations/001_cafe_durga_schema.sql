-- ============================================================================
-- Café Durga (Intrahelp Platform) — Core PostgreSQL Schema (Non-Destructive)
-- Migration: 001_cafe_durga_schema.sql
-- Execution Order: 1 of 4
-- Safe for existing Supabase projects:
--   - Uses CREATE TABLE IF NOT EXISTS & ALTER TABLE ... ADD COLUMN IF NOT EXISTS
--   - Never drops existing tables, schemas, or business data
--   - NO automatic 30-day free trial or automatic subscription activation
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SEQUENCE IF NOT EXISTS public.order_code_seq START WITH 1001 INCREMENT BY 1;

-- Safe UUID parser with pinned search_path
CREATE OR REPLACE FUNCTION public.try_parse_uuid(p_text TEXT)
RETURNS UUID
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
BEGIN
  IF p_text IS NULL OR trim(p_text) !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN NULL;
  END IF;
  RETURN trim(p_text)::UUID;
END;
$$;

-- Safe positive integer parser with pinned search_path
CREATE OR REPLACE FUNCTION public.try_parse_positive_int(p_text TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := trim(COALESCE(p_text, ''));
  v_num BIGINT;
BEGIN
  IF v_clean !~ '^[0-9]{1,9}$' THEN
    RETURN NULL;
  END IF;
  v_num := v_clean::BIGINT;
  IF v_num < 1 OR v_num > 2147483647 THEN
    RETURN NULL;
  END IF;
  RETURN v_num::INTEGER;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles (1:1 with auth.users; supports super_admin, owner, manager)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'owner',
  account_status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safely adapt existing role constraint if migrating from an earlier Intrahelp schema
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND conname = 'profiles_role_check'
  ) THEN
    ALTER TABLE public.profiles DROP CONSTRAINT profiles_role_check;
  END IF;
  -- Migrate legacy 'restaurant_owner' label safely to 'owner'
  UPDATE public.profiles SET role = 'owner' WHERE role = 'restaurant_owner';
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_role_check
    CHECK (role IN ('super_admin', 'owner', 'manager'));

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND conname = 'profiles_account_status_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_account_status_check
      CHECK (account_status IN ('active', 'inactive', 'suspended'));
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_status ON public.profiles(account_status);

-- ----------------------------------------------------------------------------
-- 2. restaurants (multi-tenant; Café Durga Hinjawadi is the first branch)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.restaurants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  branch_name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  cover_image_url TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT 'Pune',
  state TEXT NOT NULL DEFAULT 'Maharashtra',
  pincode TEXT NOT NULL DEFAULT '',
  contact_number TEXT NOT NULL DEFAULT '',
  secondary_contact_number TEXT NOT NULL DEFAULT '',
  whatsapp_number TEXT NOT NULL DEFAULT '',
  whatsapp_verified BOOLEAN NOT NULL DEFAULT FALSE,
  opening_hours TEXT NOT NULL DEFAULT '',
  google_maps_url TEXT NOT NULL DEFAULT '',
  instagram_url TEXT NOT NULL DEFAULT '',
  facebook_url TEXT NOT NULL DEFAULT '',
  hero_heading TEXT NOT NULL DEFAULT 'Good Food. Great Moments.',
  hero_subtext TEXT NOT NULL DEFAULT '',
  about_story TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Non-destructive column additions if upgrading an existing restaurants table
ALTER TABLE public.restaurants ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS branch_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS secondary_contact_number TEXT NOT NULL DEFAULT '';
ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS whatsapp_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS google_maps_url TEXT NOT NULL DEFAULT '';
ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS instagram_url TEXT NOT NULL DEFAULT '';
ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS facebook_url TEXT NOT NULL DEFAULT '';
ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS hero_heading TEXT NOT NULL DEFAULT 'Good Food. Great Moments.';
ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS hero_subtext TEXT NOT NULL DEFAULT '';
ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS about_story TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_restaurants_owner_id ON public.restaurants(owner_id);
CREATE INDEX IF NOT EXISTS idx_restaurants_slug ON public.restaurants(slug);

-- ----------------------------------------------------------------------------
-- 3. restaurant_members (Owner + Managers with configurable JSONB permissions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.restaurant_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'manager'
    CHECK (member_role IN ('owner', 'manager')),
  display_name TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  permissions JSONB NOT NULL DEFAULT '{
    "can_edit_prices": false,
    "can_edit_items": false,
    "can_complete_orders": false,
    "can_view_analytics": false,
    "can_manage_managers": false
  }'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (restaurant_id, user_id)
);

ALTER TABLE public.restaurant_members ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.restaurant_members ADD COLUMN IF NOT EXISTS contact_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE public.restaurant_members ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{
  "can_edit_prices": false,
  "can_edit_items": false,
  "can_complete_orders": false,
  "can_view_analytics": false,
  "can_manage_managers": false
}'::jsonb;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.restaurant_members'::regclass
      AND conname = 'restaurant_members_member_role_check'
  ) THEN
    ALTER TABLE public.restaurant_members DROP CONSTRAINT restaurant_members_member_role_check;
  END IF;
  UPDATE public.restaurant_members SET member_role = 'manager' WHERE member_role = 'staff';
  ALTER TABLE public.restaurant_members
    ADD CONSTRAINT restaurant_members_member_role_check
    CHECK (member_role IN ('owner', 'manager'));
END;
$$;

CREATE INDEX IF NOT EXISTS idx_restaurant_members_user ON public.restaurant_members(user_id);
CREATE INDEX IF NOT EXISTS idx_restaurant_members_restaurant ON public.restaurant_members(restaurant_id);

-- ----------------------------------------------------------------------------
-- 4. restaurant_settings (1:1 per restaurant)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.restaurant_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL UNIQUE REFERENCES public.restaurants(id) ON DELETE CASCADE,
  currency_code TEXT NOT NULL DEFAULT 'INR',
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  whatsapp_order_prefix TEXT NOT NULL DEFAULT 'NEW ORDER - CAFE DURGA',
  allow_whatsapp_orders BOOLEAN NOT NULL DEFAULT TRUE,
  require_customer_phone BOOLEAN NOT NULL DEFAULT TRUE,
  allow_walkin_orders BOOLEAN NOT NULL DEFAULT FALSE,
  tax_note TEXT NOT NULL DEFAULT '',
  welcome_message TEXT NOT NULL DEFAULT 'Scan your table QR, select your dishes, and place your order directly on WhatsApp.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.restaurant_settings ADD COLUMN IF NOT EXISTS allow_walkin_orders BOOLEAN NOT NULL DEFAULT FALSE;

-- ----------------------------------------------------------------------------
-- 5. menu_categories
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.menu_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 1),
  description TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_extras_category BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.menu_categories ADD COLUMN IF NOT EXISTS is_extras_category BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_menu_categories_unique_name
  ON public.menu_categories(restaurant_id, lower(trim(name)));
CREATE INDEX IF NOT EXISTS idx_menu_categories_restaurant_order
  ON public.menu_categories(restaurant_id, display_order, created_at);

-- ----------------------------------------------------------------------------
-- 6. menu_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES public.menu_categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 1),
  description TEXT NOT NULL DEFAULT '',
  price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  image_url TEXT NOT NULL DEFAULT '',
  food_type TEXT NOT NULL DEFAULT 'veg',
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_extra_charge BOOLEAN NOT NULL DEFAULT FALSE,
  needs_owner_verification BOOLEAN NOT NULL DEFAULT FALSE,
  verification_note TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.menu_items ADD COLUMN IF NOT EXISTS is_extra_charge BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.menu_items ADD COLUMN IF NOT EXISTS needs_owner_verification BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.menu_items ADD COLUMN IF NOT EXISTS verification_note TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.menu_items'::regclass
      AND conname = 'menu_items_food_type_check'
  ) THEN
    ALTER TABLE public.menu_items DROP CONSTRAINT menu_items_food_type_check;
  END IF;
  ALTER TABLE public.menu_items
    ADD CONSTRAINT menu_items_food_type_check
    CHECK (food_type IN ('veg', 'non_veg', 'egg'));
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_menu_items_unique_cat_name
  ON public.menu_items(restaurant_id, category_id, lower(trim(name)));
CREATE INDEX IF NOT EXISTS idx_menu_items_restaurant_id ON public.menu_items(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_menu_items_category_id ON public.menu_items(category_id);

-- ----------------------------------------------------------------------------
-- 7. restaurant_tables
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.restaurant_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  table_number INTEGER NOT NULL CHECK (table_number > 0),
  table_name TEXT NOT NULL CHECK (char_length(trim(table_name)) >= 1),
  qr_code_url TEXT NOT NULL DEFAULT '',
  qr_version INTEGER NOT NULL DEFAULT 1 CHECK (qr_version >= 1),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (restaurant_id, table_number)
);

CREATE INDEX IF NOT EXISTS idx_restaurant_tables_restaurant
  ON public.restaurant_tables(restaurant_id, table_number);

-- ----------------------------------------------------------------------------
-- 8. orders (includes secure unguessable tracking_token & internal_notes)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  table_id UUID REFERENCES public.restaurant_tables(id) ON DELETE SET NULL,
  table_number_snapshot INTEGER,
  table_name_snapshot TEXT NOT NULL DEFAULT '',
  order_code TEXT NOT NULL UNIQUE,
  tracking_token TEXT NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  idempotency_key TEXT UNIQUE,
  customer_name TEXT NOT NULL CHECK (char_length(trim(customer_name)) >= 1),
  customer_phone TEXT NOT NULL DEFAULT '',
  special_instructions TEXT NOT NULL DEFAULT '',
  internal_notes TEXT NOT NULL DEFAULT '',
  subtotal_amount NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
  extras_amount NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (extras_amount >= 0),
  total_amount NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'preparing', 'ready', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS tracking_token TEXT;
UPDATE public.orders SET tracking_token = encode(gen_random_bytes(24), 'hex') WHERE tracking_token IS NULL;
ALTER TABLE public.orders ALTER COLUMN tracking_token SET DEFAULT encode(gen_random_bytes(24), 'hex');
ALTER TABLE public.orders ALTER COLUMN tracking_token SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_tracking_token ON public.orders(tracking_token);

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS internal_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS extras_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_orders_restaurant_created
  ON public.orders(restaurant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);

-- ----------------------------------------------------------------------------
-- 9. order_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  menu_item_id UUID REFERENCES public.menu_items(id) ON DELETE SET NULL,
  item_name_snapshot TEXT NOT NULL,
  unit_price_snapshot NUMERIC(10, 2) NOT NULL CHECK (unit_price_snapshot >= 0),
  is_extra_charge BOOLEAN NOT NULL DEFAULT FALSE,
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 99),
  line_total NUMERIC(10, 2) NOT NULL CHECK (line_total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS is_extra_charge BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_restaurant_id ON public.order_items(restaurant_id);

-- ----------------------------------------------------------------------------
-- 10. order_status_history (audit timeline for every status transition)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  previous_status TEXT,
  new_status TEXT NOT NULL
    CHECK (new_status IN ('pending', 'accepted', 'rejected', 'preparing', 'ready', 'completed', 'cancelled')),
  changed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_by_name TEXT NOT NULL DEFAULT 'Customer',
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order
  ON public.order_status_history(order_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 11. reviews (approved-only public display; one review per eligible order)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  order_code_snapshot TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL CHECK (char_length(trim(customer_name)) >= 1),
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT NOT NULL DEFAULT '',
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  moderated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  moderation_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_unique_order
  ON public.reviews(order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reviews_restaurant_created
  ON public.reviews(restaurant_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 12. subscriptions (NO automatic 30-day free trial; Super Admin controlled)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL UNIQUE REFERENCES public.restaurants(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  plan_name TEXT NOT NULL DEFAULT 'Intrahelp Restaurant Plan (₹5,000/month)',
  monthly_amount NUMERIC(10, 2) NOT NULL DEFAULT 5000.00 CHECK (monthly_amount >= 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'expired', 'suspended')),
  start_date TIMESTAMPTZ,
  expiry_date TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.subscriptions ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON public.subscriptions(status);

-- ----------------------------------------------------------------------------
-- 13. subscription_history
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES public.subscriptions(id) ON DELETE CASCADE,
  restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL
    CHECK (action IN ('created', 'activated', 'extended', 'expired', 'suspended', 'trial_started')),
  amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (amount >= 0),
  duration_days INTEGER NOT NULL DEFAULT 0 CHECK (duration_days >= 0),
  previous_expiry_date TIMESTAMPTZ,
  new_expiry_date TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT '',
  performed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.subscription_history ALTER COLUMN owner_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS idx_subscription_history_sub
  ON public.subscription_history(subscription_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 14. admin_audit_logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_table TEXT NOT NULL DEFAULT '',
  target_id UUID,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created
  ON public.admin_audit_logs(created_at DESC);

-- ============================================================================
-- Triggers & Integrity Guards
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'profiles',
    'restaurants',
    'restaurant_members',
    'restaurant_settings',
    'menu_categories',
    'menu_items',
    'restaurant_tables',
    'orders',
    'reviews',
    'subscriptions'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END;
$$;

-- New Auth users receive least-privilege 'manager' unless explicitly promoted by DBA/Super Admin
-- (or 'owner' only when assigned via Super Admin / DBA SQL). Never self-assign 'super_admin'.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, phone, role, account_status)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), split_part(COALESCE(NEW.email, ''), '@', 1)),
    lower(NEW.email),
    COALESCE(trim(NEW.raw_user_meta_data ->> 'phone'), ''),
    'manager',
    'active'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Block non-super-admins from changing role, account_status, id, or email on profiles
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_super_admin BOOLEAN := FALSE;
BEGIN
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

DROP TRIGGER IF EXISTS trg_profiles_prevent_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_prevent_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_role_escalation();

-- Protect immutable financial & identity columns on orders (only status & internal_notes may change)
CREATE OR REPLACE FUNCTION public.protect_order_immutable_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_super_admin BOOLEAN := FALSE;
BEGIN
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
    IF NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id
      OR NEW.table_id IS DISTINCT FROM OLD.table_id
      OR NEW.table_number_snapshot IS DISTINCT FROM OLD.table_number_snapshot
      OR NEW.table_name_snapshot IS DISTINCT FROM OLD.table_name_snapshot
      OR NEW.order_code IS DISTINCT FROM OLD.order_code
      OR NEW.tracking_token IS DISTINCT FROM OLD.tracking_token
      OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
      OR NEW.customer_name IS DISTINCT FROM OLD.customer_name
      OR NEW.customer_phone IS DISTINCT FROM OLD.customer_phone
      OR NEW.special_instructions IS DISTINCT FROM OLD.special_instructions
      OR NEW.subtotal_amount IS DISTINCT FROM OLD.subtotal_amount
      OR NEW.extras_amount IS DISTINCT FROM OLD.extras_amount
      OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Forbidden: only order status and internal notes may be updated';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_protect_immutable ON public.orders;
CREATE TRIGGER trg_orders_protect_immutable
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_order_immutable_fields();

-- Enforce that menu_items.category_id belongs to the exact same restaurant_id
CREATE OR REPLACE FUNCTION public.enforce_menu_item_category_tenant()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.menu_categories mc
    WHERE mc.id = NEW.category_id
      AND mc.restaurant_id = NEW.restaurant_id
  ) THEN
    RAISE EXCEPTION 'Invalid category_id: category does not belong to this restaurant';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_menu_items_category_tenant ON public.menu_items;
CREATE TRIGGER trg_menu_items_category_tenant
  BEFORE INSERT OR UPDATE ON public.menu_items
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_menu_item_category_tenant();

-- Prevent managers with can_manage_managers from editing their own row or escalating permissions/roles
CREATE OR REPLACE FUNCTION public.protect_restaurant_member_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin BOOLEAN := FALSE;
  v_is_owner BOOLEAN := FALSE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'super_admin'
      AND account_status = 'active'
  ) INTO v_is_admin;

  IF v_is_admin THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.restaurants r
    JOIN public.profiles p ON p.id = r.owner_id
    WHERE r.id = NEW.restaurant_id
      AND r.owner_id = auth.uid()
      AND p.account_status = 'active'
  ) INTO v_is_owner;

  IF v_is_owner THEN
    IF NEW.member_role = 'owner' AND NEW.user_id <> auth.uid() THEN
      RAISE EXCEPTION 'Forbidden: only Super Admin can assign restaurant ownership';
    END IF;
    RETURN NEW;
  END IF;

  -- Caller is a delegated manager (not owner/admin)
  IF NEW.user_id = auth.uid() THEN
    RAISE EXCEPTION 'Forbidden: managers cannot modify their own membership or permissions';
  END IF;

  IF NEW.member_role <> 'manager' THEN
    RAISE EXCEPTION 'Forbidden: managers cannot assign owner role';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.permissions IS DISTINCT FROM OLD.permissions THEN
    RAISE EXCEPTION 'Forbidden: only the restaurant owner can modify manager permissions';
  END IF;

  IF TG_OP = 'INSERT' AND (
    COALESCE((NEW.permissions ->> 'can_edit_prices')::BOOLEAN, FALSE)
    OR COALESCE((NEW.permissions ->> 'can_edit_items')::BOOLEAN, FALSE)
    OR COALESCE((NEW.permissions ->> 'can_complete_orders')::BOOLEAN, FALSE)
    OR COALESCE((NEW.permissions ->> 'can_view_analytics')::BOOLEAN, FALSE)
    OR COALESCE((NEW.permissions ->> 'can_manage_managers')::BOOLEAN, FALSE)
  ) THEN
    RAISE EXCEPTION 'Forbidden: only the restaurant owner can grant elevated manager permissions';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_restaurant_members_protect_escalation ON public.restaurant_members;
CREATE TRIGGER trg_restaurant_members_protect_escalation
  BEFORE INSERT OR UPDATE ON public.restaurant_members
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_restaurant_member_escalation();

-- Auto-create default settings, owner membership, and PENDING subscription (NO free trial, NO auto-activation)
CREATE OR REPLACE FUNCTION public.handle_new_restaurant()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub_id UUID;
BEGIN
  IF NEW.owner_id IS NOT NULL THEN
    INSERT INTO public.restaurant_members (
      restaurant_id, user_id, member_role, is_active, permissions
    )
    VALUES (
      NEW.id,
      NEW.owner_id,
      'owner',
      TRUE,
      '{"can_edit_prices": true, "can_edit_items": true, "can_complete_orders": true, "can_view_analytics": true, "can_manage_managers": true}'::jsonb
    )
    ON CONFLICT (restaurant_id, user_id) DO NOTHING;
  END IF;

  INSERT INTO public.restaurant_settings (restaurant_id)
  VALUES (NEW.id)
  ON CONFLICT (restaurant_id) DO NOTHING;

  -- Subscriptions start PENDING until manually activated by Super Admin (no free trial)
  INSERT INTO public.subscriptions (
    restaurant_id,
    owner_id,
    plan_name,
    monthly_amount,
    status,
    start_date,
    expiry_date,
    notes
  )
  VALUES (
    NEW.id,
    NEW.owner_id,
    'Intrahelp Restaurant Plan (₹5,000/month)',
    5000.00,
    'pending',
    NULL,
    NULL,
    'Awaiting manual Super Admin activation (no automatic trial or online billing)'
  )
  ON CONFLICT (restaurant_id) DO NOTHING
  RETURNING id INTO v_sub_id;

  IF v_sub_id IS NOT NULL THEN
    INSERT INTO public.subscription_history (
      subscription_id, restaurant_id, owner_id, action, amount, duration_days, notes, performed_by
    )
    VALUES (
      v_sub_id,
      NEW.id,
      NEW.owner_id,
      'created',
      0.00,
      0,
      'Subscription record created in pending state — Super Admin manual activation required',
      NEW.owner_id
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_restaurants_after_insert ON public.restaurants;
CREATE TRIGGER trg_restaurants_after_insert
  AFTER INSERT ON public.restaurants
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_restaurant();

-- Revoke default PUBLIC execute permissions on trigger & parser functions
REVOKE ALL ON FUNCTION public.try_parse_uuid(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.try_parse_positive_int(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.try_parse_uuid(TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_profile_role_escalation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_order_immutable_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_menu_item_category_tenant() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_restaurant_member_escalation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_restaurant() FROM PUBLIC, anon, authenticated;

-- Enable Supabase Realtime on orders, order_items, order_status_history, subscriptions
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.orders; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.order_items; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.order_status_history; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.subscriptions; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END;
$$;

-- Safe backfill for any existing auth.users without a profile row
INSERT INTO public.profiles (id, full_name, email, phone, role, account_status)
SELECT
  u.id,
  COALESCE(NULLIF(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(COALESCE(u.email, ''), '@', 1)),
  lower(u.email),
  COALESCE(trim(u.raw_user_meta_data ->> 'phone'), ''),
  'manager',
  'active'
FROM auth.users u
WHERE u.email IS NOT NULL
ON CONFLICT (id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
