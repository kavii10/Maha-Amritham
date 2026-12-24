import type { DailyEntry, FoodItem, Holiday, HolidayType, MealTiming } from '@/types/database';

/**
 * Decimal-safe monetary helpers using integer paise (1 INR = 100 paise)
 * to eliminate IEEE-754 floating-point drift in financial calculations.
 */
export function toPaise(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

export function roundMoney(amount: number): number {
  return fromPaise(toPaise(amount));
}

export function addMoney(...amounts: number[]): number {
  const totalPaise = amounts.reduce((sum, val) => sum + toPaise(val), 0);
  return fromPaise(totalPaise);
}

export function subtractMoney(a: number, b: number): number {
  return fromPaise(toPaise(a) - toPaise(b));
}

export function formatCurrency(amount: number, symbol = '₹'): string {
  const safe = roundMoney(amount);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safe));
  return safe < 0 ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
}

export function calculateLineTotal(quantity: number, unitPrice: number): number {
  if (quantity < 0 || unitPrice < 0) {
    throw new Error('Quantity and unit price cannot be negative.');
  }
  const paise = Math.round(quantity * toPaise(unitPrice));
  return fromPaise(paise);
}

export function calculateCustomerMealTotal(
  items: Array<{ quantity: number; unitPrice: number }>
): number {
  const totalPaise = items.reduce((sum, item) => {
    if (item.quantity < 0 || item.unitPrice < 0) {
      throw new Error('Negative quantities or prices are not allowed.');
    }
    return sum + Math.round(item.quantity * toPaise(item.unitPrice));
  }, 0);
  return fromPaise(totalPaise);
}

export interface BulkMatrixTotals {
  customerTotals: Record<string, number>;
  foodTotals: Record<string, { quantity: number; amount: number }>;
  totalRevenue: number;
  customersWithEntries: number;
}

export function calculateBulkMatrixTotals(
  customerIds: string[],
  foodItems: Pick<FoodItem, 'id' | 'price'>[],
  quantities: Record<string, Record<string, number>>,
  priceOverrides?: Record<string, Record<string, number>>
): BulkMatrixTotals {
  const customerTotals: Record<string, number> = {};
  const foodTotals: Record<string, { quantity: number; amount: number }> = {};

  for (const food of foodItems) {
    foodTotals[food.id] = { quantity: 0, amount: 0 };
  }

  let totalRevenuePaise = 0;
  let customersWithEntries = 0;

  for (const customerId of customerIds) {
    const row = quantities[customerId] ?? {};
    let rowPaise = 0;
    let hasPositiveQty = false;

    for (const food of foodItems) {
      const qty = Number(row[food.id] ?? 0);
      if (qty < 0 || !Number.isFinite(qty)) {
        throw new Error('Quantity must be zero or a positive number.');
      }
      if (qty > 0) {
        hasPositiveQty = true;
      }
      const unitPrice = priceOverrides?.[customerId]?.[food.id] ?? food.price;
      const linePaise = Math.round(qty * toPaise(unitPrice));
      rowPaise += linePaise;
      foodTotals[food.id].quantity = roundMoney(foodTotals[food.id].quantity + qty);
      foodTotals[food.id].amount = fromPaise(toPaise(foodTotals[food.id].amount) + linePaise);
    }

    customerTotals[customerId] = fromPaise(rowPaise);
    totalRevenuePaise += rowPaise;
    if (hasPositiveQty) {
      customersWithEntries += 1;
    }
  }

  return {
    customerTotals,
    foodTotals,
    totalRevenue: fromPaise(totalRevenuePaise),
    customersWithEntries,
  };
}

export interface MonthlyInvoiceCalculationInput {
  entries: Pick<DailyEntry, 'meal_timing' | 'total_amount' | 'status'>[];
  previousBalance: number;
  paymentsAllocated: number;
  adjustments?: number;
}

export interface MonthlyInvoiceCalculationResult {
  breakfastTotal: number;
  lunchTotal: number;
  dinnerTotal: number;
  currentCharges: number;
  previousBalance: number;
  adjustments: number;
  paymentsAllocated: number;
  remainingBalance: number;
}

export function calculateMonthlyInvoiceSummary(
  input: MonthlyInvoiceCalculationInput
): MonthlyInvoiceCalculationResult {
  let breakfastPaise = 0;
  let lunchPaise = 0;
  let dinnerPaise = 0;

  for (const entry of input.entries) {
    if (entry.status === 'cancelled') continue;
    const amt = toPaise(entry.total_amount);
    if (entry.meal_timing === 'breakfast') breakfastPaise += amt;
    else if (entry.meal_timing === 'lunch') lunchPaise += amt;
    else if (entry.meal_timing === 'dinner') dinnerPaise += amt;
  }

  const currentChargesPaise = breakfastPaise + lunchPaise + dinnerPaise;
  const prevPaise = toPaise(input.previousBalance);
  const adjPaise = toPaise(input.adjustments ?? 0);
  const paidPaise = toPaise(input.paymentsAllocated);
  const remainingPaise = prevPaise + currentChargesPaise + adjPaise - paidPaise;

  return {
    breakfastTotal: fromPaise(breakfastPaise),
    lunchTotal: fromPaise(lunchPaise),
    dinnerTotal: fromPaise(dinnerPaise),
    currentCharges: fromPaise(currentChargesPaise),
    previousBalance: fromPaise(prevPaise),
    adjustments: fromPaise(adjPaise),
    paymentsAllocated: fromPaise(paidPaise),
    remainingBalance: fromPaise(remainingPaise),
  };
}

export interface ProfitAndLossSummary {
  recognizedRevenue: number;
  totalCollected: number;
  totalExpenses: number;
  operatingProfit: number; // Accrual: Recognized Revenue - Recognized Operating Expenses
  netCashFlow: number; // Cash: Money Collected - Money Paid
  collectionRatePercent: number;
  profitMarginPercent: number;
}

export function calculateProfitAndLoss(params: {
  recognizedRevenue: number;
  totalCollected: number;
  totalExpenses: number;
}): ProfitAndLossSummary {
  const revPaise = toPaise(params.recognizedRevenue);
  const colPaise = toPaise(params.totalCollected);
  const expPaise = toPaise(params.totalExpenses);

  const operatingProfit = fromPaise(revPaise - expPaise);
  const netCashFlow = fromPaise(colPaise - expPaise);
  const collectionRatePercent =
    revPaise > 0 ? Math.round((colPaise / revPaise) * 10000) / 100 : 0;
  const profitMarginPercent =
    revPaise > 0 ? Math.round(((revPaise - expPaise) / revPaise) * 10000) / 100 : 0;

  return {
    recognizedRevenue: fromPaise(revPaise),
    totalCollected: fromPaise(colPaise),
    totalExpenses: fromPaise(expPaise),
    operatingProfit,
    netCashFlow,
    collectionRatePercent,
    profitMarginPercent,
  };
}

export function validatePaymentAmount(
  amount: number,
  outstandingBalance: number,
  isAdvance: boolean
): { valid: boolean; error?: string } {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { valid: false, error: 'Payment amount must be greater than zero.' };
  }
  if (!isAdvance && toPaise(amount) > toPaise(outstandingBalance)) {
    return {
      valid: false,
      error: `Payment (${formatCurrency(amount)}) exceeds outstanding balance (${formatCurrency(outstandingBalance)}). Enable "Record as Advance" if intentional.`,
    };
  }
  return { valid: true };
}

export function checkHolidayConflict(
  existingHolidays: Holiday[],
  targetDate: string,
  targetType: HolidayType
): { hasConflict: boolean; message?: string } {
  const activeForDate = existingHolidays.filter(
    (h) => h.holiday_date === targetDate && h.status === 'active'
  );
  if (activeForDate.some((h) => h.holiday_type === 'full_day')) {
    return {
      hasConflict: true,
      message: `${targetDate} is already marked as a Full-Day Business Holiday.`,
    };
  }
  if (targetType === 'full_day' && activeForDate.length > 0) {
    return {
      hasConflict: true,
      message: `${targetDate} already has meal-specific holidays. Cancel them before marking a full-day holiday.`,
    };
  }
  if (activeForDate.some((h) => h.holiday_type === targetType)) {
    return {
      hasConflict: true,
      message: `${targetType} on ${targetDate} is already marked as a holiday.`,
    };
  }
  return { hasConflict: false };
}

export function isMealHolidayForBusiness(
  holidays: Holiday[],
  date: string,
  timing: MealTiming
): boolean {
  return holidays.some(
    (h) =>
      h.holiday_date === date &&
      h.status === 'active' &&
      (h.holiday_type === 'full_day' || h.holiday_type === timing)
  );
}

/**
 * Since each month's active invoice already carries forward `previous_balance`
 * into `remaining_balance` via FIFO reconciliation, a customer's true cumulative
 * balance (positive = due, negative = advance credit) is the `remaining_balance`
 * of their latest non-revised invoice.
 */
export function getLatestInvoicesByCustomer<
  T extends {
    customer_id: string;
    billing_year: number;
    billing_month: number;
    status: string;
    remaining_balance: number;
  }
>(invoices: T[]): T[] {
  const latestMap = new Map<string, T>();
  for (const inv of invoices) {
    if (inv.status === 'revised') continue;
    const prev = latestMap.get(inv.customer_id);
    if (
      !prev ||
      inv.billing_year > prev.billing_year ||
      (inv.billing_year === prev.billing_year && inv.billing_month > prev.billing_month)
    ) {
      latestMap.set(inv.customer_id, inv);
    }
  }
  return Array.from(latestMap.values());
}
