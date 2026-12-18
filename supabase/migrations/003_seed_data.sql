-- Maha Amritham Business Management System
-- Migration 003: Seed Data (Food Categories, Menu Items, Expense Categories, Business Settings)

-- Food Categories
INSERT INTO public.food_categories (name, slug, sort_order) VALUES
  ('Breakfast', 'breakfast', 1),
  ('Lunch', 'lunch', 2),
  ('Dinner', 'dinner', 3),
  ('Snacks', 'snacks', 4),
  ('Special meals', 'special_meals', 5),
  ('Other', 'other', 6)
ON CONFLICT (slug) DO NOTHING;

-- Sample Food Items (with initial prices matching business spec)
WITH cats AS (
  SELECT id, slug FROM public.food_categories
)
INSERT INTO public.food_items (name, category_id, meal_timings, price, unit, is_available, description)
SELECT v.name, cats.id, v.timings, v.price, v.unit, TRUE, v.description
FROM (
  VALUES
    ('Idly', 'breakfast', ARRAY['breakfast', 'dinner']::TEXT[], 40.00, 'set', 'Soft steamed rice cakes with sambar & chutney'),
    ('Pongal', 'breakfast', ARRAY['breakfast']::TEXT[], 50.00, 'set', 'Traditional ghee ven pongal with sambar & chutney'),
    ('Dosa', 'breakfast', ARRAY['breakfast', 'dinner']::TEXT[], 35.00, 'set', 'Crispy homestyle dosa with mild chutney'),
    ('Poori', 'breakfast', ARRAY['breakfast']::TEXT[], 45.00, 'set', 'Whole wheat poori with potato masala'),
    ('Upma', 'breakfast', ARRAY['breakfast']::TEXT[], 30.00, 'set', 'Nutritious rava/millet upma'),
    ('Chapati', 'dinner', ARRAY['dinner', 'lunch']::TEXT[], 40.00, 'set', 'Soft whole wheat chapati with mild veg kurma'),
    ('South Indian Meals', 'lunch', ARRAY['lunch']::TEXT[], 90.00, 'meal', 'Rice, sambar, rasam, kootu, poriyal & curd'),
    ('Mini Meals', 'lunch', ARRAY['lunch']::TEXT[], 65.00, 'meal', 'Light elder-friendly lunch portion'),
    ('Curd Rice', 'lunch', ARRAY['lunch', 'dinner']::TEXT[], 45.00, 'bowl', 'Tempered probiotic curd rice with pickle'),
    ('Kichadi', 'dinner', ARRAY['dinner']::TEXT[], 55.00, 'bowl', 'Warm easy-to-digest moong dal kichadi')
) AS v(name, cat_slug, timings, price, unit, description)
JOIN cats ON cats.slug = v.cat_slug
ON CONFLICT DO NOTHING;

-- 14 Default Expense Categories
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

-- Default Business Settings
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
