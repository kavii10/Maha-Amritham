import { describe, it, expect } from 'vitest';
import {
  calculateLineTotal,
  calculateCustomerMealTotal,
  calculateBulkMatrixTotals,
  calculateMonthlyInvoiceSummary,
  calculateProfitAndLoss,
  validatePaymentAmount,
  checkHolidayConflict,
  getLatestInvoicesByCustomer,
} from './calculations';

describe('Maha Amritham Centralized Calculations', () => {
  it('computes decimal-safe line totals and rejects negative values', () => {
    expect(calculateLineTotal(2, 40)).toBe(80);
    expect(calculateLineTotal(3, 50.25)).toBe(150.75);
    expect(() => calculateLineTotal(-1, 40)).toThrow();
    expect(() => calculateLineTotal(1, -10)).toThrow();
  });

  it('calculates customer meal total accurately (Idly 2x40 + Pongal 3x50 = 230)', () => {
    const total = calculateCustomerMealTotal([
      { quantity: 2, unitPrice: 40 },
      { quantity: 3, unitPrice: 50 },
    ]);
    expect(total).toBe(230);
  });

  it('computes bulk matrix totals across customers and food items', () => {
    const foods = [
      { id: 'idly', price: 40 },
      { id: 'pongal', price: 50 },
      { id: 'dosa', price: 35 },
    ];
    const quantities = {
      custA: { idly: 2, pongal: 3, dosa: 0 },
      custB: { idly: 1, pongal: 0, dosa: 2 },
    };
    const result = calculateBulkMatrixTotals(['custA', 'custB', 'custC'], foods, quantities);
    expect(result.customerTotals.custA).toBe(230);
    expect(result.customerTotals.custB).toBe(110);
    expect(result.customerTotals.custC).toBe(0);
    expect(result.foodTotals.idly).toEqual({ quantity: 3, amount: 120 });
    expect(result.totalRevenue).toBe(340);
    expect(result.customersWithEntries).toBe(2);
  });

  it('computes monthly invoice remaining balance from saved entries, previous balance, and payments', () => {
    const summary = calculateMonthlyInvoiceSummary({
      entries: [
        { meal_timing: 'breakfast', total_amount: 4000, status: 'saved' },
        { meal_timing: 'lunch', total_amount: 5000, status: 'saved' },
        { meal_timing: 'dinner', total_amount: 3500, status: 'saved' },
        { meal_timing: 'breakfast', total_amount: 999, status: 'cancelled' },
      ],
      previousBalance: 500,
      paymentsAllocated: 10000,
    });
    expect(summary.currentCharges).toBe(12500);
    expect(summary.remainingBalance).toBe(3000);
  });

  it('distinguishes accrual operating profit from cash flow', () => {
    const pnl = calculateProfitAndLoss({
      recognizedRevenue: 12500,
      totalCollected: 10000,
      totalExpenses: 7000,
    });
    expect(pnl.operatingProfit).toBe(5500);
    expect(pnl.netCashFlow).toBe(3000);
    expect(pnl.collectionRatePercent).toBe(80);
  });

  it('validates payment against outstanding balance unless marked as advance', () => {
    expect(validatePaymentAmount(3500, 3000, false).valid).toBe(false);
    expect(validatePaymentAmount(3500, 3000, true).valid).toBe(true);
    expect(validatePaymentAmount(0, 3000, false).valid).toBe(false);
  });

  it('detects holiday conflicts between full-day and meal-specific holidays', () => {
    const holidays = [
      {
        id: '1',
        holiday_date: '2026-12-10',
        holiday_type: 'breakfast' as const,
        reason: 'Festival',
        status: 'active' as const,
        affected_customers_count: 10,
        created_by: null,
        cancelled_by: null,
        cancelled_at: null,
        cancellation_reason: null,
        created_at: '',
        updated_at: '',
      },
    ];
    expect(checkHolidayConflict(holidays, '2026-12-10', 'full_day').hasConflict).toBe(true);
    expect(checkHolidayConflict(holidays, '2026-12-10', 'lunch').hasConflict).toBe(false);
  });

  it('picks only the latest non-revised invoice per customer to avoid double-counting carried balances', () => {
    const latest = getLatestInvoicesByCustomer([
      { customer_id: 'c1', billing_year: 2026, billing_month: 11, status: 'finalized', remaining_balance: 500 },
      { customer_id: 'c1', billing_year: 2026, billing_month: 12, status: 'finalized', remaining_balance: 800 },
      { customer_id: 'c2', billing_year: 2026, billing_month: 12, status: 'paid', remaining_balance: -200 },
      { customer_id: 'c2', billing_year: 2027, billing_month: 1, status: 'revised', remaining_balance: 999 },
    ]);
    expect(latest).toHaveLength(2);
    const c1 = latest.find((i) => i.customer_id === 'c1');
    const c2 = latest.find((i) => i.customer_id === 'c2');
    expect(c1?.remaining_balance).toBe(800);
    expect(c2?.remaining_balance).toBe(-200);
  });
});
