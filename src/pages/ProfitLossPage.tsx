import React, { useEffect, useMemo, useState } from 'react';
import { format, startOfMonth, endOfMonth, startOfYear, endOfYear } from 'date-fns';
import { toast } from 'sonner';
import { Info, TrendingUp, Wallet } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { useAuth } from '@/contexts/AuthContext';
import { fetchDailyEntriesRange, fetchExpenses, fetchPayments } from '@/services/api';
import { calculateProfitAndLoss, formatCurrency, roundMoney } from '@/lib/calculations';
import type { DailyEntry, Expense, Payment } from '@/types/database';

export function ProfitLossPage() {
  const { isConfigured } = useAuth();
  const [period, setPeriod] = useState<'monthly' | 'yearly'>('monthly');
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);

  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);

  const { startDate, endDate } = useMemo(() => {
    if (period === 'yearly') {
      const d = new Date(selectedYear, 0, 1);
      return {
        startDate: format(startOfYear(d), 'yyyy-MM-dd'),
        endDate: format(endOfYear(d), 'yyyy-MM-dd'),
      };
    }
    const d = new Date(selectedYear, selectedMonth - 1, 1);
    return {
      startDate: format(startOfMonth(d), 'yyyy-MM-dd'),
      endDate: format(endOfMonth(d), 'yyyy-MM-dd'),
    };
  }, [period, selectedYear, selectedMonth]);

  useEffect(() => {
    if (!isConfigured) return;
    Promise.all([
      fetchDailyEntriesRange(startDate, endDate),
      fetchExpenses(),
      fetchPayments(),
    ])
      .then(([e, ex, p]) => {
        setEntries(e);
        setExpenses(ex);
        setPayments(p);
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Failed to load P&L data');
      });
  }, [isConfigured, startDate, endDate]);

  const recognizedRevenue = useMemo(
    () => entries.reduce((s, e) => s + Number(e.total_amount), 0),
    [entries]
  );

  const totalExpenses = useMemo(
    () =>
      expenses
        .filter((ex) => ex.status === 'active' && ex.expense_date >= startDate && ex.expense_date <= endDate)
        .reduce((s, ex) => s + Number(ex.amount), 0),
    [expenses, startDate, endDate]
  );

  const totalCollected = useMemo(
    () =>
      payments
        .filter((p) => p.status === 'completed' && p.payment_date >= startDate && p.payment_date <= endDate)
        .reduce((s, p) => s + Number(p.amount), 0),
    [payments, startDate, endDate]
  );

  const pnl = useMemo(
    () =>
      calculateProfitAndLoss({
        recognizedRevenue,
        totalCollected,
        totalExpenses,
      }),
    [recognizedRevenue, totalCollected, totalExpenses]
  );

  const categoryExpenses = useMemo(() => {
    const map = new Map<string, number>();
    for (const ex of expenses) {
      if (ex.status !== 'active' || ex.expense_date < startDate || ex.expense_date > endDate) continue;
      const name = ex.expense_categories?.name || 'Other';
      map.set(name, roundMoney((map.get(name) || 0) + Number(ex.amount)));
    }
    return Array.from(map.entries()).map(([name, amount]) => ({ name, amount }));
  }, [expenses, startDate, endDate]);

  const comparisonChart = [
    {
      name: 'Accrual Basis',
      Revenue: pnl.recognizedRevenue,
      Expenses: pnl.totalExpenses,
      Profit: pnl.operatingProfit,
    },
    {
      name: 'Cash Flow Basis',
      Revenue: pnl.totalCollected,
      Expenses: pnl.totalExpenses,
      Profit: pnl.netCashFlow,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest">Profit & Loss Statement</h1>
          <p className="text-sm text-ink-muted">
            Accrual Operating Profit vs Cash Flow Reporting ({startDate} to {endDate})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setPeriod('monthly')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
              period === 'monthly' ? 'bg-forest text-white' : 'border border-ivory-200 bg-white'
            }`}
          >
            Monthly
          </button>
          <button
            onClick={() => setPeriod('yearly')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
              period === 'yearly' ? 'bg-forest text-white' : 'border border-ivory-200 bg-white'
            }`}
          >
            Yearly
          </button>
          {period === 'monthly' && (
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              className="rounded-xl border border-ivory-200 bg-white px-3 py-2 text-xs font-medium"
            >
              {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                <option key={m} value={m}>
                  {format(new Date(2026, m - 1, 1), 'MMMM')}
                </option>
              ))}
            </select>
          )}
          <input
            type="number"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="w-20 rounded-xl border border-ivory-200 bg-white px-2.5 py-2 text-xs font-medium"
          />
        </div>
      </div>

      {/* Accounting Basis Notice */}
      <div className="flex items-start gap-3 rounded-2xl border border-gold/50 bg-gold-50 p-4 text-xs text-ink">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-terracotta" />
        <div>
          <strong>Accounting Basis & Estimated Profit Disclosure:</strong> Operating Profit is
          calculated on an <strong>Accrual Basis</strong> (Recognized Meal Revenue minus Recorded
          Operating Expenses), so unpaid customer invoices are still recognized as earned revenue.
          Cash Flow is reported separately as <strong>Money Collected minus Money Paid</strong>. If
          raw ingredient inventory is not tracked per meal, this figure represents{' '}
          <em>Estimated Operating Profit</em>.
        </div>
      </div>

      {/* Accrual vs Cash Cards */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-ivory-200 bg-white p-6 shadow-card">
          <div className="flex items-center gap-2 text-forest">
            <TrendingUp className="h-5 w-5" />
            <h2 className="font-serif text-lg font-bold">Accrual Operating P&L</h2>
          </div>
          <div className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-ink-muted">Total Meal Revenue (Earned)</span>
              <span className="font-semibold text-forest">{formatCurrency(pnl.recognizedRevenue)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Total Recorded Operating Expenses</span>
              <span className="font-semibold text-terracotta">-{formatCurrency(pnl.totalExpenses)}</span>
            </div>
            <div className="flex justify-between border-t border-ivory-200 pt-2.5 text-base font-bold">
              <span>Operating Profit ({pnl.profitMarginPercent}% margin)</span>
              <span className={pnl.operatingProfit >= 0 ? 'text-status-success' : 'text-status-error'}>
                {formatCurrency(pnl.operatingProfit)}
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-ivory-200 bg-white p-6 shadow-card">
          <div className="flex items-center gap-2 text-forest">
            <Wallet className="h-5 w-5" />
            <h2 className="font-serif text-lg font-bold">Cash Flow Statement</h2>
          </div>
          <div className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-ink-muted">Total Payments Collected</span>
              <span className="font-semibold text-status-success">{formatCurrency(pnl.totalCollected)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Total Cash Expenses Paid</span>
              <span className="font-semibold text-terracotta">-{formatCurrency(pnl.totalExpenses)}</span>
            </div>
            <div className="flex justify-between border-t border-ivory-200 pt-2.5 text-base font-bold">
              <span>Net Cash Flow ({pnl.collectionRatePercent}% collected)</span>
              <span className={pnl.netCashFlow >= 0 ? 'text-forest' : 'text-status-error'}>
                {formatCurrency(pnl.netCashFlow)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Chart + Expense Category Table */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
          <h3 className="mb-4 font-serif text-base font-semibold text-forest">Accrual vs Cash Flow</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFE6D5" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val: number) => formatCurrency(val)} />
                <Legend />
                <Bar dataKey="Revenue" fill="#174D38" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Expenses" fill="#6E382B" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Profit" fill="#D5A34D" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
          <h3 className="mb-4 font-serif text-base font-semibold text-forest">Category-wise Expenses</h3>
          {categoryExpenses.length === 0 ? (
            <p className="text-xs text-ink-muted">No expenses recorded in this period.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-ivory-200 text-ink-muted">
                <tr>
                  <th className="pb-2">Category</th>
                  <th className="pb-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-100">
                {categoryExpenses.map((c) => (
                  <tr key={c.name}>
                    <td className="py-2 font-medium">{c.name}</td>
                    <td className="py-2 text-right font-semibold text-terracotta">
                      {formatCurrency(c.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
