-- Migration 007: Weekly Menu Schedule (Mon-Sun) on food_items + Single-Day Menu Overrides

ALTER TABLE public.food_items
  ADD COLUMN IF NOT EXISTS scheduled_days TEXT[] NOT NULL DEFAULT ARRAY['mon','tue','wed','thu','fri','sat','sun']::TEXT[];

CREATE TABLE IF NOT EXISTS public.daily_menu_overrides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  override_date DATE NOT NULL,
  meal_timing TEXT NOT NULL CHECK (meal_timing IN ('breakfast', 'lunch', 'dinner')),
  food_item_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (override_date, meal_timing)
);

CREATE INDEX IF NOT EXISTS idx_daily_menu_overrides_lookup
  ON public.daily_menu_overrides(override_date, meal_timing);

ALTER TABLE public.daily_menu_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authorized users can read daily_menu_overrides" ON public.daily_menu_overrides;
CREATE POLICY "Authorized users can read daily_menu_overrides"
  ON public.daily_menu_overrides FOR SELECT
  USING (public.is_authorized_user());

DROP POLICY IF EXISTS "Authorized users manage daily_menu_overrides" ON public.daily_menu_overrides;
CREATE POLICY "Authorized users manage daily_menu_overrides"
  ON public.daily_menu_overrides FOR ALL
  USING (public.is_authorized_user())
  WITH CHECK (public.is_authorized_user());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_menu_overrides TO authenticated;

DROP TRIGGER IF EXISTS trg_daily_menu_overrides_updated_at ON public.daily_menu_overrides;
CREATE TRIGGER trg_daily_menu_overrides_updated_at
  BEFORE UPDATE ON public.daily_menu_overrides
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
