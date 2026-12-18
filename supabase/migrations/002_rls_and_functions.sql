-- Maha Amritham Business Management System
-- Migration 002: Row Level Security (RLS), Auth Triggers, and Transactional RPCs

-- Helper to get current user's role
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = TRUE;
$$ LANGUAGE sql SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.is_authorized_user()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active = TRUE
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Auto-create profile on signup (first user becomes owner)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  user_count INTEGER;
  assigned_role TEXT;
BEGIN
  SELECT COUNT(*) INTO user_count FROM public.profiles;
  IF user_count = 0 THEN
    assigned_role := 'owner';
  ELSE
    assigned_role := COALESCE(NEW.raw_user_meta_data->>'role', 'staff');
    IF assigned_role NOT IN ('owner', 'admin', 'staff') THEN
      assigned_role := 'staff';
    END IF;
  END IF;

  INSERT INTO public.profiles (id, full_name, email, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NEW.email,
    assigned_role
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Enable RLS on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_entry_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles policies
CREATE POLICY "Users can view own profile or owner/admin view all"
  ON public.profiles FOR SELECT
  USING (id = auth.uid() OR public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Owner can manage profiles"
  ON public.profiles FOR ALL
  USING (public.current_user_role() = 'owner')
  WITH CHECK (public.current_user_role() = 'owner');

CREATE POLICY "Users can update own basic profile"
  ON public.profiles FOR UPDATE
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Standard business read policy for active authenticated staff/admin/owner
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'customers', 'food_categories', 'food_items', 'food_price_history',
    'meal_sessions', 'daily_entries', 'daily_entry_items',
    'holidays', 'customer_holidays', 'monthly_invoices', 'invoice_items',
    'payments', 'payment_allocations', 'expense_categories', 'expenses',
    'business_settings'
  ]
  LOOP
    EXECUTE format(
      'CREATE POLICY "Authorized users can read %I" ON public.%I FOR SELECT USING (public.is_authorized_user());',
      t, t
    );
  END LOOP;
END $$;

-- Write policies: Owner & Admin full operational write; Staff can write daily entries & customers
CREATE POLICY "Authorized users can insert/update customers"
  ON public.customers FOR ALL
  USING (public.current_user_role() IN ('owner', 'admin', 'staff'))
  WITH CHECK (public.current_user_role() IN ('owner', 'admin', 'staff'));

CREATE POLICY "Owner/Admin manage food categories"
  ON public.food_categories FOR ALL
  USING (public.current_user_role() IN ('owner', 'admin'))
  WITH CHECK (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Owner/Admin manage food items"
  ON public.food_items FOR ALL
  USING (public.current_user_role() IN ('owner', 'admin'))
  WITH CHECK (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Owner/Admin insert price history"
  ON public.food_price_history FOR INSERT
  WITH CHECK (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Authorized users manage meal sessions"
  ON public.meal_sessions FOR ALL
  USING (public.is_authorized_user())
  WITH CHECK (public.is_authorized_user());

CREATE POLICY "Authorized users manage daily entries"
  ON public.daily_entries FOR ALL
  USING (public.is_authorized_user())
  WITH CHECK (public.is_authorized_user());

CREATE POLICY "Authorized users manage daily entry items"
  ON public.daily_entry_items FOR ALL
  USING (public.is_authorized_user())
  WITH CHECK (public.is_authorized_user());

CREATE POLICY "Owner/Admin manage holidays"
  ON public.holidays FOR ALL
  USING (public.current_user_role() IN ('owner', 'admin'))
  WITH CHECK (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Authorized users manage customer holidays"
  ON public.customer_holidays FOR ALL
  USING (public.is_authorized_user())
  WITH CHECK (public.is_authorized_user());

CREATE POLICY "Owner/Admin manage monthly invoices"
  ON public.monthly_invoices FOR ALL
  USING (public.current_user_role() IN ('owner', 'admin'))
  WITH CHECK (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Owner/Admin manage invoice items"
  ON public.invoice_items FOR ALL
  USING (public.current_user_role() IN ('owner', 'admin'))
  WITH CHECK (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Owner/Admin manage payments"
  ON public.payments FOR ALL
  USING (public.current_user_role() IN ('owner', 'admin'))
  WITH CHECK (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Owner/Admin manage payment allocations"
  ON public.payment_allocations FOR ALL
  USING (public.current_user_role() IN ('owner', 'admin'))
  WITH CHECK (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Owner/Admin manage expense categories"
  ON public.expense_categories FOR ALL
  USING (public.current_user_role() IN ('owner', 'admin'))
  WITH CHECK (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Owner/Admin manage expenses"
  ON public.expenses FOR ALL
  USING (public.current_user_role() IN ('owner', 'admin'))
  WITH CHECK (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Owner/Admin manage business settings"
  ON public.business_settings FOR ALL
  USING (public.current_user_role() IN ('owner', 'admin'))
  WITH CHECK (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Owner/Admin read audit logs"
  ON public.audit_logs FOR SELECT
  USING (public.current_user_role() IN ('owner', 'admin'));

CREATE POLICY "Authorized users insert audit logs"
  ON public.audit_logs FOR INSERT
  WITH CHECK (public.is_authorized_user());

-- Transactional RPC: Save Bulk Meal Entries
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

  -- Rule: No charges/entries for active business holidays
  SELECT EXISTS (
    SELECT 1 FROM public.holidays
    WHERE holiday_date = p_entry_date
      AND status = 'active'
      AND holiday_type IN ('full_day', p_meal_timing)
  ) INTO v_holiday_exists;

  IF v_holiday_exists THEN
    RAISE EXCEPTION 'Cannot save entries: % on % is marked as a holiday.', p_meal_timing, p_entry_date;
  END IF;

  -- Check existing session lock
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

  -- Iterate over customer entries
  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries)
  LOOP
    v_customer_id := (v_entry->>'customer_id')::UUID;
    v_entry_total := 0;

    -- Skip if customer has an active individual holiday for this date & meal
    IF EXISTS (
      SELECT 1 FROM public.customer_holidays
      WHERE customer_id = v_customer_id
        AND status = 'active'
        AND p_entry_date BETWEEN start_date AND end_date
        AND meal_timing IN ('all', p_meal_timing)
    ) THEN
      CONTINUE;
    END IF;

    -- Upsert daily_entries header
    INSERT INTO public.daily_entries (
      session_id, customer_id, entry_date, meal_timing, status, total_amount, created_by, updated_by
    )
    VALUES (
      v_session_id, v_customer_id, p_entry_date, p_meal_timing, p_status, 0, v_user_id, v_user_id
    )
    ON CONFLICT (customer_id, entry_date, meal_timing)
    DO UPDATE SET status = EXCLUDED.status, updated_by = v_user_id
    RETURNING id INTO v_entry_id;

    -- Replace items for this customer entry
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

  INSERT INTO public.audit_logs (entity_type, entity_id, action, actor_id, new_data)
  VALUES (
    'meal_session',
    v_session_id,
    'bulk_' || p_status,
    v_user_id,
    jsonb_build_object('entry_date', p_entry_date, 'meal_timing', p_meal_timing, 'customers', v_customer_count, 'total_revenue', v_session_total)
  );

  RETURN jsonb_build_object(
    'session_id', v_session_id,
    'status', p_status,
    'total_customers', v_customer_count,
    'total_revenue', v_session_total
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Storage buckets for receipts & branding (if storage schema is available)
INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', false), ('branding', 'branding', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Authenticated users can upload receipts"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'receipts' AND auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can view receipts"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'receipts' AND auth.role() = 'authenticated');

CREATE POLICY "Public can view branding"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'branding');

CREATE POLICY "Authenticated users can upload branding"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'branding' AND auth.role() = 'authenticated');
