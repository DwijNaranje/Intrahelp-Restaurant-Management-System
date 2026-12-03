-- ============================================================================
-- Café Durga: Owner + Manager access for tables/QR codes and reviews
-- Migration 010 - run after migrations 001 through 009
--
-- Owners and active assigned Managers can manage Café Durga tables.
-- Both roles can read reviews; only the assigned Owner can moderate them.
-- Anonymous/public access is not granted by these policies.
-- ============================================================================

-- Tables & QR codes: full CRUD for the assigned active Owner and Managers.
DROP POLICY IF EXISTS "restaurant_tables_staff_access" ON public.restaurant_tables;
CREATE POLICY "restaurant_tables_staff_access"
  ON public.restaurant_tables
  FOR ALL
  TO authenticated
  USING (public.cafe_durga_staff_menu_access(restaurant_id))
  WITH CHECK (public.cafe_durga_staff_menu_access(restaurant_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.restaurant_tables TO authenticated;

-- Reviews: both Owner and active assigned Managers can view all reviews
-- (including pending reviews) in the Café Durga dashboard.
DROP POLICY IF EXISTS "reviews_staff_read_access" ON public.reviews;
CREATE POLICY "reviews_staff_read_access"
  ON public.reviews
  FOR SELECT
  TO authenticated
  USING (public.cafe_durga_staff_menu_access(restaurant_id));

-- Review moderation remains an Owner-only action.
DROP POLICY IF EXISTS "reviews_owner_moderation_access" ON public.reviews;
CREATE POLICY "reviews_owner_moderation_access"
  ON public.reviews
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.restaurants r
      JOIN public.profiles p
        ON p.id = auth.uid()
       AND p.role = 'owner'
       AND p.account_status = 'active'
      WHERE r.id = reviews.restaurant_id
        AND r.slug = 'cafe-durga'
        AND r.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.restaurants r
      JOIN public.profiles p
        ON p.id = auth.uid()
       AND p.role = 'owner'
       AND p.account_status = 'active'
      WHERE r.id = reviews.restaurant_id
        AND r.slug = 'cafe-durga'
        AND r.owner_id = auth.uid()
    )
  );

GRANT SELECT, UPDATE ON public.reviews TO authenticated;

NOTIFY pgrst, 'reload schema';
