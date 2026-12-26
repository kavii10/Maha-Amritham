-- Migration 005: Fix table/sequence grants, backfill missing profiles, and add ensure_user_profile RPC

-- 1. Ensure authenticated role has full schema/table/sequence/function privileges
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;

-- 2. Backfill profiles for any auth.users created before triggers were installed
INSERT INTO public.profiles (id, full_name, email, role, is_active)
SELECT
  u.id,
  COALESCE(NULLIF(u.raw_user_meta_data->>'full_name', ''), split_part(u.email, '@', 1)),
  u.email,
  CASE
    WHEN NOT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'owner')
      AND u.created_at = (SELECT MIN(created_at) FROM auth.users)
      THEN 'owner'
    WHEN COALESCE(u.raw_user_meta_data->>'role', '') IN ('owner', 'admin', 'staff')
      THEN u.raw_user_meta_data->>'role'
    ELSE 'staff'
  END,
  TRUE
FROM auth.users u
WHERE NOT EXISTS (
  SELECT 1 FROM public.profiles p WHERE p.id = u.id
)
ON CONFLICT (id) DO NOTHING;

-- 3. Self-healing RPC so the app can create/fetch the signed-in user's profile if missing
CREATE OR REPLACE FUNCTION public.ensure_user_profile()
RETURNS public.profiles AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.profiles;
  v_user RECORD;
  v_owner_exists BOOLEAN;
  v_role TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF FOUND THEN
    RETURN v_profile;
  END IF;

  SELECT id, email, raw_user_meta_data INTO v_user FROM auth.users WHERE id = v_uid;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'owner') INTO v_owner_exists;

  IF NOT v_owner_exists OR COALESCE(v_user.raw_user_meta_data->>'role', '') = 'owner' THEN
    v_role := 'owner';
  ELSIF COALESCE(v_user.raw_user_meta_data->>'role', '') IN ('admin', 'staff') THEN
    v_role := v_user.raw_user_meta_data->>'role';
  ELSE
    v_role := 'staff';
  END IF;

  INSERT INTO public.profiles (id, full_name, email, role, is_active)
  VALUES (
    v_user.id,
    COALESCE(NULLIF(v_user.raw_user_meta_data->>'full_name', ''), split_part(v_user.email, '@', 1)),
    v_user.email,
    v_role,
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN v_profile;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.ensure_user_profile() TO authenticated;

-- 4. Ensure default categories & business settings exist
INSERT INTO public.food_categories (name, slug, sort_order) VALUES
  ('Breakfast', 'breakfast', 1),
  ('Lunch', 'lunch', 2),
  ('Dinner', 'dinner', 3),
  ('Snacks', 'snacks', 4),
  ('Special meals', 'special_meals', 5),
  ('Other', 'other', 6)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.expense_categories (name, slug, is_system, sort_order) VALUES
  ('Vegetables', 'vegetables', TRUE, 1),
  ('Groceries', 'groceries', TRUE, 2),
  ('Rice and grains', 'rice_and_grains', TRUE, 3),
  ('Cooking oil', 'cooking_oil', TRUE, 4),
  ('Transportation', 'transportation', TRUE, 5),
  ('Petrol', 'petrol', TRUE, 6),
  ('Diesel', 'diesel', TRUE, 7),
  ('Staff salaries', 'staff_salaries', TRUE, 8),
  ('Gas cylinders', 'gas_cylinders', TRUE, 9),
  ('Packaging materials', 'packaging_materials', TRUE, 10),
  ('Electricity', 'electricity', TRUE, 11),
  ('Water', 'water', TRUE, 12),
  ('Equipment and maintenance', 'equipment_maintenance', TRUE, 13),
  ('Other expenses', 'other_expenses', TRUE, 14)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.business_settings (
  business_name, tagline, currency_symbol, invoice_prefix, high_quantity_warning_threshold, accounting_basis
)
SELECT
  'Maha Amritham',
  'Nutritious Veg Meals for Our Elders',
  '₹',
  'MA-INV',
  10,
  'accrual'
WHERE NOT EXISTS (SELECT 1 FROM public.business_settings);
