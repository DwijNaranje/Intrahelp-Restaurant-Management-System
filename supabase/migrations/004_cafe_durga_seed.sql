-- ============================================================================
-- Café Durga — Hinjawadi Branch Initial Restaurant, 18 Categories, Menu & Tables
-- Migration: 004_cafe_durga_seed.sql
-- Execution Order: 4 of 4 (Run AFTER 001, 002, and 003)
-- Non-destructive & idempotent: Uses ON CONFLICT DO NOTHING so existing edits
-- made by the owner are never overwritten.
--
-- IMPORTANT NOTE ON MENU PRICES:
-- Because the printed menu image attachment was not received in the workspace,
-- every seeded item is explicitly flagged with needs_owner_verification = TRUE
-- so the Owner can verify or update each dish name & rupee price directly in
-- the Owner Dashboard -> Menu Management tab.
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
    'Pune''s beloved neighborhood café serving signature cold coffee, hot snacks, South Indian classics, Pav Bhaji, Thalis, sandwiches, and Indo-Chinese favourites.',
    'Hinjawadi, Pune, Maharashtra (Update exact street address in Owner Dashboard)',
    'Pune',
    'Maharashtra',
    '9090145955',
    '7770013030',
    '919090145955',
    FALSE,
    'Update opening hours in Owner Dashboard',
    'Good Food. Great Moments.',
    'Welcome to Café Durga, Hinjawadi Branch. From our iconic chilled cold coffee to sizzling butter pav bhaji, crisp dosas, and hearty thalis—browse the live menu and order straight from your table.',
    'Café Durga brings Pune''s favourite all-day café culture to Hinjawadi—pairing freshly brewed beverages and quick snacks with comforting South Indian, North Indian, and Indo-Chinese meals in a warm, welcoming space for students, IT professionals, and families.',
    TRUE
  )
  ON CONFLICT (slug) DO NOTHING;

  SELECT id INTO v_rest_id FROM public.restaurants WHERE slug = 'cafe-durga' LIMIT 1;

  -- Activate internal development testing access for Café Durga (manual Super Admin testing state)
  UPDATE public.subscriptions
  SET
    status = 'active',
    plan_name = 'Intrahelp Internal Testing Access',
    start_date = COALESCE(start_date, NOW()),
    notes = 'Enabled for internal Café Durga development testing (no free trial / no online billing)'
  WHERE restaurant_id = v_rest_id
    AND status = 'pending';

  -- Ensure restaurant_settings reflects Café Durga defaults
  UPDATE public.restaurant_settings
  SET
    whatsapp_order_prefix = 'NEW ORDER - CAFE DURGA',
    require_customer_phone = TRUE,
    allow_walkin_orders = FALSE
  WHERE restaurant_id = v_rest_id;

  -- 2. Seed all 18 Café Durga menu categories (in menu order)
  INSERT INTO public.menu_categories (restaurant_id, name, description, display_order, is_active, is_extras_category)
  VALUES
    (v_rest_id, 'Beverages', 'Signature cold coffee, hot tea, shakes and refreshers', 1, TRUE, FALSE),
    (v_rest_id, 'Pasta & Fries', 'Creamy pastas and crisp golden fries', 2, TRUE, FALSE),
    (v_rest_id, 'Pav Bhaji', 'Mumbai-Pune style butter pav bhaji and pulao', 3, TRUE, FALSE),
    (v_rest_id, 'Café Durga Special', 'House signature combinations and customer favourites', 4, TRUE, FALSE),
    (v_rest_id, 'Snacks', 'Quick bites, Maggi, vada pav, misal and evening snacks', 5, TRUE, FALSE),
    (v_rest_id, 'Main Course', 'Rich Indian curries, paneer dishes and dals', 6, TRUE, FALSE),
    (v_rest_id, 'Rice', 'Steamed rice, jeera rice, dal khichdi and pulao', 7, TRUE, FALSE),
    (v_rest_id, 'Sandwiches', 'Freshly assembled classic café sandwiches', 8, TRUE, FALSE),
    (v_rest_id, 'Grilled Sandwiches', 'Crisp butter-grilled and cheese-loaded sandwiches', 9, TRUE, FALSE),
    (v_rest_id, 'Veg Thali', 'Wholesome vegetarian thali meals', 10, TRUE, FALSE),
    (v_rest_id, 'Egg Thali', 'Homestyle egg curry thali meals', 11, TRUE, FALSE),
    (v_rest_id, 'Thali', 'Special and deluxe branch thalis', 12, TRUE, FALSE),
    (v_rest_id, 'South Indian', 'Crispy dosas, uttapam, idli and vada with chutney & sambar', 13, TRUE, FALSE),
    (v_rest_id, 'Pizza & Burger', 'Freshly baked veg pizzas and café burgers', 14, TRUE, FALSE),
    (v_rest_id, 'Paratha', 'Stuffed tawa parathas served with curd and pickle', 15, TRUE, FALSE),
    (v_rest_id, 'Chinese', 'Wok-tossed vegetarian noodles, fried rice and Manchurian', 16, TRUE, FALSE),
    (v_rest_id, 'Chinese Non-Veg', 'Chicken noodles, chicken fried rice and spicy starters', 17, TRUE, FALSE),
    (v_rest_id, 'Extra', 'Separately identifiable add-ons and extra charges (cheese, chapati, parcel, dahi vati)', 18, TRUE, TRUE)
  ON CONFLICT (restaurant_id, lower(trim(name))) DO NOTHING;

  -- Helper block to insert flagged-for-verification starter dishes per category
  -- (Every item has needs_owner_verification = TRUE until verified against the printed menu card)

  -- 1. Beverages
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Beverages';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Cold Coffee', 'Café Durga signature chilled frothy cold coffee', 50, 'veg', TRUE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Cold Coffee with Crush', 'Thick cold coffee finished with rich chocolate crush', 65, 'veg', TRUE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2),
    (v_rest_id, v_cat_id, 'Hot Coffee', 'Freshly brewed frothy café coffee', 35, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 3),
    (v_rest_id, v_cat_id, 'Masala Tea', 'Brewed Indian chai infused with ginger and cardamom', 25, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 4)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 2. Pasta & Fries
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Pasta & Fries';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Salted French Fries', 'Crisp golden potato fries lightly tossed in salt', 80, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Peri Peri Fries', 'Crispy fries dusted with tangy peri-peri spice', 100, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2),
    (v_rest_id, v_cat_id, 'White Sauce Pasta', 'Penne pasta tossed in creamy cheesy white sauce and herbs', 150, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 3),
    (v_rest_id, v_cat_id, 'Red Sauce Pasta', 'Penne pasta cooked in spiced tomato basil sauce', 140, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 4)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 3. Pav Bhaji
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Pav Bhaji';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Butter Pav Bhaji', 'Spiced mashed vegetable bhaji topped with butter and 2 toasted pav', 110, 'veg', TRUE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Cheese Pav Bhaji', 'Butter pav bhaji loaded with grated cheese', 135, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2),
    (v_rest_id, v_cat_id, 'Tawa Pulao', 'Fragrant spiced tawa rice tossed with vegetables and pav bhaji masala', 120, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 3)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 4. Café Durga Special
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Café Durga Special';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Café Durga Special Cold Coffee', 'Extra-thick signature specialty cold coffee', 75, 'veg', TRUE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Café Durga Special Grilled Sandwich', 'Three-layer house special grilled cheese & veggie sandwich', 130, 'veg', TRUE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 5. Snacks
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Snacks';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Masala Maggi', 'Classic hot masala Maggi cooked with fresh veggies', 60, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Cheese Maggi', 'Hot masala Maggi topped with melted cheese', 80, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2),
    (v_rest_id, v_cat_id, 'Misal Pav', 'Puneri spicy usal topped with farsan, onion and 2 pav', 90, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 3),
    (v_rest_id, v_cat_id, 'Pohe', 'Warm Kanda Pohe garnished with sev, peanuts and coriander', 40, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 4)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 6. Main Course
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Main Course';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Paneer Butter Masala', 'Soft paneer cubes simmered in velvety tomato-butter gravy', 180, 'veg', TRUE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Veg Kolhapuri', 'Mixed vegetables cooked in spicy Kolhapuri masala gravy', 160, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2),
    (v_rest_id, v_cat_id, 'Dal Tadka', 'Yellow lentils tempered with ghee, garlic and cumin', 120, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 3)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 7. Rice
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Rice';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Jeera Rice', 'Basmati rice tempered with aromatic cumin seeds', 100, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Dal Khichdi', 'Comforting slow-cooked lentil and rice khichdi with tadka', 130, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 8. Sandwiches
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Sandwiches';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Veg Sandwich', 'Fresh cucumber, tomato, potato and green chutney sandwich', 60, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Veg Cheese Sandwich', 'Garden veggie sandwich layered with cheese slice', 80, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 9. Grilled Sandwiches
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Grilled Sandwiches';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Veg Cheese Grilled Sandwich', 'Crisp butter-grilled sandwich stuffed with spiced veggies and melted cheese', 110, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Paneer Tikka Grilled Sandwich', 'Grilled sandwich packed with smoky spiced paneer filling', 130, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 10. Veg Thali
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Veg Thali';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Regular Veg Thali', '2 Bhaji, Dal, Rice, 3 Chapati, Papad and Salad', 130, 'veg', TRUE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Special Paneer Veg Thali', 'Paneer Gravy, Dry Sabji, Dal Fry, Jeera Rice, 3 Chapati, Sweet & Papad', 170, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 11. Egg Thali
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Egg Thali';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Egg Curry Thali', '2-Egg spiced curry, steamed rice, 3 chapatis and salad', 150, 'egg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 12. Thali
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Thali';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Café Durga Deluxe Thali', 'Full assorted meal platter with chef special gravies, rice, chapatis and sweet', 190, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 13. South Indian
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'South Indian';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Masala Dosa', 'Crisp golden dosa stuffed with spiced potato bhaji, served with sambar & chutney', 85, 'veg', TRUE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Mysore Masala Dosa', 'Crispy dosa layered with spicy Mysore red chutney and potato filling', 105, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2),
    (v_rest_id, v_cat_id, 'Onion Uttapam', 'Soft thick dosa topped with fresh onions, tomatoes and coriander', 90, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 3),
    (v_rest_id, v_cat_id, 'Idli Sambar', 'Steamed fluffy rice cakes served with hot sambar and coconut chutney', 65, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 4)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 14. Pizza & Burger
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Pizza & Burger';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Veg Cheese Pizza', 'Baked crust topped with pizza sauce, bell peppers, onions and mozzarella', 150, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Veg Cheese Burger', 'Crispy herb-potato patty with cheese slice, lettuce and café mayo', 90, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 15. Paratha
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Paratha';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Aloo Paratha', 'Whole-wheat paratha stuffed with spiced mashed potato, served with curd & pickle', 85, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Paneer Paratha', 'Stuffed grated paneer paratha roasted with butter', 110, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 16. Chinese
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Chinese';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Veg Hakka Noodles', 'Wok-tossed noodles with crunchy cabbage, bell peppers and soy sauce', 120, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Veg Schezwan Fried Rice', 'Fiery wok-tossed rice with house Schezwan sauce and veggies', 130, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2),
    (v_rest_id, v_cat_id, 'Veg Manchurian Dry', 'Crisp vegetable balls tossed in garlic-soy Manchurian sauce', 125, 'veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 3)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 17. Chinese Non-Veg
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Chinese Non-Veg';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Chicken Hakka Noodles', 'Wok-tossed noodles with tender shredded chicken and veggies', 150, 'non_veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Chicken Fried Rice', 'Fragrant wok-fried rice tossed with egg, chicken and spring onions', 150, 'non_veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 2),
    (v_rest_id, v_cat_id, 'Chicken Chilli Dry', 'Crispy chicken tossed with capsicum, onions and spicy chilli glaze', 170, 'non_veg', FALSE, FALSE, TRUE, 'Verify exact printed menu price in Owner Dashboard', 3)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 18. Extra (Separately identifiable add-ons / extra charges, NOT independent main dishes)
  SELECT id INTO v_cat_id FROM public.menu_categories WHERE restaurant_id = v_rest_id AND name = 'Extra';
  INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, food_type, is_featured, is_extra_charge, needs_owner_verification, verification_note, display_order)
  VALUES
    (v_rest_id, v_cat_id, 'Extra Cheese', 'Add-on cheese topping for sandwiches, pav bhaji, dosa or Maggi', 25, 'veg', FALSE, TRUE, TRUE, 'Extra charge — verify printed menu price in Owner Dashboard', 1),
    (v_rest_id, v_cat_id, 'Extra Chapati', 'Additional soft whole-wheat chapati', 15, 'veg', FALSE, TRUE, TRUE, 'Extra charge — verify printed menu price in Owner Dashboard', 2),
    (v_rest_id, v_cat_id, 'Parcel Charges', 'Takeaway packaging container charge', 10, 'veg', FALSE, TRUE, TRUE, 'Extra charge — verify printed menu price in Owner Dashboard', 3),
    (v_rest_id, v_cat_id, 'Dahi Vati', 'Side bowl of fresh curd', 20, 'veg', FALSE, TRUE, TRUE, 'Extra charge — verify printed menu price in Owner Dashboard', 4)
  ON CONFLICT (restaurant_id, category_id, lower(trim(name))) DO NOTHING;

  -- 3. Seed 10 dine-in tables with exact Café Durga QR links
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
