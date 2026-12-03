-- ============================================================================
-- Café Durga: enforce forward-only order status progression
-- Migration 014 - run after migration 013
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
  v_current_rank INTEGER;
  v_next_rank INTEGER;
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

  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();

  IF p_new_status IS NOT NULL THEN
    IF v_profile.role <> 'manager' OR v_profile.account_status <> 'active' THEN
      RAISE EXCEPTION 'Only the assigned active Manager can change order status.';
    END IF;

    IF p_new_status NOT IN ('pending', 'accepted', 'rejected', 'preparing', 'ready', 'completed', 'cancelled') THEN
      RAISE EXCEPTION 'Invalid order status.';
    END IF;

    IF p_new_status IS DISTINCT FROM v_order.status THEN
      -- The normal kitchen path is strictly forward-only:
      -- Pending -> Accepted -> Preparing -> Ready -> Completed.
      v_current_rank := CASE v_order.status
        WHEN 'pending' THEN 0
        WHEN 'accepted' THEN 1
        WHEN 'preparing' THEN 2
        WHEN 'ready' THEN 3
        WHEN 'completed' THEN 4
        ELSE -1
      END;
      v_next_rank := CASE p_new_status
        WHEN 'pending' THEN 0
        WHEN 'accepted' THEN 1
        WHEN 'preparing' THEN 2
        WHEN 'ready' THEN 3
        WHEN 'completed' THEN 4
        ELSE -1
      END;

      IF v_order.status IN ('completed', 'rejected', 'cancelled') THEN
        RAISE EXCEPTION 'This order is already in a final status and cannot be changed.';
      END IF;

      IF p_new_status IN ('rejected', 'cancelled') THEN
        -- Rejected/cancelled are terminal actions, never reversible.
        NULL;
      ELSIF v_next_rank <= v_current_rank THEN
        RAISE EXCEPTION 'Order status cannot move backwards. Current status: %, requested status: %.', v_order.status, p_new_status;
      ELSIF v_next_rank <> v_current_rank + 1 THEN
        RAISE EXCEPTION 'Order status must move one step at a time. Current status: %, requested status: %.', v_order.status, p_new_status;
      END IF;
    END IF;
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

NOTIFY pgrst, 'reload schema';
