-- Maha Amritham Business Management System
-- Migration 001: Normalized PostgreSQL Schema (18 Tables)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. profiles (extends auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('owner', 'admin', 'staff')),
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. customers
CREATE SEQUENCE IF NOT EXISTS public.customer_code_seq START 1;

CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_code TEXT NOT NULL UNIQUE DEFAULT ('MA-CUST-' || LPAD(nextval('public.customer_code_seq')::TEXT, 4, '0')),
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  alternate_phone TEXT,
  address TEXT NOT NULL,
  joining_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_customers_status ON public.customers(status);
CREATE INDEX idx_customers_name ON public.customers(full_name);
CREATE INDEX idx_customers_phone ON public.customers(phone);

-- 3. food_categories
CREATE TABLE IF NOT EXISTS public.food_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. food_items
CREATE SEQUENCE IF NOT EXISTS public.food_code_seq START 1;

CREATE TABLE IF NOT EXISTS public.food_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  food_code TEXT NOT NULL UNIQUE DEFAULT ('MA-FOOD-' || LPAD(nextval('public.food_code_seq')::TEXT, 3, '0')),
  name TEXT NOT NULL,
  category_id UUID NOT NULL REFERENCES public.food_categories(id) ON DELETE RESTRICT,
  meal_timings TEXT[] NOT NULL DEFAULT ARRAY['breakfast']::TEXT[],
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  unit TEXT NOT NULL DEFAULT 'set',
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_food_items_category ON public.food_items(category_id);
CREATE INDEX idx_food_items_available ON public.food_items(is_available);

-- 5. food_price_history
CREATE TABLE IF NOT EXISTS public.food_price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  food_item_id UUID NOT NULL REFERENCES public.food_items(id) ON DELETE RESTRICT,
  old_price NUMERIC(12, 2) NOT NULL CHECK (old_price >= 0),
  new_price NUMERIC(12, 2) NOT NULL CHECK (new_price >= 0),
  changed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason TEXT,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_price_history_item ON public.food_price_history(food_item_id, effective_from DESC);

-- 6. meal_sessions
CREATE TABLE IF NOT EXISTS public.meal_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_date DATE NOT NULL,
  meal_timing TEXT NOT NULL CHECK (meal_timing IN ('breakfast', 'lunch', 'dinner')),
  status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'draft', 'saved', 'closed')),
  total_customers INTEGER NOT NULL DEFAULT 0,
  total_revenue NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  closed_at TIMESTAMPTZ,
  closed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (entry_date, meal_timing)
);

CREATE INDEX idx_meal_sessions_date ON public.meal_sessions(entry_date);

-- 7. daily_entries
CREATE TABLE IF NOT EXISTS public.daily_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.meal_sessions(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  entry_date DATE NOT NULL,
  meal_timing TEXT NOT NULL CHECK (meal_timing IN ('breakfast', 'lunch', 'dinner')),
  status TEXT NOT NULL DEFAULT 'saved' CHECK (status IN ('draft', 'saved', 'closed', 'cancelled')),
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (total_amount >= 0),
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (customer_id, entry_date, meal_timing)
);

CREATE INDEX idx_daily_entries_date_timing ON public.daily_entries(entry_date, meal_timing);
CREATE INDEX idx_daily_entries_customer_date ON public.daily_entries(customer_id, entry_date);

-- 8. daily_entry_items (stores historical price snapshot)
CREATE TABLE IF NOT EXISTS public.daily_entry_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  daily_entry_id UUID NOT NULL REFERENCES public.daily_entries(id) ON DELETE CASCADE,
  food_item_id UUID NOT NULL REFERENCES public.food_items(id) ON DELETE RESTRICT,
  food_name_snapshot TEXT NOT NULL,
  quantity NUMERIC(10, 2) NOT NULL CHECK (quantity >= 0),
  unit_price_snapshot NUMERIC(12, 2) NOT NULL CHECK (unit_price_snapshot >= 0),
  line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (daily_entry_id, food_item_id)
);

CREATE INDEX idx_daily_entry_items_entry ON public.daily_entry_items(daily_entry_id);

-- 9. holidays (business-wide full-day or meal-specific)
CREATE TABLE IF NOT EXISTS public.holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  holiday_date DATE NOT NULL,
  holiday_type TEXT NOT NULL CHECK (holiday_type IN ('full_day', 'breakfast', 'lunch', 'dinner')),
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  affected_customers_count INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancelled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancelled_at TIMESTAMPTZ,
  cancellation_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_holidays_active_unique
  ON public.holidays(holiday_date, holiday_type)
  WHERE status = 'active';
CREATE INDEX idx_holidays_date ON public.holidays(holiday_date);

-- 10. customer_holidays (individual customer full-day or meal-specific with date range)
CREATE TABLE IF NOT EXISTS public.customer_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  meal_timing TEXT NOT NULL DEFAULT 'all' CHECK (meal_timing IN ('all', 'breakfast', 'lunch', 'dinner')),
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancelled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancelled_at TIMESTAMPTZ,
  cancellation_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date)
);

CREATE INDEX idx_customer_holidays_lookup
  ON public.customer_holidays(customer_id, start_date, end_date)
  WHERE status = 'active';

-- 11. monthly_invoices
CREATE SEQUENCE IF NOT EXISTS public.invoice_number_seq START 1001;

CREATE TABLE IF NOT EXISTS public.monthly_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE DEFAULT ('MA-INV-' || TO_CHAR(CURRENT_DATE, 'YYYYMM') || '-' || nextval('public.invoice_number_seq')::TEXT),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  billing_year INTEGER NOT NULL CHECK (billing_year >= 2020),
  billing_month INTEGER NOT NULL CHECK (billing_month BETWEEN 1 AND 12),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  breakfast_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  lunch_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  dinner_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  special_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  current_charges NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  previous_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  adjustments NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  payments_allocated NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  remaining_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'finalized' CHECK (status IN ('draft', 'finalized', 'partially_paid', 'paid', 'revised')),
  revision_number INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  generated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_monthly_invoices_unique_active
  ON public.monthly_invoices(customer_id, billing_year, billing_month)
  WHERE status <> 'revised';

-- 12. invoice_items (snapshot of aggregated items on the invoice)
CREATE TABLE IF NOT EXISTS public.invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.monthly_invoices(id) ON DELETE CASCADE,
  food_item_id UUID REFERENCES public.food_items(id) ON DELETE RESTRICT,
  food_name TEXT NOT NULL,
  meal_timing TEXT NOT NULL,
  quantity NUMERIC(10, 2) NOT NULL CHECK (quantity >= 0),
  unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_invoice_items_invoice ON public.invoice_items(invoice_id);

-- 13. payments
CREATE SEQUENCE IF NOT EXISTS public.receipt_number_seq START 1001;

CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT NOT NULL UNIQUE DEFAULT ('MA-RCPT-' || TO_CHAR(CURRENT_DATE, 'YYYYMM') || '-' || nextval('public.receipt_number_seq')::TEXT),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi', 'bank_transfer', 'other')),
  transaction_ref TEXT,
  idempotency_key TEXT UNIQUE,
  is_advance BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'reversed')),
  reversal_of UUID REFERENCES public.payments(id) ON DELETE RESTRICT,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_payments_customer ON public.payments(customer_id, payment_date DESC);

-- 14. payment_allocations
CREATE TABLE IF NOT EXISTS public.payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  invoice_id UUID NOT NULL REFERENCES public.monthly_invoices(id) ON DELETE RESTRICT,
  allocated_amount NUMERIC(12, 2) NOT NULL CHECK (allocated_amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_payment_allocations_invoice ON public.payment_allocations(invoice_id);
CREATE INDEX idx_payment_allocations_payment ON public.payment_allocations(payment_id);

-- 15. expense_categories
CREATE TABLE IF NOT EXISTS public.expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. expenses
CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category_id UUID NOT NULL REFERENCES public.expense_categories(id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi', 'bank_transfer', 'other')),
  vendor_name TEXT,
  description TEXT,
  receipt_url TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reversed')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_expenses_date ON public.expenses(expense_date DESC);
CREATE INDEX idx_expenses_category ON public.expenses(category_id);

-- 17. business_settings
CREATE TABLE IF NOT EXISTS public.business_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name TEXT NOT NULL DEFAULT 'Maha Amritham',
  tagline TEXT NOT NULL DEFAULT 'Nutritious Veg Meals for Our Elders',
  phone TEXT,
  email TEXT,
  address TEXT,
  gst_number TEXT,
  logo_url TEXT,
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  invoice_prefix TEXT NOT NULL DEFAULT 'MA-INV',
  high_quantity_warning_threshold INTEGER NOT NULL DEFAULT 10,
  accounting_basis TEXT NOT NULL DEFAULT 'accrual',
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. audit_logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id UUID,
  action TEXT NOT NULL,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email TEXT,
  old_data JSONB,
  new_data JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX idx_audit_logs_created ON public.audit_logs(created_at DESC);

-- Attach updated_at triggers
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles', 'customers', 'food_categories', 'food_items',
    'meal_sessions', 'daily_entries', 'daily_entry_items',
    'holidays', 'customer_holidays', 'monthly_invoices',
    'payments', 'expense_categories', 'expenses', 'business_settings'
  ]
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;
       CREATE TRIGGER trg_%I_updated_at
       BEFORE UPDATE ON public.%I
       FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      t, t, t, t
    );
  END LOOP;
END $$;
