-- Migration 010: Safe delete for food_items while preserving historical daily_entry_items snapshots
ALTER TABLE public.daily_entry_items
  ALTER COLUMN food_item_id DROP NOT NULL;

ALTER TABLE public.daily_entry_items
  DROP CONSTRAINT IF EXISTS daily_entry_items_food_item_id_fkey;

ALTER TABLE public.daily_entry_items
  ADD CONSTRAINT daily_entry_items_food_item_id_fkey
  FOREIGN KEY (food_item_id) REFERENCES public.food_items(id) ON DELETE SET NULL;

ALTER TABLE public.food_price_history
  DROP CONSTRAINT IF EXISTS food_price_history_food_item_id_fkey;

ALTER TABLE public.food_price_history
  ADD CONSTRAINT food_price_history_food_item_id_fkey
  FOREIGN KEY (food_item_id) REFERENCES public.food_items(id) ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION public.delete_food_item_safe(p_food_item_id UUID)
RETURNS VOID AS $$
BEGIN
  IF NOT public.is_authorized_user() THEN
    RAISE EXCEPTION 'Not authorized to delete food items.';
  END IF;

  UPDATE public.daily_entry_items
  SET food_item_id = NULL
  WHERE food_item_id = p_food_item_id;

  DELETE FROM public.food_price_history
  WHERE food_item_id = p_food_item_id;

  DELETE FROM public.food_items
  WHERE id = p_food_item_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.delete_food_item_safe(UUID) TO authenticated;
