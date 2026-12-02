-- ============================================================================
-- Café Durga (Intrahelp Platform) — Storage Buckets & Tenant-Scoped Policies
-- Migration: 003_cafe_durga_storage.sql
-- Execution Order: 3 of 4 (Run AFTER 001 & 002)
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('restaurant-logos', 'restaurant-logos', TRUE, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('restaurant-covers', 'restaurant-covers', TRUE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('menu-items', 'menu-items', TRUE, 3145728, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "cafe_durga_storage_public_read" ON storage.objects;
CREATE POLICY "cafe_durga_storage_public_read"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id IN ('restaurant-logos', 'restaurant-covers', 'menu-items'));

DROP POLICY IF EXISTS "cafe_durga_storage_owner_insert" ON storage.objects;
CREATE POLICY "cafe_durga_storage_owner_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id IN ('restaurant-logos', 'restaurant-covers', 'menu-items')
    AND name !~ '\.\.'
    AND array_length(storage.foldername(name), 1) = 1
    AND (
      public.is_restaurant_owner(public.try_parse_uuid((storage.foldername(name))[1]))
      OR public.is_super_admin()
    )
  );

DROP POLICY IF EXISTS "cafe_durga_storage_owner_update" ON storage.objects;
CREATE POLICY "cafe_durga_storage_owner_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id IN ('restaurant-logos', 'restaurant-covers', 'menu-items')
    AND name !~ '\.\.'
    AND array_length(storage.foldername(name), 1) = 1
    AND (
      public.is_restaurant_owner(public.try_parse_uuid((storage.foldername(name))[1]))
      OR public.is_super_admin()
    )
  )
  WITH CHECK (
    bucket_id IN ('restaurant-logos', 'restaurant-covers', 'menu-items')
    AND name !~ '\.\.'
    AND array_length(storage.foldername(name), 1) = 1
    AND (
      public.is_restaurant_owner(public.try_parse_uuid((storage.foldername(name))[1]))
      OR public.is_super_admin()
    )
  );

DROP POLICY IF EXISTS "cafe_durga_storage_owner_delete" ON storage.objects;
CREATE POLICY "cafe_durga_storage_owner_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id IN ('restaurant-logos', 'restaurant-covers', 'menu-items')
    AND name !~ '\.\.'
    AND array_length(storage.foldername(name), 1) = 1
    AND (
      public.is_restaurant_owner(public.try_parse_uuid((storage.foldername(name))[1]))
      OR public.is_super_admin()
    )
  );

NOTIFY pgrst, 'reload schema';
