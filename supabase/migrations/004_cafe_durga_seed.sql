-- ============================================================================
-- Café Durga — Hinjawadi Branch Complete Authoritative Menu, Categories & Tables
-- Migration: 004_cafe_durga_seed.sql
-- Execution Order: 4 of 4 (Run AFTER 001, 002, and 003)
--
-- SOURCE OF TRUTH:
--   Extracted directly from the original Café Durga Hinjawadi Branch printed
--   menu card (18 categories, 162 items: 156 regular dishes + 6 extra charges).
--
-- DATA SAFETY & IDEMPOTENCY:
--   - Never drops tables, truncates data, or deletes orders/order history.
--   - Uses ON CONFLICT DO NOTHING for restaurant, categories, tables, and
--     owner-edited menu items so subsequent re-runs never overwrite edits.
--   - Only updates pre-existing unverified starter placeholders
--     (needs_owner_verification = TRUE AND verification_note LIKE '%Verify exact printed menu price%').
--   - Subscription stays in 'pending' status (₹5,000/month plan; NO free trial,
--     NO automatic activation — Super Admin activates manually in /admin).
-- ============================================================================

DO $$
DECLARE
  v_rest_id UUID;
  v_cat_id UUID;
  v_table_num INTEGER;
BEGIN
  -- 1. Create Café Durga – Hinjawadi Branch if not already present
  INSERT INTO public.restaurants (
    name,
    slug,
    branch_name,
    description,
    address,
    city,
    state,
    contact_number,
    secondary_contact_number,
    whatsapp_number,
    whatsapp_verified,
    opening_hours,
    hero_heading,
    hero_subtext,
    about_story,
    is_active
  )
  VALUES (
    'Café Durga',
    'cafe-durga',
    'Hinjawadi Branch',
    'Café Durga – Hinjawadi Branch, Pune. Brand owned by Kapil Anil Kulkarni. Serving Cold Coffee, Snacks, South Indian, Pav Bhaji, Sandwiches, Thalis, Parathas, Pizza & Burger, and Chinese.',
    'Hinjawadi, Pune, Maharashtra (Update exact street address in Owner Dashboard)',
    'Pune',
    'Maharashtra',
    '9090149595',
    '7770013030',
    '919090149595',
    FALSE,
    'Update opening hours in Owner Dashboard',
    'Good Food. Great Moments.',
    'Welcome to Café Durga, Hinjawadi Branch. Scan your table QR code, browse our complete menu with transparent prices, and send your order directly on WhatsApp.',
    'Café Durga brings Pune''s favourite all-day café culture to Hinjawadi—serving signature cold coffee, hot beverages, snacks, South Indian classics, Pav Bhaji, sandwiches, thalis, parathas, and Chinese favourites. Please allow 15 minutes for fresh preparation.',
    TRUE
  )
  ON CONFLICT (slug) DO NOTHING;

  SELECT id INTO v_rest_id FROM public.restaurants WHERE slug = 'cafe-durga' LIMIT 1;

  -- Safely fix transposed initial phone number only if still holding the old unverified placeholder
  UPDATE public.restaurants
  SET
    contact_number = '9090149595',
    whatsapp_number = CASE WHEN whatsapp_number = '919090145955' THEN '919090149595' ELSE whatsapp_number END
  WHERE id = v_rest_id
    AND contact_number = '9090145955'
    AND whatsapp_verified = FALSE;

  -- Ensure subscription uses ₹5,000/month reference tariff (DO NOT auto-activate; Super Admin controls status)
  UPDATE public.subscriptions
  SET
    plan_name = 'Intrahelp Restaurant Plan (₹5,000/month)',
    monthly_amount = 5000.00
  WHERE restaurant_id = v_rest_id
    AND monthly_amount = 0.00;

  -- Ensure restaurant_settings reflects Café Durga defaults without overwriting custom owner edits
  UPDATE public.restaurant_settings
  SET
    whatsapp_order_prefix = COALESCE(NULLIF(trim(whatsapp_order_prefix), ''), 'NEW ORDER - CAFE DURGA'),
    tax_note = CASE
      WHEN trim(COALESCE(tax_note, '')) = '' THEN 'Note: Please give us 15 mins to serve you.'
      ELSE tax_note
    END
  WHERE restaurant_id = v_rest_id;

  -- 2. Seed all 18 Café Durga printed menu categories (exact menu order)
  INSERT INTO public.menu_categories (restaurant_id, name, description, display_order, is_active, is_extras_category)
  VALUES
    (v_rest_id, 'Beverages', '', 1, TRUE, FALSE),
    (v_rest_id, 'Pasta & Fries', '', 2, TRUE, FALSE),
    (v_rest_id, 'Pav Bhaji', '', 3, TRUE, FALSE),
    (v_rest_id, 'Café Durga Special', '', 4, TRUE, FALSE),
    (v_rest_id, 'Snacks', '', 5, TRUE, FALSE),
    (v_rest_id, 'Main Course', '', 6, TRUE, FALSE),
    (v_rest_id, 'Rice', '', 7, TRUE, FALSE),
    (v_rest_id, 'Sandwiches', '', 8, TRUE, FALSE),
    (v_rest_id, 'Grilled Sandwiches', '', 9, TRUE, FALSE),
    (v_rest_id, 'Veg Thali', '', 10, TRUE, FALSE),
    (v_rest_id, 'Egg Thali', '', 11, TRUE, FALSE),
    (v_rest_id, 'Thali', '', 12, TRUE, FALSE),
    (v_rest_id, 'South Indian', '', 13, TRUE, FALSE),
    (v_rest_id, 'Pizza & Burger', '', 14, TRUE, FALSE),
    (v_rest_id, 'Paratha', '', 15, TRUE, FALSE),
    (v_rest_id, 'Chinese', '', 16, TRUE, FALSE),
    (v_rest_id, 'Chinese Non-Veg', '', 17, TRUE, FALSE),
    (v_rest_id, 'Extra', 'Extra add-ons and additional charges', 18, TRUE, TRUE)
  ON CONFLICT (restaurant_id, lower(trim(name))) DO NOTHING;

  -- 3. Seed complete authoritative printed menu (162 items across 18 categories)
  -- Only unverified starter placeholders are updated in-place; owner-edited or verified items are NEVER overwritten.

  -- [1/18] Beverages (22 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Beverages';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Cold Coffee', '', 50.00, 'veg', TRUE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Strong Cold Coffee', '', 60.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Cold Coffee With Crush', '', 70.00, 'veg', TRUE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Cold Coffee with Ice Cream', '', 85.00, 'veg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Cold Chocolate', '', 60.00, 'veg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Cold Milk', '', 40.00, 'veg', FALSE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Cold Bournvita', '', 55.00, 'veg', FALSE, FALSE, FALSE, '', 7),
    (v_rest_id, v_cat_id, 'Thick Cold Coffee', '', 70.00, 'veg', FALSE, FALSE, FALSE, '', 8),
    (v_rest_id, v_cat_id, 'Thick Cold Coffee With Crush', '', 80.00, 'veg', FALSE, FALSE, FALSE, '', 9),
    (v_rest_id, v_cat_id, 'Thick Chocolate', '', 70.00, 'veg', FALSE, FALSE, FALSE, '', 10),
    (v_rest_id, v_cat_id, 'Thick Chocolate with Crush', '', 80.00, 'veg', FALSE, FALSE, FALSE, '', 11),
    (v_rest_id, v_cat_id, 'Black Coffee', '', 50.00, 'veg', FALSE, FALSE, FALSE, '', 12),
    (v_rest_id, v_cat_id, 'Hot Bournvita', '', 50.00, 'veg', FALSE, FALSE, FALSE, '', 13),
    (v_rest_id, v_cat_id, 'Hot Coffee', '', 50.00, 'veg', FALSE, FALSE, FALSE, '', 14),
    (v_rest_id, v_cat_id, 'Strong Hot Coffee', '', 60.00, 'veg', FALSE, FALSE, FALSE, '', 15),
    (v_rest_id, v_cat_id, 'Hot Chocolate', '', 60.00, 'veg', FALSE, FALSE, FALSE, '', 16),
    (v_rest_id, v_cat_id, 'Hot Milk', '', 30.00, 'veg', FALSE, FALSE, FALSE, '', 17),
    (v_rest_id, v_cat_id, 'Tea', '', 20.00, 'veg', FALSE, FALSE, FALSE, '', 18),
    (v_rest_id, v_cat_id, 'Masala Tea', '', 25.00, 'veg', FALSE, FALSE, FALSE, '', 19),
    (v_rest_id, v_cat_id, 'Tea with Bun Maska', '', 60.00, 'veg', FALSE, FALSE, FALSE, '', 20),
    (v_rest_id, v_cat_id, 'Kitkat Shake', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 21),
    (v_rest_id, v_cat_id, 'Oreo Shake', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 22)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [2/18] Pasta & Fries (9 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Pasta & Fries';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'French Fries', '', 80.00, 'veg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Masala Fries', '', 110.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Cheese Fries', '', 130.00, 'veg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Creamy Cheese Fries', '', 140.00, 'veg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Peri Peri Fries', '', 120.00, 'veg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Cheese Shots', '', 110.00, 'veg', FALSE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Desi Red Pasta', '', 160.00, 'veg', FALSE, FALSE, FALSE, '', 7),
    (v_rest_id, v_cat_id, 'Creamy White Pasta', '', 160.00, 'veg', FALSE, FALSE, FALSE, '', 8),
    (v_rest_id, v_cat_id, 'Chicken Nuggets', '', 140.00, 'non_veg', FALSE, FALSE, FALSE, '', 9)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [3/18] Pav Bhaji (7 items: 5 dishes + 2 Extra Pav items marked as extra charges)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Pav Bhaji';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Pav Bhaji', '', 110.00, 'veg', TRUE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Amul Cheese Pav Bhaji', '', 130.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Paneer Pav Bhaji', '', 140.00, 'veg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Masala Pav (single)', '', 50.00, 'veg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Masala Pav (double)', '', 80.00, 'veg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Extra Pav (Pav Bhaji 1 Jodi)', '', 20.00, 'veg', FALSE, TRUE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Extra Pav (Misal / Bhurji 1 Jodi)', '', 15.00, 'veg', FALSE, TRUE, FALSE, '', 7)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, is_extra_charge = EXCLUDED.is_extra_charge, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [4/18] Café Durga Special (10 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Café Durga Special';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Egg Bhurji (Single)', '', 80.00, 'egg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Egg Bhurji (Double)', '', 90.00, 'egg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Egg Omelette (Single)', '', 50.00, 'egg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Egg Omelette (Double)', '', 70.00, 'egg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Egg Half Fry (Single)', '', 50.00, 'egg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Egg Half Fry (Double)', '', 70.00, 'egg', FALSE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Omelette Sandwich', '', 70.00, 'egg', FALSE, FALSE, FALSE, '', 7),
    (v_rest_id, v_cat_id, 'Bun Omelette', '', 70.00, 'egg', FALSE, FALSE, FALSE, '', 8),
    (v_rest_id, v_cat_id, 'Paneer Bhurji', '', 90.00, 'veg', TRUE, FALSE, FALSE, '', 9),
    (v_rest_id, v_cat_id, 'Chicken Kheema Pav', '', 130.00, 'non_veg', FALSE, FALSE, FALSE, '', 10)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [5/18] Snacks (12 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Snacks';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Wada Pav', '', 20.00, 'veg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Pohe', '', 30.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Upma', '', 30.00, 'veg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Sabudana Khichadi (Mon. & Thu.)', '', 50.00, 'veg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Sabudana Vada (Mon. & Thu.)', '', 50.00, 'veg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Misal Pav', '', 80.00, 'veg', TRUE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Maggie', '', 50.00, 'veg', FALSE, FALSE, FALSE, '', 7),
    (v_rest_id, v_cat_id, 'Masala Maggie', '', 60.00, 'veg', FALSE, FALSE, FALSE, '', 8),
    (v_rest_id, v_cat_id, 'Cheese Masala Maggie', '', 70.00, 'veg', FALSE, FALSE, FALSE, '', 9),
    (v_rest_id, v_cat_id, 'Egg Maggie', '', 80.00, 'egg', FALSE, FALSE, FALSE, '', 10),
    (v_rest_id, v_cat_id, 'Masala Egg Maggie', '', 90.00, 'egg', FALSE, FALSE, FALSE, '', 11),
    (v_rest_id, v_cat_id, 'Cheese Egg Maggie', '', 110.00, 'egg', FALSE, FALSE, FALSE, '', 12)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [6/18] Main Course (7 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Main Course';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Mutter Paneer', '', 140.00, 'veg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Paneer Masala', '', 160.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Dal Fry', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Dal Tadka', '', 110.00, 'veg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Anda Curry', '', 140.00, 'egg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Chicken Masala', '', 190.00, 'non_veg', FALSE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Chicken Butter Masala', '', 220.00, 'non_veg', FALSE, FALSE, FALSE, '', 7)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [7/18] Rice (10 items — Jeera Rice printed as "50 / 80" split into Half & Full and flagged for owner label confirmation)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Rice';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Plain Rice', '', 70.00, 'veg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Dal Khichadi', '', 110.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Jeera Rice (Half)', '', 50.00, 'veg', FALSE, FALSE, TRUE, 'Printed menu lists "Jeera Rice 50 / 80" — confirm Half/Full portion labels', 3),
    (v_rest_id, v_cat_id, 'Jeera Rice (Full)', '', 80.00, 'veg', FALSE, FALSE, TRUE, 'Printed menu lists "Jeera Rice 50 / 80" — confirm Half/Full portion labels', 4),
    (v_rest_id, v_cat_id, 'Fried Rice', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Veg Pulav', '', 120.00, 'veg', FALSE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Tawa Pulav', '', 140.00, 'veg', FALSE, FALSE, FALSE, '', 7),
    (v_rest_id, v_cat_id, 'Paneer Pulav', '', 160.00, 'veg', FALSE, FALSE, FALSE, '', 8),
    (v_rest_id, v_cat_id, 'Egg Pulav', '', 140.00, 'egg', FALSE, FALSE, FALSE, '', 9),
    (v_rest_id, v_cat_id, 'Chesse Tawa Pulav', '', 160.00, 'veg', FALSE, FALSE, FALSE, '', 10)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = EXCLUDED.needs_owner_verification, verification_note = EXCLUDED.verification_note, display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [8/18] Sandwiches (9 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Sandwiches';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Veg Sandwich', '', 70.00, 'veg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Veg Cheese Sandwich', '', 90.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Club Sandwich', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Club Cheese Sandwich', '', 110.00, 'veg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Cheese Jam Bread', '', 60.00, 'veg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Bun Maska', '', 40.00, 'veg', FALSE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Bun Jam', '', 40.00, 'veg', FALSE, FALSE, FALSE, '', 7),
    (v_rest_id, v_cat_id, 'Bread Butter', '', 55.00, 'veg', FALSE, FALSE, FALSE, '', 8),
    (v_rest_id, v_cat_id, 'Bread Butter Jam', '', 70.00, 'veg', FALSE, FALSE, FALSE, '', 9)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [9/18] Grilled Sandwiches (10 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Grilled Sandwiches';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Veg Sandwich', '', 80.00, 'veg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Veg Cheese Sandwich', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Corn Sandwich', '', 90.00, 'veg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Corn Cheese Sandwich', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Club Sandwich', '', 110.00, 'veg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Club Cheese Sandwich', '', 120.00, 'veg', FALSE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Paneer Sandwich', '', 140.00, 'veg', FALSE, FALSE, FALSE, '', 7),
    (v_rest_id, v_cat_id, 'Paneer Cheese Sandwich', '', 160.00, 'veg', FALSE, FALSE, FALSE, '', 8),
    (v_rest_id, v_cat_id, 'Chocolate Sandwich', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 9),
    (v_rest_id, v_cat_id, 'Chicken Kheema Sandwich', '', 160.00, 'non_veg', FALSE, FALSE, FALSE, '', 10)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [10/18] Veg Thali (1 item — exact printed thali components)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Veg Thali';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Veg Thali', '3 Chapati, Rice, Dal, Veg Gravy, Dry Subji, Salad, Papad, Curd, Pickle', 120.00, 'veg', TRUE, FALSE, FALSE, '', 1)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [11/18] Egg Thali (1 item — exact printed thali components)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Egg Thali';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Egg Thali', 'Egg Curry/Masala Curry Unltd, 3 Chapati, Rice, Salad, Papad, Pickle', 140.00, 'egg', FALSE, FALSE, FALSE, '', 1)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [12/18] Thali (1 item — Chicken Thali with exact printed components)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Thali';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Chicken Thali', '3 Chapati, Rice, Chicken Gravy', 190.00, 'non_veg', FALSE, FALSE, FALSE, '', 1)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [13/18] South Indian (20 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'South Indian';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Wada Sambar', '', 50.00, 'veg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Idli Wada Sambar', '', 60.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Idli Sambar', '', 60.00, 'veg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Plain Dosa', '', 60.00, 'veg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Plain Cheese Dosa', '', 90.00, 'veg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Plain Butter Dosa', '', 70.00, 'veg', FALSE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Masala Butter Dosa', '', 80.00, 'veg', FALSE, FALSE, FALSE, '', 7),
    (v_rest_id, v_cat_id, 'Masala Dosa', '', 75.00, 'veg', TRUE, FALSE, FALSE, '', 8),
    (v_rest_id, v_cat_id, 'Masala Cheese Dosa', '', 95.00, 'veg', FALSE, FALSE, FALSE, '', 9),
    (v_rest_id, v_cat_id, 'Schezwan Masala Dosa', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 10),
    (v_rest_id, v_cat_id, 'Cut Dosa', '', 90.00, 'veg', FALSE, FALSE, FALSE, '', 11),
    (v_rest_id, v_cat_id, 'Cut Cheese Dosa', '', 90.00, 'veg', FALSE, FALSE, TRUE, 'Printed menu lists 90.00 (same as Cut Dosa) — confirm if 90.00 is intended', 12),
    (v_rest_id, v_cat_id, 'Loni Spanj Dosa', '', 70.00, 'veg', FALSE, FALSE, FALSE, '', 13),
    (v_rest_id, v_cat_id, 'Onion Uttappa', '', 80.00, 'veg', FALSE, FALSE, FALSE, '', 14),
    (v_rest_id, v_cat_id, 'Onion Cheese Uttappa', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 15),
    (v_rest_id, v_cat_id, 'Tomato Uttappa', '', 80.00, 'veg', FALSE, FALSE, FALSE, '', 16),
    (v_rest_id, v_cat_id, 'Tomato Cheese Uttappa', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 17),
    (v_rest_id, v_cat_id, 'Onion Tomato Uttappa', '', 90.00, 'veg', FALSE, FALSE, FALSE, '', 18),
    (v_rest_id, v_cat_id, 'Mysore Masala Dosa', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 19),
    (v_rest_id, v_cat_id, 'Mysore Masala Cheese Dosa', '', 120.00, 'veg', FALSE, FALSE, FALSE, '', 20)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = EXCLUDED.needs_owner_verification, verification_note = EXCLUDED.verification_note, display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [14/18] Pizza & Burger (10 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Pizza & Burger';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Crispy Veg Burger', '', 90.00, 'veg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Paneer Crispy Burger', '', 110.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Veggie Double patty', '', 140.00, 'veg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Aloo Tikki Burger', '', 80.00, 'veg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Chicken Burger', '', 150.00, 'non_veg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Cheese Corn Pizza', '', 140.00, 'veg', FALSE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Farmland Pizza', '', 150.00, 'veg', FALSE, FALSE, FALSE, '', 7),
    (v_rest_id, v_cat_id, 'Paneer Tandoori Pizza', '', 160.00, 'veg', FALSE, FALSE, FALSE, '', 8),
    (v_rest_id, v_cat_id, 'Margherrita Pizza', '', 130.00, 'veg', FALSE, FALSE, FALSE, '', 9),
    (v_rest_id, v_cat_id, 'Indo - Italian Pizza', '', 150.00, 'veg', FALSE, FALSE, FALSE, '', 10)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [15/18] Paratha (4 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Paratha';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Aloo Paratha', '', 100.00, 'veg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Gobi Paratha', '', 90.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Paneer Paratha', '', 120.00, 'veg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Paneer Chees Paratha', '', 130.00, 'veg', FALSE, FALSE, FALSE, '', 4)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [16/18] Chinese (17 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Chinese';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Paneer Chilly', '', 170.00, 'veg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Paneer 65', '', 170.00, 'veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Paneer Crispy', '', 160.00, 'veg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Veg Noodle Fried Rice', '', 130.00, 'veg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Veg Fried Rice', '', 120.00, 'veg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Mushroom Fried Rice', '', 140.00, 'veg', FALSE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Mushroom Noodle Fried Rice', '', 150.00, 'veg', FALSE, FALSE, FALSE, '', 7),
    (v_rest_id, v_cat_id, 'Veg Schezwan Fried Rice', '', 130.00, 'veg', FALSE, FALSE, FALSE, '', 8),
    (v_rest_id, v_cat_id, 'Veg Schezwan Noodle Rice', '', 150.00, 'veg', FALSE, FALSE, FALSE, '', 9),
    (v_rest_id, v_cat_id, 'Manchurian Fried Rice', '', 140.00, 'veg', FALSE, FALSE, FALSE, '', 10),
    (v_rest_id, v_cat_id, 'Egg Fried Rice', '', 140.00, 'egg', FALSE, FALSE, FALSE, '', 11),
    (v_rest_id, v_cat_id, 'Tripple Schezwan Fried Rice', '', 140.00, 'veg', FALSE, FALSE, FALSE, '', 12),
    (v_rest_id, v_cat_id, 'Veg Manchurian Noodles', '', 130.00, 'veg', FALSE, FALSE, FALSE, '', 13),
    (v_rest_id, v_cat_id, 'Veg Hakka Noodles', '', 110.00, 'veg', FALSE, FALSE, FALSE, '', 14),
    (v_rest_id, v_cat_id, 'Manchurian Schezwan Fried Rice', '', 140.00, 'veg', FALSE, FALSE, FALSE, '', 15),
    (v_rest_id, v_cat_id, 'Schezwan Noodles', '', 130.00, 'veg', FALSE, FALSE, FALSE, '', 16),
    (v_rest_id, v_cat_id, 'Veg Manchurian Schezwan Noodles', '', 150.00, 'veg', FALSE, FALSE, FALSE, '', 17)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [17/18] Chinese Non-Veg (8 items)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Chinese Non-Veg';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Chicken Chilly', '', 210.00, 'non_veg', FALSE, FALSE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Chicken 65', '', 210.00, 'non_veg', FALSE, FALSE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Chicken Fried Rice', '', 180.00, 'non_veg', FALSE, FALSE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Chicken Schezwan Fried Rice', '', 190.00, 'non_veg', FALSE, FALSE, FALSE, '', 4),
    (v_rest_id, v_cat_id, 'Chicken Tripple Fried Rice', '', 230.00, 'non_veg', FALSE, FALSE, FALSE, '', 5),
    (v_rest_id, v_cat_id, 'Chicken Hakka Noodles', '', 180.00, 'non_veg', FALSE, FALSE, FALSE, '', 6),
    (v_rest_id, v_cat_id, 'Chicken Schezwan Noodles', '', 180.00, 'non_veg', FALSE, FALSE, FALSE, '', 7),
    (v_rest_id, v_cat_id, 'Chicken Tripple Noodles', '', 180.00, 'non_veg', FALSE, FALSE, FALSE, '', 8)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- [18/18] Extra (4 items — separately identifiable extra charges)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Extra';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Cheese', '', 20.00, 'veg', FALSE, TRUE, FALSE, '', 1),
    (v_rest_id, v_cat_id, 'Chapati', '', 15.00, 'veg', FALSE, TRUE, FALSE, '', 2),
    (v_rest_id, v_cat_id, 'Parcel Charges', '', 10.00, 'veg', FALSE, TRUE, FALSE, '', 3),
    (v_rest_id, v_cat_id, 'Dahi Vati', '', 10.00, 'veg', FALSE, TRUE, FALSE, '', 4)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO UPDATE
  SET price = EXCLUDED.price, description = EXCLUDED.description, is_extra_charge = TRUE, needs_owner_verification = FALSE, verification_note = '', display_order = EXCLUDED.display_order
  WHERE public.menu_items.needs_owner_verification = TRUE
    AND public.menu_items.verification_note LIKE '%Verify exact printed menu price%';

  -- 4. Seed 10 dine-in tables with exact Café Durga QR links
  FOR v_table_num IN 1..10 LOOP
    INSERT INTO public.restaurant_tables (
      restaurant_id,
      table_number,
      table_name,
      qr_code_url,
      qr_version,
      is_active
    )
    VALUES (
      v_rest_id,
      v_table_num,
      'Table ' || lpad(v_table_num::TEXT, 2, '0'),
      '/menu?restaurant=cafe-durga&table=' || v_table_num::TEXT,
      1,
      TRUE
    )
    ON CONFLICT (restaurant_id, table_number) DO NOTHING;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
