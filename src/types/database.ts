export type UserRole = 'owner' | 'admin' | 'staff';

export type MealTiming = 'breakfast' | 'lunch' | 'dinner';

export type MealSessionStatus = 'not_started' | 'draft' | 'saved' | 'closed';

export type HolidayType = 'full_day' | 'breakfast' | 'lunch' | 'dinner';

export type PaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'other';

export type InvoiceStatus = 'draft' | 'finalized' | 'partially_paid' | 'paid' | 'revised';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  permissions: Record<string, boolean>;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Customer {
  id: string;
  customer_code: string;
  full_name: string;
  phone: string | null;
  alternate_phone: string | null;
  address: string | null;
  joining_date: string;
  status: 'active' | 'inactive';
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FoodCategory {
  id: string;
  name: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
}

export interface FoodItem {
  id: string;
  food_code: string;
  name: string;
  category_id: string;
  food_categories?: FoodCategory;
  meal_timings: MealTiming[];
  price: number;
  unit: string;
  is_available: boolean;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface FoodPriceHistory {
  id: string;
  food_item_id: string;
  old_price: number;
  new_price: number;
  changed_by: string | null;
  reason: string | null;
  effective_from: string;
  created_at: string;
}

export interface MealSession {
  id: string;
  entry_date: string;
  meal_timing: MealTiming;
  status: MealSessionStatus;
  total_customers: number;
  total_revenue: number;
  closed_at: string | null;
  closed_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DailyEntryItem {
  id?: string;
  daily_entry_id?: string;
  food_item_id: string;
  food_name_snapshot: string;
  quantity: number;
  unit_price_snapshot: number;
  line_total: number;
}

export interface DailyEntry {
  id: string;
  session_id: string;
  customer_id: string;
  entry_date: string;
  meal_timing: MealTiming;
  status: 'draft' | 'saved' | 'closed' | 'cancelled';
  total_amount: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
  customers?: Customer;
  daily_entry_items?: DailyEntryItem[];
}

export interface Holiday {
  id: string;
  holiday_date: string;
  holiday_type: HolidayType;
  reason: string | null;
  status: 'active' | 'cancelled';
  affected_customers_count: number;
  created_by: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerHoliday {
  id: string;
  customer_id: string;
  start_date: string;
  end_date: string;
  meal_timing: 'all' | MealTiming;
  reason: string | null;
  status: 'active' | 'cancelled';
  created_by: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
  customers?: Customer;
}

export interface InvoiceItem {
  id: string;
  invoice_id: string;
  food_item_id: string | null;
  food_name: string;
  meal_timing: string;
  quantity: number;
  unit_price: number;
  amount: number;
}

export interface MonthlyInvoice {
  id: string;
  invoice_number: string;
  customer_id: string;
  billing_year: number;
  billing_month: number;
  period_start: string;
  period_end: string;
  breakfast_total: number;
  lunch_total: number;
  dinner_total: number;
  special_total: number;
  current_charges: number;
  previous_balance: number;
  adjustments: number;
  payments_allocated: number;
  remaining_balance: number;
  status: InvoiceStatus;
  revision_number: number;
  notes: string | null;
  generated_at: string;
  created_at: string;
  updated_at: string;
  customers?: Customer;
  invoice_items?: InvoiceItem[];
}

export interface Payment {
  id: string;
  receipt_number: string;
  customer_id: string;
  payment_date: string;
  amount: number;
  payment_method: PaymentMethod;
  transaction_ref: string | null;
  idempotency_key: string | null;
  is_advance: boolean;
  status: 'completed' | 'reversed';
  reversal_of: string | null;
  notes: string | null;
  created_at: string;
  customers?: Customer;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  slug: string;
  is_system: boolean;
  is_active: boolean;
  sort_order: number;
}

export interface Expense {
  id: string;
  title: string;
  category_id: string;
  amount: number;
  expense_date: string;
  payment_method: PaymentMethod;
  vendor_name: string | null;
  description: string | null;
  receipt_url: string | null;
  status: 'active' | 'reversed';
  created_at: string;
  updated_at: string;
  expense_categories?: ExpenseCategory;
}

export interface BusinessSettings {
  id: string;
  business_name: string;
  tagline: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  gst_number: string | null;
  logo_url: string | null;
  currency_symbol: string;
  invoice_prefix: string;
  high_quantity_warning_threshold: number;
  accounting_basis: 'accrual' | 'cash';
}

export interface AuditLog {
  id: string;
  entity_type: string;
  entity_id: string | null;
  action: string;
  actor_id: string | null;
  actor_email: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
}
