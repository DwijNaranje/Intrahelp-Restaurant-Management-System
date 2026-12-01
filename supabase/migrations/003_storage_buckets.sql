-- ============================================================================
-- Intrahelp Restaurant Management System — Supabase Storage Buckets & Policies
-- Migration: 003_storage_buckets.sql
-- ============================================================================
-- Object path convention enforced by RLS:
--   <restaurant_id>/<timestamp>-<random>.<ext>
-- Owners/members can ONLY upload/update/delete inside folders belonging to
-- their own restaurants. Public customers can read food/logo/cover images.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.try_parse_uuid(p_text TEXT)
RETURNS UUID
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_text IS NULL OR p_text !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN NULL;
  END IF;
  RETURN p_text::UUID;
END;
$$;

-- Create required public buckets with strict MIME and file-size limits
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

-- Public read access for restaurant logos, cover banners, and menu item images
DROP POLICY IF EXISTS "intrahelp_storage_public_read" ON storage.objects;
CREATE POLICY "intrahelp_storage_public_read"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id IN ('restaurant-logos', 'restaurant-covers', 'menu-items'));

-- Authenticated tenant-scoped INSERT
DROP POLICY IF EXISTS "intrahelp_storage_owner_insert" ON storage.objects;
CREATE POLICY "intrahelp_storage_owner_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id IN ('restaurant-logos', 'restaurant-covers', 'menu-items')
    AND public.can_manage_restaurant(public.try_parse_uuid((storage.foldername(name))[1]))
  );

-- Authenticated tenant-scoped UPDATE
DROP POLICY IF EXISTS "intrahelp_storage_owner_update" ON storage.objects;
CREATE POLICY "intrahelp_storage_owner_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id IN ('restaurant-logos', 'restaurant-covers', 'menu-items')
    AND public.can_manage_restaurant(public.try_parse_uuid((storage.foldername(name))[1]))
  )
  WITH CHECK (
    bucket_id IN ('restaurant-logos', 'restaurant-covers', 'menu-items')
    AND public.can_manage_restaurant(public.try_parse_uuid((storage.foldername(name))[1]))
  );

-- Authenticated tenant-scoped DELETE
DROP POLICY IF EXISTS "intrahelp_storage_owner_delete" ON storage.objects;
CREATE POLICY "intrahelp_storage_owner_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id IN ('restaurant-logos', 'restaurant-covers', 'menu-items')
    AND public.can_manage_restaurant(public.try_parse_uuid((storage.foldername(name))[1]))
  );
