-- ============================================================================
-- Café Durga: restore staff visibility of placed orders
-- Migration 011 - run after migrations 001 through 010
--
-- The dashboard queries orders with nested order_items and
-- order_status_history. Each table therefore needs its own SELECT policy.
-- This grants read access only to the active Café Durga Owner, assigned active
-- Managers, and Super Admin through the helper created in migration 009.
-- Order creation remains through the public place_public_order RPC.
-- Status changes remain through the trusted update_order_workflow RPC.
-- ============================================================================

-- Main order rows: staff can read all Café Durga orders.
DROP POLICY IF EXISTS "orders_staff_read_access" ON public.orders;
CREATE POLICY "orders_staff_read_access"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (public.cafe_durga_staff_menu_access(restaurant_id));

-- Nested order line items are selected by the dashboard together with orders.
DROP POLICY IF EXISTS "order_items_staff_read_access" ON public.order_items;
CREATE POLICY "order_items_staff_read_access"
  ON public.order_items
  FOR SELECT
  TO authenticated
  USING (public.cafe_durga_staff_menu_access(restaurant_id));

-- Nested order status timeline is also selected by the dashboard.
DROP POLICY IF EXISTS "order_status_history_staff_read_access" ON public.order_status_history;
CREATE POLICY "order_status_history_staff_read_access"
  ON public.order_status_history
  FOR SELECT
  TO authenticated
  USING (public.cafe_durga_staff_menu_access(restaurant_id));

GRANT SELECT ON public.orders TO authenticated;
GRANT SELECT ON public.order_items TO authenticated;
GRANT SELECT ON public.order_status_history TO authenticated;

-- Ensure the authenticated staff dashboard can receive order row changes
-- through Supabase Realtime where the project has the standard publication.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
