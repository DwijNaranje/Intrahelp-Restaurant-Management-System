-- ============================================================================
-- Café Durga: settings access, manager order authority and payment tracking
-- Migration 013 - run after migrations 001 through 012
-- ============================================================================

-- Owner and active assigned Manager can read restaurant settings.
-- Only the Owner can update restaurant settings.
DROP POLICY IF EXISTS "restaurant_settings_staff_read_access" ON public.restaurant_settings;
CREATE POLICY "restaurant_settings_staff_read_access"
  ON public.restaurant_settings FOR SELECT TO authenticated
  USING (public.cafe_durga_staff_menu_access(restaurant_id));

DROP POLICY IF EXISTS "restaurant_settings_owner_write_access" ON public.restaurant_settings;
CREATE POLICY "restaurant_settings_owner_write_access"
  ON public.restaurant_settings FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.restaurants r
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE r.id = restaurant_settings.restaurant_id
        AND r.slug = 'cafe-durga'
        AND r.owner_id = auth.uid()
        AND p.role = 'owner'
        AND p.account_status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.restaurants r
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE r.id = restaurant_settings.restaurant_id
        AND r.slug = 'cafe-durga'
        AND r.owner_id = auth.uid()
        AND p.role = 'owner'
        AND p.account_status = 'active'
    )
  );

GRANT SELECT, UPDATE ON public.restaurant_settings TO authenticated;

-- Separate payment tracking. Existing orders default to Pending.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'pending';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.orders'::regclass
      AND conname = 'orders_payment_status_check'
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_payment_status_check
      CHECK (payment_status IN ('pending', 'paid'));
  END IF;
END;
$$;

-- Update order workflow: only assigned active Managers may change order status.
-- Owner can still save internal notes but cannot change live order status.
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
  v_profile public.profiles%ROWTYPE;
  v_actor_name TEXT;
  v_previous_status TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND restaurant_id IN (SELECT id FROM public.restaurants WHERE slug = 'cafe-durga')
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for Café Durga.';
  END IF;

  IF NOT public.cafe_durga_staff_menu_access(v_order.restaurant_id) THEN
    RAISE EXCEPTION 'Forbidden: active Café Durga Owner or assigned Manager access is required.';
  END IF;

  IF p_new_status IS NOT NULL THEN
    SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
    IF v_profile.role <> 'manager' THEN
      RAISE EXCEPTION 'Only the assigned Manager can change order status.';
    END IF;
    IF p_new_status NOT IN ('pending', 'accepted', 'rejected', 'preparing', 'ready', 'completed', 'cancelled') THEN
      RAISE EXCEPTION 'Invalid order status.';
    END IF;
  ELSE
    SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  END IF;

  v_previous_status := v_order.status;
  v_actor_name := COALESCE(NULLIF(trim(v_profile.full_name), ''), NULLIF(trim(v_profile.email), ''), 'Staff');

  UPDATE public.orders
  SET status = COALESCE(p_new_status, status),
      internal_notes = COALESCE(p_internal_notes, internal_notes)
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  IF p_new_status IS NOT NULL AND p_new_status IS DISTINCT FROM v_previous_status THEN
    INSERT INTO public.order_status_history (
      order_id, restaurant_id, previous_status, new_status, changed_by, changed_by_name, note
    ) VALUES (
      v_order.id, v_order.restaurant_id, v_previous_status, p_new_status, auth.uid(), v_actor_name, COALESCE(p_history_note, '')
    );
  END IF;

  RETURN to_jsonb(v_order);
END;
$$;

REVOKE ALL ON FUNCTION public.update_order_workflow(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_order_workflow(UUID, TEXT, TEXT, TEXT) TO authenticated;

-- Payment can be marked Paid only by an assigned active Manager and only after
-- the kitchen order reaches Completed. Payment cannot be reverted accidentally.
CREATE OR REPLACE FUNCTION public.manager_mark_order_paid(p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND restaurant_id IN (SELECT id FROM public.restaurants WHERE slug = 'cafe-durga')
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for Café Durga.';
  END IF;

  IF NOT public.cafe_durga_staff_menu_access(v_order.restaurant_id)
     OR NOT EXISTS (
       SELECT 1 FROM public.profiles p
       WHERE p.id = auth.uid() AND p.role = 'manager' AND p.account_status = 'active'
     ) THEN
    RAISE EXCEPTION 'Only the assigned active Manager can update payment status.';
  END IF;

  IF v_order.status <> 'completed' THEN
    RAISE EXCEPTION 'Payment can be marked Paid only after the order is Completed.';
  END IF;

  UPDATE public.orders SET payment_status = 'paid'
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN to_jsonb(v_order);
END;
$$;

REVOKE ALL ON FUNCTION public.manager_mark_order_paid(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manager_mark_order_paid(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
