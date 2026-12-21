import { requireSupabase } from '@/lib/supabase';
import type {
  AuditLog,
  BusinessSettings,
  Customer,
  CustomerHoliday,
  DailyEntry,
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

export async function logAudit(params: {
  entityType: string;
  entityId?: string | null;
  action: string;
  oldData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
  reason?: string;
}) {
  try {
    const sb = requireSupabase();
    const { data: userData } = await sb.auth.getUser();
    await sb.from('audit_logs').insert({
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      action: params.action,
      actor_id: userData.user?.id ?? null,
      actor_email: userData.user?.email ?? null,
      old_data: params.oldData ?? null,
      new_data: params.newData ?? null,
      reason: params.reason ?? null,
    });
  } catch (err) {
    console.warn('Audit log skipped:', err);
  }
}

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
    await logAudit({ entityType: 'customer', entityId: id, action: 'update', newData: sanitized as Record<string, unknown> });
    return data;
  } else {
    const { data: userData } = await sb.auth.getUser();
    const { data, error } = await sb
      .from('customers')
      .insert({ ...sanitized, created_by: userData.user?.id ?? null })
      .select()
      .single();
    if (error) throw error;
    await logAudit({ entityType: 'customer', entityId: data.id, action: 'create', newData: sanitized as Record<string, unknown> });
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
      .limit(200),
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
  await logAudit({
    entityType: 'customer',
    entityId: customer.id,
    action: nextStatus === 'inactive' ? 'deactivate' : 'reactivate',
    oldData: { status: customer.status },
    newData: { status: nextStatus },
  });
  return data;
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
    const { data, error } = await sb
      .from('food_items')
      .update(payload)
      .eq('id', existing.id)
      .select('*, food_categories(*)')
      .single();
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
    await logAudit({
      entityType: 'food_item',
      entityId: existing.id,
      action: 'update',
      oldData: { price: existing.price, is_available: existing.is_available },
      newData: payload as unknown as Record<string, unknown>,
    });
    return data;
  } else {
    const { data, error } = await sb
      .from('food_items')
      .insert(payload)
      .select('*, food_categories(*)')
      .single();
    if (error) throw error;
    await logAudit({
      entityType: 'food_item',
      entityId: data.id,
      action: 'create',
      newData: payload as unknown as Record<string, unknown>,
    });
    return data;
  }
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

  await logAudit({
    entityType: 'meal_session',
    entityId: data.id,
    action: status === 'closed' ? 'close_session' : 'reopen_session',
    reason,
    newData: { entryDate, mealTiming, status },
  });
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

  await logAudit({
    entityType: 'holiday',
    entityId: data.id,
    action: 'create_holiday',
    newData: params as unknown as Record<string, unknown>,
    reason: params.reason,
  });
  return data;
}

export async function cancelBusinessHoliday(holidayId: string, reason: string): Promise<void> {
  const sb = requireSupabase();
  const { data: userData } = await sb.auth.getUser();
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
  await logAudit({
    entityType: 'holiday',
    entityId: holidayId,
    action: 'cancel_holiday',
    reason,
  });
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
  await logAudit({
    entityType: 'customer_holiday',
    entityId: data.id,
    action: 'create',
    newData: params as unknown as Record<string, unknown>,
  });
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
  await logAudit({
    entityType: 'customer_holiday',
    entityId: id,
    action: 'cancel',
    reason,
  });
}

// ---------------- MONTHLY BILLING ----------------
export async function fetchMonthlyInvoices(year?: number, month?: number): Promise<MonthlyInvoice[]> {
  const sb = requireSupabase();
  let query = sb
    .from('monthly_invoices')
    .select('*, customers(*), invoice_items(*)')
    .order('generated_at', { ascending: false });
  if (year) query = query.eq('billing_year', year);
  if (month) query = query.eq('billing_month', month);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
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

  // Previous outstanding balance from the most recent prior active invoice
  // (avoids double-counting balances already carried forward across multiple prior months)
  const { data: latestPriorInvoice } = await sb
    .from('monthly_invoices')
    .select('remaining_balance')
    .eq('customer_id', params.customerId)
    .neq('status', 'revised')
    .lt('period_end', periodStart)
    .order('period_end', { ascending: false })
    .limit(1)
    .maybeSingle();

  const previousBalance = Number(latestPriorInvoice?.remaining_balance || 0);

  if (!existingInv && (entries ?? []).length === 0 && previousBalance <= 0) {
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

  await logAudit({
    entityType: 'monthly_invoice',
    entityId: invoice.id,
    action: existingInv ? 'recalculate' : 'generate',
    newData: { invoice_number: invoice.invoice_number, current_charges: summary.currentCharges },
  });

  return {
    invoice: { ...invoice, invoice_items: invoiceItems as MonthlyInvoice['invoice_items'] },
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

  if (params.invoice_id) {
    const { data: inv } = await sb
      .from('monthly_invoices')
      .select('id, payments_allocated, remaining_balance')
      .eq('id', params.invoice_id)
      .single();

    if (inv) {
      const allocAmount = Math.min(params.amount, Number(inv.remaining_balance));
      if (allocAmount > 0) {
        await sb.from('payment_allocations').insert({
          payment_id: payment.id,
          invoice_id: inv.id,
          allocated_amount: allocAmount,
        });
        const newPaid = roundMoney(Number(inv.payments_allocated) + allocAmount);
        const newRemaining = roundMoney(Number(inv.remaining_balance) - allocAmount);
        await sb
          .from('monthly_invoices')
          .update({
            payments_allocated: newPaid,
            remaining_balance: newRemaining,
            status: newRemaining <= 0 ? 'paid' : 'partially_paid',
          })
          .eq('id', inv.id);
      }
    }
  }

  await logAudit({
    entityType: 'payment',
    entityId: payment.id,
    action: 'create',
    newData: { amount: params.amount, method: params.payment_method, receipt: payment.receipt_number },
  });
  return payment;
}

export async function reversePayment(payment: Payment, reason: string): Promise<void> {
  const sb = requireSupabase();

  // Roll back invoice allocations linked to this payment
  const { data: allocations } = await sb
    .from('payment_allocations')
    .select('*')
    .eq('payment_id', payment.id);

  for (const alloc of allocations ?? []) {
    const { data: inv } = await sb
      .from('monthly_invoices')
      .select('id, payments_allocated, remaining_balance')
      .eq('id', alloc.invoice_id)
      .maybeSingle();
    if (inv) {
      const allocAmt = Number(alloc.allocated_amount || 0);
      const newPaid = Math.max(0, roundMoney(Number(inv.payments_allocated) - allocAmt));
      const newRemaining = roundMoney(Number(inv.remaining_balance) + allocAmt);
      await sb
        .from('monthly_invoices')
        .update({
          payments_allocated: newPaid,
          remaining_balance: newRemaining,
          status: newRemaining <= 0 ? 'paid' : newPaid > 0 ? 'partially_paid' : 'finalized',
        })
        .eq('id', inv.id);
    }
  }

  if ((allocations ?? []).length > 0) {
    await sb.from('payment_allocations').delete().eq('payment_id', payment.id);
  }

  const { error } = await sb
    .from('payments')
    .update({ status: 'reversed', notes: `${payment.notes || ''} [Reversed: ${reason}]`.trim() })
    .eq('id', payment.id);
  if (error) throw error;
  await logAudit({
    entityType: 'payment',
    entityId: payment.id,
    action: 'reverse',
    oldData: { amount: payment.amount, status: payment.status },
    reason,
  });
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
    await logAudit({ entityType: 'expense', entityId: id, action: 'update', newData: payload as Record<string, unknown> });
    return data;
  } else {
    const { data: userData } = await sb.auth.getUser();
    const { data, error } = await sb
      .from('expenses')
      .insert({ ...payload, created_by: userData.user?.id ?? null })
      .select('*, expense_categories(*)')
      .single();
    if (error) throw error;
    await logAudit({ entityType: 'expense', entityId: data.id, action: 'create', newData: payload as Record<string, unknown> });
    return data;
  }
}

export async function reverseExpense(expenseId: string, reason: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('expenses').update({ status: 'reversed' }).eq('id', expenseId);
  if (error) throw error;
  await logAudit({ entityType: 'expense', entityId: expenseId, action: 'reverse', reason });
}

// ---------------- SETTINGS & AUDIT LOGS ----------------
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
    await logAudit({ entityType: 'business_settings', entityId: id, action: 'update', newData: payload as Record<string, unknown> });
    return data;
  } else {
    const { data, error } = await sb
      .from('business_settings')
      .insert(payload)
      .select()
      .single();
    if (error) throw error;
    await logAudit({ entityType: 'business_settings', entityId: data.id, action: 'create', newData: payload as Record<string, unknown> });
    return data;
  }
}

export async function fetchAuditLogs(limit = 50): Promise<AuditLog[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}
