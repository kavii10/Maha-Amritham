-- Migration 009: Remove audit_logs writes & table to save Supabase Free Tier storage/writes

CREATE OR REPLACE FUNCTION public.save_bulk_meal_entries(
  p_entry_date DATE,
  p_meal_timing TEXT,
  p_status TEXT,
  p_entries JSONB
)
RETURNS JSONB AS $$
DECLARE
  v_session_id UUID;
  v_existing_status TEXT;
  v_holiday_exists BOOLEAN;
  v_entry JSONB;
  v_item JSONB;
  v_customer_id UUID;
  v_entry_id UUID;
  v_entry_total NUMERIC(12,2);
  v_session_total NUMERIC(12,2) := 0;
  v_customer_count INTEGER := 0;
  v_user_id UUID := auth.uid();
BEGIN
  IF p_meal_timing NOT IN ('breakfast', 'lunch', 'dinner') THEN
    RAISE EXCEPTION 'Invalid meal timing: %', p_meal_timing;
  END IF;
  IF p_status NOT IN ('draft', 'saved') THEN
    RAISE EXCEPTION 'Invalid target status: %', p_status;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.holidays
    WHERE holiday_date = p_entry_date
      AND status = 'active'
      AND holiday_type IN ('full_day', p_meal_timing)
  ) INTO v_holiday_exists;

  IF v_holiday_exists THEN
    RAISE EXCEPTION 'Cannot save entries: % on % is marked as a holiday.', p_meal_timing, p_entry_date;
  END IF;

  SELECT id, status INTO v_session_id, v_existing_status
  FROM public.meal_sessions
  WHERE entry_date = p_entry_date AND meal_timing = p_meal_timing;

  IF v_existing_status = 'closed' THEN
    RAISE EXCEPTION 'This meal timing is closed. Reopen with authorization before editing.';
  END IF;

  IF v_session_id IS NULL THEN
    INSERT INTO public.meal_sessions (entry_date, meal_timing, status, created_by)
    VALUES (p_entry_date, p_meal_timing, p_status, v_user_id)
    RETURNING id INTO v_session_id;
  ELSE
    UPDATE public.meal_sessions
    SET status = p_status
    WHERE id = v_session_id;
  END IF;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries)
  LOOP
    v_customer_id := (v_entry->>'customer_id')::UUID;
    v_entry_total := 0;

    IF EXISTS (
      SELECT 1 FROM public.customer_holidays
      WHERE customer_id = v_customer_id
        AND status = 'active'
        AND p_entry_date BETWEEN start_date AND end_date
        AND meal_timing IN ('all', p_meal_timing)
    ) THEN
      CONTINUE;
    END IF;

    INSERT INTO public.daily_entries (
      session_id, customer_id, entry_date, meal_timing, status, total_amount, created_by, updated_by
    )
    VALUES (
      v_session_id, v_customer_id, p_entry_date, p_meal_timing, p_status, 0, v_user_id, v_user_id
    )
    ON CONFLICT (customer_id, entry_date, meal_timing)
    DO UPDATE SET status = EXCLUDED.status, updated_by = v_user_id
    RETURNING id INTO v_entry_id;

    DELETE FROM public.daily_entry_items WHERE daily_entry_id = v_entry_id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(v_entry->'items')
    LOOP
      IF COALESCE((v_item->>'quantity')::NUMERIC, 0) > 0 THEN
        INSERT INTO public.daily_entry_items (
          daily_entry_id, food_item_id, food_name_snapshot, quantity, unit_price_snapshot, line_total
        )
        VALUES (
          v_entry_id,
          (v_item->>'food_item_id')::UUID,
          v_item->>'food_name',
          (v_item->>'quantity')::NUMERIC(10,2),
          (v_item->>'unit_price')::NUMERIC(12,2),
          ROUND((v_item->>'quantity')::NUMERIC * (v_item->>'unit_price')::NUMERIC, 2)
        );
        v_entry_total := v_entry_total + ROUND((v_item->>'quantity')::NUMERIC * (v_item->>'unit_price')::NUMERIC, 2);
      END IF;
    END LOOP;

    IF v_entry_total > 0 THEN
      UPDATE public.daily_entries SET total_amount = v_entry_total WHERE id = v_entry_id;
      v_session_total := v_session_total + v_entry_total;
      v_customer_count := v_customer_count + 1;
    ELSE
      DELETE FROM public.daily_entries WHERE id = v_entry_id;
    END IF;
  END LOOP;

  UPDATE public.meal_sessions
  SET total_customers = v_customer_count, total_revenue = v_session_total
  WHERE id = v_session_id;

  RETURN jsonb_build_object(
    'session_id', v_session_id,
    'status', p_status,
    'total_customers', v_customer_count,
    'total_revenue', v_session_total
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TABLE IF EXISTS public.audit_logs CASCADE;
