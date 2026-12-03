-- ============================================================================
-- Cafe Durga: restore scoped Owner + Manager menu access
-- Migration 009 - run after migrations 001 through 008
--
-- Gives the assigned active Owner and active assigned Managers full CRUD
-- access to this restaurant's menu categories and menu items.
-- Does not grant access to other restaurants or public/anonymous users.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cafe_durga_staff_menu_access(p_restaurant_id UUID)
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
      JOIN public.profiles p
        ON p.id = auth.uid()
       AND p.account_status = 'active'
      WHERE r.id = p_restaurant_id
        AND r.slug = 'cafe-durga'
        AND (
          (p.role = 'owner' AND r.owner_id = auth.uid())
          OR
          (
            p.role = 'manager'
            AND EXISTS (
              SELECT 1
              FROM public.restaurant_members rm
              WHERE rm.restaurant_id = r.id
                AND rm.user_id = auth.uid()
                AND rm.member_role = 'manager'
                AND rm.is_active = TRUE
            )
          )
          OR p.role = 'super_admin'
        )
    );
$$;

REVOKE ALL ON FUNCTION public.cafe_durga_staff_menu_access(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cafe_durga_staff_menu_access(UUID) TO authenticated;

-- Restaurant discovery is required by both dashboards before loading menu data.
DROP POLICY IF EXISTS "restaurants_staff_menu_access" ON public.restaurants;
CREATE POLICY "restaurants_staff_menu_access"
  ON public.restaurants FOR SELECT
  TO authenticated
  USING (public.cafe_durga_staff_menu_access(id));

-- Menu categories: assigned Owner and Manager can view and manage all rows
-- belonging to Café Durga.
DROP POLICY IF EXISTS "menu_categories_staff_menu_access" ON public.menu_categories;
CREATE POLICY "menu_categories_staff_menu_access"
  ON public.menu_categories FOR ALL
  TO authenticated
  USING (public.cafe_durga_staff_menu_access(restaurant_id))
  WITH CHECK (public.cafe_durga_staff_menu_access(restaurant_id));

-- Menu items: assigned Owner and Manager can view and manage all rows
-- belonging to Café Durga. Category must belong to the same restaurant.
DROP POLICY IF EXISTS "menu_items_staff_menu_access" ON public.menu_items;
CREATE POLICY "menu_items_staff_menu_access"
  ON public.menu_items FOR ALL
  TO authenticated
  USING (public.cafe_durga_staff_menu_access(restaurant_id))
  WITH CHECK (
    public.cafe_durga_staff_menu_access(restaurant_id)
    AND EXISTS (
      SELECT 1
      FROM public.menu_categories mc
      WHERE mc.id = category_id
        AND mc.restaurant_id = menu_items.restaurant_id
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.menu_categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.menu_items TO authenticated;

-- Manager menu edits use this RPC rather than direct table updates.
-- Keep the restaurant boundary strict while removing stale granular menu
-- permission gates for assigned active Café Durga Managers.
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

  SELECT *
  INTO v_item
  FROM public.menu_items
  WHERE id = p_item_id
    AND restaurant_id IN (
      SELECT id FROM public.restaurants WHERE slug = 'cafe-durga'
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Café Durga menu item not found.';
  END IF;

  IF NOT public.cafe_durga_staff_menu_access(v_item.restaurant_id) THEN
    RAISE EXCEPTION 'Forbidden: active Café Durga Owner or Manager access is required.';
  END IF;

  IF p_price IS NOT NULL AND p_price < 0 THEN
    RAISE EXCEPTION 'Price must be zero or positive.';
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

REVOKE ALL ON FUNCTION public.manager_update_menu_item(UUID, BOOLEAN, TEXT, TEXT, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manager_update_menu_item(UUID, BOOLEAN, TEXT, TEXT, NUMERIC) TO authenticated;

NOTIFY pgrst, 'reload schema';
