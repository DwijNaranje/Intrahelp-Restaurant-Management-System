-- ============================================================================
-- Café Durga: fix manager order status workflow and history writes
-- Migration 012 - run after migrations 001 through 011
--
-- Managers assigned to Café Durga can process orders. Every status history
-- record is written with its required restaurant_id from the parent order.
-- ============================================================================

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

  SELECT *
    INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND restaurant_id IN (
      SELECT id FROM public.restaurants WHERE slug = 'cafe-durga'
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for Café Durga.';
  END IF;

  IF NOT public.cafe_durga_staff_menu_access(v_order.restaurant_id) THEN
    RAISE EXCEPTION 'Forbidden: active Café Durga Owner or assigned Manager access is required.';
  END IF;

  IF p_new_status IS NOT NULL
     AND p_new_status NOT IN ('pending', 'accepted', 'rejected', 'preparing', 'ready', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid order status.';
  END IF;

  v_previous_status := v_order.status;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = auth.uid();

  v_actor_name := COALESCE(
    NULLIF(trim(v_profile.full_name), ''),
    NULLIF(trim(v_profile.email), ''),
    'Staff'
  );

  UPDATE public.orders
  SET
    status = COALESCE(p_new_status, status),
    internal_notes = COALESCE(p_internal_notes, internal_notes)
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  IF p_new_status IS NOT NULL AND p_new_status IS DISTINCT FROM v_previous_status THEN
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
      v_previous_status,
      p_new_status,
      auth.uid(),
      v_actor_name,
      COALESCE(p_history_note, '')
    );
  END IF;

  RETURN to_jsonb(v_order);
END;
$$;

REVOKE ALL ON FUNCTION public.update_order_workflow(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_order_workflow(UUID, TEXT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
