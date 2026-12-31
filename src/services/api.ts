import { requireSupabase } from '@/lib/supabase';
import type {
  BusinessSettings,
  Customer,
  CustomerHoliday,
  DailyEntry,
  DailyMenuOverride,
  DayOfWeek,
  Expense,
  ExpenseCategory,
  FoodCategory,
  FoodItem,
  FoodPriceHistory,
  Holiday,
  HolidayType,
  MealSession,
  MealTiming,
  MonthlyInvoice,
  Payment,
  PaymentMethod,
} from '@/types/database';
import { calculateMonthlyInvoiceSummary, roundMoney } from '@/lib/calculations';

// ---------------- CUSTOMERS ----------------
export async function fetchCustomers(): Promise<Customer[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('customers')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function upsertCustomer(
  payload: Omit<Customer, 'id' | 'customer_code' | 'created_at' | 'updated_at' | 'created_by'>,
  id?: string
): Promise<Customer> {
  const sb = requireSupabase();
  // Store empty string when optional phone/address are omitted so legacy NOT NULL constraints also succeed
  const sanitized = {
    ...payload,
    phone: payload.phone?.trim() || '',
    address: payload.address?.trim() || '',
  };
  if (id) {
    const { data, error } = await sb
      .from('customers')
      .update(sanitized)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  } else {
    const { data: userData } = await sb.auth.getUser();
    const { data, error } = await sb
      .from('customers')
      .insert({ ...sanitized, created_by: userData.user?.id ?? null })
      .select()
      .single();
    if (error) throw error;
    return data;
  }
}

export async function fetchCustomerHistory(customerId: string): Promise<{
  entries: DailyEntry[];
  invoices: MonthlyInvoice[];
  payments: Payment[];
}> {
  const sb = requireSupabase();
  const [entriesRes, invoicesRes, paymentsRes] = await Promise.all([
    sb
      .from('daily_entries')
      .select('*, daily_entry_items(*)')
      .eq('customer_id', customerId)
      .neq('status', 'cancelled')
      .order('entry_date', { ascending: false })
      .limit(2000),
    sb
      .from('monthly_invoices')
      .select('*, invoice_items(*)')
      .eq('customer_id', customerId)
      .order('generated_at', { ascending: false }),
    sb
      .from('payments')
      .select('*')
      .eq('customer_id', customerId)
      .order('payment_date', { ascending: false }),
  ]);
  if (entriesRes.error) throw entriesRes.error;
  if (invoicesRes.error) throw invoicesRes.error;
  if (paymentsRes.error) throw paymentsRes.error;
  return {
    entries: entriesRes.data ?? [],
    invoices: invoicesRes.data ?? [],
    payments: paymentsRes.data ?? [],
  };
}

export async function toggleCustomerStatus(customer: Customer): Promise<Customer> {
  const nextStatus = customer.status === 'active' ? 'inactive' : 'active';
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('customers')
    .update({ status: nextStatus })
    .eq('id', customer.id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteCustomer(customer: Customer): Promise<void> {
  const sb = requireSupabase();
  const { error: rpcErr } = await sb.rpc('delete_customer_cascade', {
    p_customer_id: customer.id,
  });

  if (rpcErr) {
    // Fallback if migration 008 has not been executed yet
    const { data: custPayments } = await sb.from('payments').select('id').eq('customer_id', customer.id);
    const { data: custInvoices } = await sb.from('monthly_invoices').select('id').eq('customer_id', customer.id);
    const paymentIds = (custPayments ?? []).map((p) => p.id);
    const invoiceIds = (custInvoices ?? []).map((i) => i.id);

    if (paymentIds.length > 0) {
      await sb.from('payment_allocations').delete().in('payment_id', paymentIds);
    }
    if (invoiceIds.length > 0) {
      await sb.from('payment_allocations').delete().in('invoice_id', invoiceIds);
    }
    await sb.from('payments').delete().eq('customer_id', customer.id);
    await sb.from('monthly_invoices').delete().eq('customer_id', customer.id);
    await sb.from('customer_holidays').delete().eq('customer_id', customer.id);
    await sb.from('daily_entries').delete().eq('customer_id', customer.id);

    const { error: delErr } = await sb.from('customers').delete().eq('id', customer.id);
    if (delErr) throw delErr;
  }
}

// ---------------- FOOD MENU & PRICING ----------------
export async function fetchFoodCategories(): Promise<FoodCategory[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('food_categories')
    .select('*')
    .eq('is_active', true)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function createFoodCategory(name: string): Promise<FoodCategory> {
  const sb = requireSupabase();
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Category name is required.');
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const { data, error } = await sb
    .from('food_categories')
    .insert({ name: cleanName, slug: slug || `cat_${Date.now()}`, sort_order: 50, is_active: true })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function seedDefaultFoodCategories(): Promise<FoodCategory[]> {
  const sb = requireSupabase();
  const defaults = [
    { name: 'Breakfast', slug: 'breakfast', sort_order: 1 },
    { name: 'Lunch', slug: 'lunch', sort_order: 2 },
    { name: 'Dinner', slug: 'dinner', sort_order: 3 },
    { name: 'Snacks', slug: 'snacks', sort_order: 4 },
    { name: 'Special meals', slug: 'special_meals', sort_order: 5 },
    { name: 'Other', slug: 'other', sort_order: 6 },
  ];
  const { error } = await sb
    .from('food_categories')
    .upsert(defaults, { onConflict: 'slug', ignoreDuplicates: true });
  if (error) throw error;
  return fetchFoodCategories();
}

export async function fetchFoodItems(): Promise<FoodItem[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('food_items')
    .select('*, food_categories(*)')
    .order('name', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function fetchFoodPriceHistory(foodItemId?: string): Promise<FoodPriceHistory[]> {
  const sb = requireSupabase();
  let query = sb.from('food_price_history').select('*').order('effective_from', { ascending: false });
  if (foodItemId) query = query.eq('food_item_id', foodItemId);
  const { data, error } = await query.limit(100);
  if (error) throw error;
  return data ?? [];
}

export async function saveFoodItem(
  payload: {
    name: string;
    category_id: string;
    meal_timings: MealTiming[];
    scheduled_days?: DayOfWeek[];
    price: number;
    unit: string;
    is_available: boolean;
    description?: string | null;
  },
  existing?: FoodItem,
  priceChangeReason?: string
): Promise<FoodItem> {
  if (payload.price < 0) throw new Error('Price cannot be negative.');
  const sb = requireSupabase();

  if (existing) {
    let { data, error } = await sb
      .from('food_items')
      .update(payload)
      .eq('id', existing.id)
      .select('*, food_categories(*)')
      .single();
    if (error && error.message?.includes('scheduled_days')) {
      const { scheduled_days: _omit, ...fallbackPayload } = payload;
      const retry = await sb
        .from('food_items')
        .update(fallbackPayload)
        .eq('id', existing.id)
        .select('*, food_categories(*)')
        .single();
      data = retry.data;
      error = retry.error;
    }
    if (error) throw error;

    if (roundMoney(existing.price) !== roundMoney(payload.price)) {
      const { data: userData } = await sb.auth.getUser();
      await sb.from('food_price_history').insert({
        food_item_id: existing.id,
        old_price: existing.price,
        new_price: payload.price,
        changed_by: userData.user?.id ?? null,
        reason: priceChangeReason || 'Menu price updated',
      });
    }
    return data;
  } else {
    let { data, error } = await sb
      .from('food_items')
      .insert(payload)
      .select('*, food_categories(*)')
      .single();
    if (error && error.message?.includes('scheduled_days')) {
      const { scheduled_days: _omit, ...fallbackPayload } = payload;
      const retry = await sb
        .from('food_items')
        .insert(fallbackPayload)
        .select('*, food_categories(*)')
        .single();
      data = retry.data;
      error = retry.error;
    }
    if (error) throw error;
    return data;
  }
}

export async function deleteFoodItem(foodItemId: string): Promise<void> {
  const sb = requireSupabase();
  const { error: rpcErr } = await sb.rpc('delete_food_item_safe', {
    p_food_item_id: foodItemId,
  });

  if (rpcErr) {
    await sb.from('food_price_history').delete().eq('food_item_id', foodItemId);
    const { error: delErr } = await sb.from('food_items').delete().eq('id', foodItemId);
    if (delErr) {
      if (delErr.message?.toLowerCase().includes('foreign key') || delErr.code === '23503') {
        throw new Error(
          'This dish is used in past meal entries. Run migration 010_delete_food_item_cascade.sql in Supabase to allow deleting used dishes while keeping meal history.'
        );
      }
      throw delErr;
    }
  }
}

export async function fetchDailyMenuOverridesByDate(entryDate: string): Promise<DailyMenuOverride[]> {
  try {
    const sb = requireSupabase();
    const { data, error } = await sb
      .from('daily_menu_overrides')
      .select('*')
      .eq('override_date', entryDate);
    if (error) return [];
    return data ?? [];
  } catch {
    return [];
  }
}

export async function saveDailyMenuOverride(params: {
  overrideDate: string;
  mealTiming: MealTiming;
  foodItemIds: string[];
}): Promise<void> {
  const sb = requireSupabase();
  const { data: userData } = await sb.auth.getUser();
  const { error } = await sb.from('daily_menu_overrides').upsert(
    {
      override_date: params.overrideDate,
      meal_timing: params.mealTiming,
      food_item_ids: params.foodItemIds,
      created_by: userData.user?.id ?? null,
    },
    { onConflict: 'override_date,meal_timing' }
  );
  if (error) throw error;
}

// ---------------- DAILY MEAL ENTRY & SESSIONS ----------------
export async function fetchMealSessionsByDate(entryDate: string): Promise<MealSession[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('meal_sessions')
    .select('*')
    .eq('entry_date', entryDate);
  if (error) throw error;
  return data ?? [];
}

export async function fetchDailyEntriesForDate(
  entryDate: string,
  mealTiming?: MealTiming
): Promise<DailyEntry[]> {
  const sb = requireSupabase();
  let query = sb
    .from('daily_entries')
    .select('*, customers(*), daily_entry_items(*)')
    .eq('entry_date', entryDate);
  if (mealTiming) query = query.eq('meal_timing', mealTiming);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export async function fetchDailyEntriesRange(startDate: string, endDate: string): Promise<DailyEntry[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('daily_entries')
    .select('*, customers(*), daily_entry_items(*)')
    .gte('entry_date', startDate)
    .lte('entry_date', endDate)
    .neq('status', 'cancelled')
    .order('entry_date', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function saveBulkMealEntries(params: {
  entryDate: string;
  mealTiming: MealTiming;
  status: 'draft' | 'saved';
  entries: Array<{
    customer_id: string;
    items: Array<{
      food_item_id: string;
      food_name: string;
      quantity: number;
      unit_price: number;
    }>;
  }>;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('save_bulk_meal_entries', {
    p_entry_date: params.entryDate,
    p_meal_timing: params.mealTiming,
    p_status: params.status,
    p_entries: params.entries,
  });
  if (error) throw error;
  return data;
}

export async function updateMealSessionStatus(
  entryDate: string,
  mealTiming: MealTiming,
  status: 'closed' | 'saved',
  reason?: string
) {
  const sb = requireSupabase();
  const { data: userData } = await sb.auth.getUser();
  const updatePayload: Record<string, unknown> = { status };
  if (status === 'closed') {
    updatePayload.closed_at = new Date().toISOString();
    updatePayload.closed_by = userData.user?.id ?? null;
  }
  const { data, error } = await sb
    .from('meal_sessions')
    .upsert(
      {
        entry_date: entryDate,
        meal_timing: mealTiming,
        ...updatePayload,
      },
      { onConflict: 'entry_date,meal_timing' }
    )
    .select()
    .single();
  if (error) throw error;

  await sb
    .from('daily_entries')
    .update({ status })
    .eq('entry_date', entryDate)
    .eq('meal_timing', mealTiming)
    .neq('status', 'cancelled');

  return data;
}

// ---------------- HOLIDAYS ----------------
export async function fetchHolidays(startDate?: string, endDate?: string): Promise<Holiday[]> {
  const sb = requireSupabase();
  let query = sb.from('holidays').select('*').order('holiday_date', { ascending: false });
  if (startDate) query = query.gte('holiday_date', startDate);
  if (endDate) query = query.lte('holiday_date', endDate);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export async function createBusinessHoliday(params: {
  holiday_date: string;
  holiday_type: HolidayType;
  reason: string;
  affected_customers_count: number;
}): Promise<Holiday> {
  const sb = requireSupabase();
  const { data: userData } = await sb.auth.getUser();
  const { data, error } = await sb
    .from('holidays')
    .insert({
      ...params,
      status: 'active',
      created_by: userData.user?.id ?? null,
    })
    .select()
    .single();
  if (error) throw error;

  // Cancel any non-finalized entries for this date/timing
  if (params.holiday_type === 'full_day') {
    await sb
      .from('daily_entries')
      .update({ status: 'cancelled', total_amount: 0 })
      .eq('entry_date', params.holiday_date);
  } else {
    await sb
      .from('daily_entries')
      .update({ status: 'cancelled', total_amount: 0 })
      .eq('entry_date', params.holiday_date)
      .eq('meal_timing', params.holiday_type);
  }

  return data;
}

export async function cancelBusinessHoliday(holidayId: string, reason: string): Promise<number> {
  const sb = requireSupabase();
  const { data: userData } = await sb.auth.getUser();

  const { data: holiday, error: fetchErr } = await sb
    .from('holidays')
    .select('id, holiday_date, holiday_type')
    .eq('id', holidayId)
    .single();
  if (fetchErr) throw fetchErr;

  const { error } = await sb
    .from('holidays')
    .update({
      status: 'cancelled',
      cancelled_by: userData.user?.id ?? null,
      cancelled_at: new Date().toISOString(),
      cancellation_reason: reason,
    })
    .eq('id', holidayId);
  if (error) throw error;

  // Check if any other active holiday still covers this date
  const { data: remainingHolidays } = await sb
    .from('holidays')
    .select('holiday_type')
    .eq('holiday_date', holiday.holiday_date)
    .eq('status', 'active');

  const blockedTimings = new Set<string>();
  for (const rem of remainingHolidays ?? []) {
    if (rem.holiday_type === 'full_day') {
      blockedTimings.add('breakfast');
      blockedTimings.add('lunch');
      blockedTimings.add('dinner');
    } else {
      blockedTimings.add(rem.holiday_type);
    }
  }

  const candidateTimings: MealTiming[] =
    holiday.holiday_type === 'full_day'
      ? ['breakfast', 'lunch', 'dinner']
      : [holiday.holiday_type as MealTiming];

  const timingsToRestore = candidateTimings.filter((t) => !blockedTimings.has(t));
  if (timingsToRestore.length === 0) return 0;

  // Restore cancelled daily_entries for unblocked timings by recalculating total_amount from daily_entry_items
  const [{ data: cancelledEntries, error: entriesErr }, { data: sessions }] = await Promise.all([
    sb
      .from('daily_entries')
      .select('id, meal_timing, daily_entry_items(quantity, line_total)')
      .eq('entry_date', holiday.holiday_date)
      .eq('status', 'cancelled')
      .in('meal_timing', timingsToRestore),
    sb
      .from('meal_sessions')
      .select('meal_timing, status')
      .eq('entry_date', holiday.holiday_date)
      .in('meal_timing', timingsToRestore),
  ]);
  if (entriesErr) throw entriesErr;

  const sessionStatusMap = new Map<string, string>();
  for (const s of sessions ?? []) {
    sessionStatusMap.set(s.meal_timing, s.status);
  }

  let restoredCount = 0;
  for (const entry of cancelledEntries ?? []) {
    const items = (entry.daily_entry_items ?? []) as Array<{ quantity: number; line_total: number }>;
    const hasPositiveQty = items.some((it) => Number(it.quantity) > 0);
    if (!hasPositiveQty) continue;

    const restoredTotal = roundMoney(
      items.reduce((sum, it) => sum + Number(it.line_total || 0), 0)
    );
    const restoredStatus =
      sessionStatusMap.get(entry.meal_timing) === 'closed' ? 'closed' : 'saved';

    const { error: updErr } = await sb
      .from('daily_entries')
      .update({
        status: restoredStatus,
        total_amount: restoredTotal,
      })
      .eq('id', entry.id);
    if (updErr) throw updErr;
    restoredCount += 1;
  }

  return restoredCount;
}

export async function fetchCustomerHolidays(): Promise<CustomerHoliday[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('customer_holidays')
    .select('*, customers(*)')
    .order('start_date', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function createCustomerHoliday(params: {
  customer_id: string;
  start_date: string;
  end_date: string;
  meal_timing: 'all' | MealTiming;
  reason?: string;
}): Promise<CustomerHoliday> {
  const sb = requireSupabase();
  const { data: userData } = await sb.auth.getUser();
  const { data, error } = await sb
    .from('customer_holidays')
    .insert({
      ...params,
      status: 'active',
      created_by: userData.user?.id ?? null,
    })
    .select('*, customers(*)')
    .single();
  if (error) throw error;
  return data;
}

export async function cancelCustomerHoliday(id: string, reason: string): Promise<void> {
  const sb = requireSupabase();
  const { data: userData } = await sb.auth.getUser();
  const { error } = await sb
    .from('customer_holidays')
    .update({
      status: 'cancelled',
      cancelled_by: userData.user?.id ?? null,
      cancelled_at: new Date().toISOString(),
      cancellation_reason: reason,
    })
    .eq('id', id);
  if (error) throw error;
}

// ---------------- MONTHLY BILLING ----------------
export async function fetchMonthlyInvoices(year?: number, month?: number): Promise<MonthlyInvoice[]> {
  const sb = requireSupabase();
  let query = sb
    .from('monthly_invoices')
    .select('*, customers(*), invoice_items(*)')
    .neq('status', 'revised')
    .order('generated_at', { ascending: false });
  if (year) query = query.eq('billing_year', year);
  if (month) query = query.eq('billing_month', month);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

/**
 * Reconciles all non-revised monthly invoices for a customer in chronological order (FIFO):
 * - Previous unpaid month balances are settled first, then current month, and any excess
 *   payment is carried as advance credit (negative remaining_balance on the latest invoice,
 *   automatically applied to future months).
 */
export async function syncCustomerInvoicesAndCredits(customerId: string): Promise<void> {
  const sb = requireSupabase();

  const [{ data: invoices, error: invErr }, { data: payments, error: payErr }] = await Promise.all([
    sb
      .from('monthly_invoices')
      .select('id, billing_year, billing_month, current_charges, adjustments')
      .eq('customer_id', customerId)
      .neq('status', 'revised')
      .order('billing_year', { ascending: true })
      .order('billing_month', { ascending: true }),
    sb
      .from('payments')
      .select('id, amount, payment_date, created_at')
      .eq('customer_id', customerId)
      .eq('status', 'completed')
      .order('payment_date', { ascending: true })
      .order('created_at', { ascending: true }),
  ]);

  if (invErr) throw invErr;
  if (payErr) throw payErr;
  if (!invoices || invoices.length === 0) return;

  // Rebuild payment_allocations for this customer's invoices
  const invoiceIds = invoices.map((i) => i.id);
  await sb.from('payment_allocations').delete().in('invoice_id', invoiceIds);

  let pool = roundMoney(
    (payments ?? []).reduce((sum, p) => sum + Number(p.amount || 0), 0)
  );
  let prevRemaining = 0;

  const paymentQueue = (payments ?? []).map((p) => ({
    id: p.id,
    left: Number(p.amount || 0),
  }));

  for (let idx = 0; idx < invoices.length; idx++) {
    const inv = invoices[idx];
    const isLast = idx === invoices.length - 1;
    const prevBalance = roundMoney(prevRemaining);
    const charges = roundMoney(Number(inv.current_charges || 0));
    const adjustments = roundMoney(Number(inv.adjustments || 0));
    const amountDue = roundMoney(prevBalance + charges + adjustments);

    let allocated = 0;
    if (isLast) {
      allocated = roundMoney(pool);
      pool = 0;
    } else if (amountDue > 0 && pool > 0) {
      allocated = roundMoney(Math.min(pool, amountDue));
      pool = roundMoney(pool - allocated);
    }

    const remaining = roundMoney(amountDue - allocated);
    const status =
      remaining <= 0 ? 'paid' : allocated > 0 ? 'partially_paid' : 'finalized';

    await sb
      .from('monthly_invoices')
      .update({
        previous_balance: prevBalance,
        payments_allocated: allocated,
        remaining_balance: remaining,
        status,
      })
      .eq('id', inv.id);

    // Record FIFO payment_allocations rows
    let toRecord = allocated;
    for (const pq of paymentQueue) {
      if (toRecord <= 0) break;
      if (pq.left <= 0) continue;
      const take = roundMoney(Math.min(pq.left, toRecord));
      if (take > 0) {
        await sb.from('payment_allocations').insert({
          payment_id: pq.id,
          invoice_id: inv.id,
          allocated_amount: take,
        });
        pq.left = roundMoney(pq.left - take);
        toRecord = roundMoney(toRecord - take);
      }
    }

    prevRemaining = remaining;
  }
}

export async function generateMonthlyInvoiceForCustomer(params: {
  customerId: string;
  year: number;
  month: number; // 1..12
}): Promise<{ invoice: MonthlyInvoice | null; mode: 'created' | 'updated' | 'skipped' }> {
  const sb = requireSupabase();
  const periodStart = `${params.year}-${String(params.month).padStart(2, '0')}-01`;
  const lastDay = new Date(params.year, params.month, 0).getDate();
  const periodEnd = `${params.year}-${String(params.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  // Check if an active invoice already exists for this customer & billing month
  const { data: existingInv } = await sb
    .from('monthly_invoices')
    .select('id, payments_allocated, adjustments')
    .eq('customer_id', params.customerId)
    .eq('billing_year', params.year)
    .eq('billing_month', params.month)
    .neq('status', 'revised')
    .maybeSingle();

  // Fetch saved daily entries for this customer & period
  const { data: entries, error: entriesErr } = await sb
    .from('daily_entries')
    .select('*, daily_entry_items(*)')
    .eq('customer_id', params.customerId)
    .gte('entry_date', periodStart)
    .lte('entry_date', periodEnd)
    .in('status', ['saved', 'closed']);

  if (entriesErr) throw entriesErr;

  // Check if customer has any prior unpaid balance, advance credit, or unallocated payments
  const [{ data: latestPriorInvoice }, { data: completedPayments }] = await Promise.all([
    sb
      .from('monthly_invoices')
      .select('remaining_balance')
      .eq('customer_id', params.customerId)
      .neq('status', 'revised')
      .lt('period_end', periodStart)
      .order('period_end', { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb
      .from('payments')
      .select('amount')
      .eq('customer_id', params.customerId)
      .eq('status', 'completed'),
  ]);

  const previousBalance = Number(latestPriorInvoice?.remaining_balance || 0);
  const hasAnyPayments = (completedPayments ?? []).length > 0;

  if (!existingInv && (entries ?? []).length === 0 && previousBalance === 0 && !hasAnyPayments) {
    return { invoice: null, mode: 'skipped' };
  }

  const paidAllocated = Number(existingInv?.payments_allocated || 0);
  const adjustments = Number(existingInv?.adjustments || 0);

  const summary = calculateMonthlyInvoiceSummary({
    entries: entries ?? [],
    previousBalance,
    paymentsAllocated: paidAllocated,
    adjustments,
  });

  const nextStatus =
    summary.remainingBalance <= 0
      ? 'paid'
      : paidAllocated > 0
      ? 'partially_paid'
      : 'finalized';

  let invoice: MonthlyInvoice;
  if (existingInv) {
    const { data: updatedInv, error: updErr } = await sb
      .from('monthly_invoices')
      .update({
        breakfast_total: summary.breakfastTotal,
        lunch_total: summary.lunchTotal,
        dinner_total: summary.dinnerTotal,
        current_charges: summary.currentCharges,
        previous_balance: summary.previousBalance,
        remaining_balance: summary.remainingBalance,
        status: nextStatus,
      })
      .eq('id', existingInv.id)
      .select('*, customers(*)')
      .single();
    if (updErr) throw updErr;
    invoice = updatedInv;
  } else {
    const { data: userData } = await sb.auth.getUser();
    const { data: createdInv, error: invErr } = await sb
      .from('monthly_invoices')
      .insert({
        customer_id: params.customerId,
        billing_year: params.year,
        billing_month: params.month,
        period_start: periodStart,
        period_end: periodEnd,
        breakfast_total: summary.breakfastTotal,
        lunch_total: summary.lunchTotal,
        dinner_total: summary.dinnerTotal,
        special_total: 0,
        current_charges: summary.currentCharges,
        previous_balance: summary.previousBalance,
        adjustments: 0,
        payments_allocated: 0,
        remaining_balance: summary.remainingBalance,
        status: nextStatus,
        generated_by: userData.user?.id ?? null,
      })
      .select('*, customers(*)')
      .single();
    if (invErr) throw invErr;
    invoice = createdInv;
  }

  // Reconcile all invoices & advance credits FIFO across months
  await syncCustomerInvoicesAndCredits(params.customerId);

  // Aggregate items by food_item_id + unit_price_snapshot + meal_timing
  const itemMap = new Map<
    string,
    { food_item_id: string; food_name: string; meal_timing: string; quantity: number; unit_price: number; amount: number }
  >();

  for (const entry of entries ?? []) {
    for (const item of entry.daily_entry_items ?? []) {
      const key = `${item.food_item_id}__${entry.meal_timing}__${item.unit_price_snapshot}`;
      const existing = itemMap.get(key);
      if (existing) {
        existing.quantity = roundMoney(existing.quantity + Number(item.quantity));
        existing.amount = roundMoney(existing.amount + Number(item.line_total));
      } else {
        itemMap.set(key, {
          food_item_id: item.food_item_id,
          food_name: item.food_name_snapshot,
          meal_timing: entry.meal_timing,
          quantity: Number(item.quantity),
          unit_price: Number(item.unit_price_snapshot),
          amount: Number(item.line_total),
        });
      }
    }
  }

  const invoiceItems = Array.from(itemMap.values()).map((it) => ({
    invoice_id: invoice.id,
    ...it,
  }));

  if (existingInv) {
    await sb.from('invoice_items').delete().eq('invoice_id', invoice.id);
  }

  if (invoiceItems.length > 0) {
    const { error: itemsErr } = await sb.from('invoice_items').insert(invoiceItems);
    if (itemsErr) throw itemsErr;
  }

  // Fetch the freshly synced invoice so returned balances/status reflect FIFO reconciliation
  const { data: syncedInv } = await sb
    .from('monthly_invoices')
    .select('*, customers(*)')
    .eq('id', invoice.id)
    .single();

  return {
    invoice: { ...(syncedInv || invoice), invoice_items: invoiceItems as MonthlyInvoice['invoice_items'] },
    mode: existingInv ? 'updated' : 'created',
  };
}

// ---------------- PAYMENTS ----------------
export async function fetchPayments(): Promise<Payment[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('payments')
    .select('*, customers(*)')
    .order('payment_date', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function recordCustomerPayment(params: {
  customer_id: string;
  payment_date: string;
  amount: number;
  payment_method: PaymentMethod;
  transaction_ref?: string;
  idempotency_key: string;
  is_advance: boolean;
  invoice_id?: string;
  notes?: string;
}): Promise<Payment> {
  const sb = requireSupabase();
  const { data: userData } = await sb.auth.getUser();

  const { data: payment, error } = await sb
    .from('payments')
    .insert({
      customer_id: params.customer_id,
      payment_date: params.payment_date,
      amount: params.amount,
      payment_method: params.payment_method,
      transaction_ref: params.transaction_ref || null,
      idempotency_key: params.idempotency_key,
      is_advance: params.is_advance,
      notes: params.notes || null,
      created_by: userData.user?.id ?? null,
    })
    .select('*, customers(*)')
    .single();
  if (error) throw error;

  // Automatically allocate FIFO across previous unpaid months first, then current month, then advance credit
  await syncCustomerInvoicesAndCredits(params.customer_id);

  return payment;
}

export async function updateCustomerPayment(
  paymentId: string,
  customerId: string,
  payload: {
    amount: number;
    payment_date: string;
    payment_method: PaymentMethod;
    transaction_ref?: string | null;
    notes?: string | null;
  }
): Promise<Payment> {
  if (!Number.isFinite(payload.amount) || payload.amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('payments')
    .update({
      amount: payload.amount,
      payment_date: payload.payment_date,
      payment_method: payload.payment_method,
      transaction_ref: payload.transaction_ref || null,
      notes: payload.notes || null,
    })
    .eq('id', paymentId)
    .select('*, customers(*)')
    .single();
  if (error) throw error;

  await syncCustomerInvoicesAndCredits(customerId);

  return data;
}

export async function reversePayment(payment: Payment, _reason: string): Promise<void> {
  const sb = requireSupabase();

  await sb.from('payment_allocations').delete().eq('payment_id', payment.id);

  const { error } = await sb.from('payments').delete().eq('id', payment.id);
  if (error) throw error;

  await syncCustomerInvoicesAndCredits(payment.customer_id);
}

// ---------------- EXPENSES ----------------
export async function fetchExpenseCategories(): Promise<ExpenseCategory[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('expense_categories')
    .select('*')
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function createExpenseCategory(name: string): Promise<ExpenseCategory> {
  const sb = requireSupabase();
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const { data, error } = await sb
    .from('expense_categories')
    .insert({ name, slug, is_system: false, sort_order: 99 })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function fetchExpenses(): Promise<Expense[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('expenses')
    .select('*, expense_categories(*)')
    .order('expense_date', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function uploadReceiptFile(file: File): Promise<string> {
  const sb = requireSupabase();
  const ext = file.name.split('.').pop() || 'jpg';
  const path = `expense-receipts/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { error } = await sb.storage.from('receipts').upload(path, file);
  if (error) throw error;
  const { data } = sb.storage.from('receipts').getPublicUrl(path);
  return data.publicUrl;
}

export async function saveExpense(
  payload: {
    title: string;
    category_id: string;
    amount: number;
    expense_date: string;
    payment_method: PaymentMethod;
    vendor_name?: string | null;
    description?: string | null;
    receipt_url?: string | null;
  },
  id?: string
): Promise<Expense> {
  const sb = requireSupabase();
  if (id) {
    const { data, error } = await sb
      .from('expenses')
      .update(payload)
      .eq('id', id)
      .select('*, expense_categories(*)')
      .single();
    if (error) throw error;
    return data;
  } else {
    const { data: userData } = await sb.auth.getUser();
    const { data, error } = await sb
      .from('expenses')
      .insert({ ...payload, created_by: userData.user?.id ?? null })
      .select('*, expense_categories(*)')
      .single();
    if (error) throw error;
    return data;
  }
}

export async function reverseExpense(expenseId: string, _reason: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('expenses').delete().eq('id', expenseId);
  if (error) throw error;
}

// ---------------- SETTINGS ----------------
export async function fetchBusinessSettings(): Promise<BusinessSettings | null> {
  const sb = requireSupabase();
  const { data, error } = await sb.from('business_settings').select('*').limit(1).maybeSingle();
  if (error) throw error;
  return data;
}

export async function updateBusinessSettings(
  id: string | undefined,
  payload: Partial<BusinessSettings>
): Promise<BusinessSettings> {
  const sb = requireSupabase();
  if (id) {
    const { data, error } = await sb
      .from('business_settings')
      .update(payload)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  } else {
    const { data, error } = await sb
      .from('business_settings')
      .insert(payload)
      .select()
      .single();
    if (error) throw error;
    return data;
  }
}
