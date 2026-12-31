import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  addDays,
  addMonths,
  addWeeks,
  endOfMonth,
  endOfWeek,
  format,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
} from 'date-fns';
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchDailyEntriesRange,
  fetchExpenses,
  fetchPayments,
} from '@/services/api';
import { calculateProfitAndLoss, formatCurrency, roundMoney } from '@/lib/calculations';
import type { DailyEntry, Expense, Payment } from '@/types/database';

type DateRangePreset = 'today' | 'week' | 'month' | 'custom';

const CHART_COLORS = ['#174D38', '#D5A34D', '#6E382B', '#31845A', '#4A7C59', '#9B6A6C'];

export function AnalyticsPage() {
  const { isConfigured } = useAuth();
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  const [preset, setPreset] = useState<DateRangePreset>('month');
  const [periodOffset, setPeriodOffset] = useState(0);
  const [dailyOffset, setDailyOffset] = useState(0);
  const [monthlyOffset, setMonthlyOffset] = useState(0);
  const [customStart, setCustomStart] = useState(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [customEnd, setCustomEnd] = useState(todayStr);

  const [loading, setLoading] = useState(false);
  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);

  const dragStartX = useRef<number | null>(null);

  const { rangeStart, rangeEnd, periodLabel } = useMemo(() => {
    const now = new Date();
    if (preset === 'today') {
      const target = addDays(now, periodOffset);
      const d = format(target, 'yyyy-MM-dd');
      return { rangeStart: d, rangeEnd: d, periodLabel: format(target, 'dd MMM yyyy') };
    }
    if (preset === 'week') {
      const target = addWeeks(now, periodOffset);
      const start = startOfWeek(target, { weekStartsOn: 1 });
      const end = endOfWeek(target, { weekStartsOn: 1 });
      return {
        rangeStart: format(start, 'yyyy-MM-dd'),
        rangeEnd: format(end, 'yyyy-MM-dd'),
        periodLabel: `${format(start, 'dd MMM')} – ${format(end, 'dd MMM yyyy')}`,
      };
    }
    if (preset === 'month') {
      const target = addMonths(now, periodOffset);
      const start = startOfMonth(target);
      const end = endOfMonth(target);
      return {
        rangeStart: format(start, 'yyyy-MM-dd'),
        rangeEnd: format(end, 'yyyy-MM-dd'),
        periodLabel: format(target, 'MMMM yyyy'),
      };
    }
    return {
      rangeStart: customStart,
      rangeEnd: customEnd,
      periodLabel: `${customStart} to ${customEnd}`,
    };
  }, [preset, periodOffset, customStart, customEnd]);

  // Movable 14-day window for Daily Revenue chart (steps by 7 days)
  const { dailyWindowStart, dailyWindowEnd, dailyWindowLabel } = useMemo(() => {
    const endDate = addDays(new Date(), dailyOffset * 7);
    const startDate = subDays(endDate, 13);
    return {
      dailyWindowStart: format(startDate, 'yyyy-MM-dd'),
      dailyWindowEnd: format(endDate, 'yyyy-MM-dd'),
      dailyWindowLabel: `${format(startDate, 'dd MMM')} – ${format(endDate, 'dd MMM yyyy')}`,
    };
  }, [dailyOffset]);

  // Movable 6-month window for Monthly Income/Expenses & Profit charts
  const { monthlyWindowStart, monthlyWindowEnd, monthlyWindowLabel, monthKeys } = useMemo(() => {
    const endMonth = startOfMonth(addMonths(new Date(), monthlyOffset));
    const startMonth = startOfMonth(addMonths(endMonth, -5));
    const keys: string[] = [];
    for (let i = 0; i < 6; i++) {
      keys.push(format(addMonths(startMonth, i), 'yyyy-MM'));
    }
    return {
      monthlyWindowStart: format(startMonth, 'yyyy-MM-dd'),
      monthlyWindowEnd: format(endOfMonth(endMonth), 'yyyy-MM-dd'),
      monthlyWindowLabel: `${format(startMonth, 'MMM yyyy')} – ${format(endMonth, 'MMM yyyy')}`,
      monthKeys: keys,
    };
  }, [monthlyOffset]);

  const fetchStart = useMemo(
    () => [rangeStart, dailyWindowStart, monthlyWindowStart].sort()[0],
    [rangeStart, dailyWindowStart, monthlyWindowStart]
  );
  const fetchEnd = useMemo(
    () => [rangeEnd, dailyWindowEnd, monthlyWindowEnd].sort().slice(-1)[0],
    [rangeEnd, dailyWindowEnd, monthlyWindowEnd]
  );

  useEffect(() => {
    if (!isConfigured) return;
    let active = true;
    setLoading(true);
    Promise.all([
      fetchDailyEntriesRange(fetchStart, fetchEnd),
      fetchExpenses(),
      fetchPayments(),
    ])
      .then(([e, exp, pay]) => {
        if (!active) return;
        setEntries(e);
        setExpenses(exp);
        setPayments(pay);
      })
      .catch((err) => {
        if (active) {
          toast.error(err instanceof Error ? err.message : 'Failed to load analytics');
        }
      })
      .finally(() => active && setLoading(false));

    return () => {
      active = false;
    };
  }, [isConfigured, fetchStart, fetchEnd]);

  const rangeEntries = useMemo(
    () => entries.filter((e) => e.entry_date >= rangeStart && e.entry_date <= rangeEnd),
    [entries, rangeStart, rangeEnd]
  );

  const rangeRevenue = useMemo(
    () => rangeEntries.reduce((sum, e) => sum + Number(e.total_amount), 0),
    [rangeEntries]
  );

  const rangeExpenses = useMemo(
    () =>
      expenses
        .filter(
          (ex) =>
            ex.status === 'active' &&
            ex.expense_date >= rangeStart &&
            ex.expense_date <= rangeEnd
        )
        .reduce((sum, ex) => sum + Number(ex.amount), 0),
    [expenses, rangeStart, rangeEnd]
  );

  const rangeCollected = useMemo(
    () =>
      payments
        .filter(
          (p) =>
            p.status === 'completed' &&
            p.payment_date >= rangeStart &&
            p.payment_date <= rangeEnd
        )
        .reduce((sum, p) => sum + Number(p.amount), 0),
    [payments, rangeStart, rangeEnd]
  );

  const pnl = useMemo(
    () =>
      calculateProfitAndLoss({
        recognizedRevenue: rangeRevenue,
        totalCollected: rangeCollected,
        totalExpenses: rangeExpenses,
      }),
    [rangeRevenue, rangeCollected, rangeExpenses]
  );

  // Chart 1: Daily Revenue (Movable 14-Day Window)
  const dailyRevenueData = useMemo(() => {
    const map = new Map<string, number>();
    const start = parseISO(dailyWindowStart);
    for (let i = 0; i < 14; i++) {
      const d = format(addDays(start, i), 'yyyy-MM-dd');
      map.set(d, 0);
    }
    for (const e of entries) {
      if (map.has(e.entry_date)) {
        map.set(e.entry_date, roundMoney((map.get(e.entry_date) || 0) + Number(e.total_amount)));
      }
    }
    return Array.from(map.entries()).map(([date, revenue]) => ({
      date: format(parseISO(date), 'dd MMM'),
      revenue,
    }));
  }, [entries, dailyWindowStart]);

  // Chart 2 & 3: Monthly Income vs Expenses & Profit Trend (Movable 6-Month Window)
  const monthlyTrendData = useMemo(() => {
    const map = new Map<string, { month: string; income: number; expenses: number; profit: number }>();
    for (const key of monthKeys) {
      map.set(key, {
        month: format(parseISO(`${key}-01`), 'MMM yyyy'),
        income: 0,
        expenses: 0,
        profit: 0,
      });
    }
    for (const e of entries) {
      const key = e.entry_date.slice(0, 7);
      const item = map.get(key);
      if (item) {
        item.income = roundMoney(item.income + Number(e.total_amount));
      }
    }
    for (const ex of expenses) {
      if (ex.status !== 'active') continue;
      const key = ex.expense_date.slice(0, 7);
      const item = map.get(key);
      if (item) {
        item.expenses = roundMoney(item.expenses + Number(ex.amount));
      }
    }
    for (const val of map.values()) {
      val.profit = roundMoney(val.income - val.expenses);
    }
    return Array.from(map.values());
  }, [entries, expenses, monthKeys]);

  // Chart 4: Expense Category Breakdown
  const expenseCategoryData = useMemo(() => {
    const map = new Map<string, number>();
    for (const ex of expenses) {
      if (ex.status !== 'active' || ex.expense_date < rangeStart || ex.expense_date > rangeEnd) continue;
      const cat = ex.expense_categories?.name || 'Other';
      map.set(cat, roundMoney((map.get(cat) || 0) + Number(ex.amount)));
    }
    return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
  }, [expenses, rangeStart, rangeEnd]);

  // Chart 5: Meal-wise Revenue
  const mealWiseData = useMemo(() => {
    const totals = { breakfast: 0, lunch: 0, dinner: 0 };
    for (const e of rangeEntries) {
      totals[e.meal_timing] = roundMoney(totals[e.meal_timing] + Number(e.total_amount));
    }
    return [
      { meal: 'Breakfast', revenue: totals.breakfast },
      { meal: 'Lunch', revenue: totals.lunch },
      { meal: 'Dinner', revenue: totals.dinner },
    ];
  }, [rangeEntries]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest">Analytics</h1>
          <p className="text-sm text-ink-muted">
            Visual revenue, expense, profit, and meal-wise performance trends
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['today', 'week', 'month', 'custom'] as DateRangePreset[]).map((p) => (
            <button
              key={p}
              onClick={() => {
                setPreset(p);
                setPeriodOffset(0);
              }}
              className={`rounded-xl px-3.5 py-2 text-xs font-medium capitalize transition-colors ${
                preset === p
                  ? 'bg-forest text-white shadow-sm'
                  : 'border border-ivory-200 bg-white text-ink hover:bg-ivory-50'
              }`}
            >
              {p === 'today' ? 'Today' : p === 'week' ? 'Week' : p === 'month' ? 'Month' : 'Custom'}
            </button>
          ))}
          {preset !== 'custom' && (
            <div className="flex items-center gap-1 rounded-xl border border-ivory-200 bg-white px-1.5 py-1">
              <button
                type="button"
                onClick={() => setPeriodOffset((o) => o - 1)}
                className="rounded-lg p-1 text-forest hover:bg-ivory-50"
                title="Previous period"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[110px] px-1 text-center text-xs font-semibold text-ink">
                {periodLabel}
              </span>
              <button
                type="button"
                onClick={() => setPeriodOffset((o) => o + 1)}
                className="rounded-lg p-1 text-forest hover:bg-ivory-50"
                title="Next / Future period"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              {periodOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => setPeriodOffset(0)}
                  className="rounded-lg p-1 text-ink-muted hover:bg-ivory-50 hover:text-forest"
                  title="Jump to current"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
          {preset === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-xl border border-ivory-200 bg-white px-2.5 py-1.5 text-xs"
              />
              <span className="text-xs text-ink-muted">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-xl border border-ivory-200 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          )}
        </div>
      </div>

      {/* Period Summary */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-gold/40 bg-white p-4 shadow-card sm:grid-cols-3">
        <div>
          <div className="text-xs font-medium text-ink-muted">Earned Revenue</div>
          <div className="mt-0.5 text-lg font-bold text-forest">
            {loading ? '...' : formatCurrency(pnl.recognizedRevenue)}
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-ink-muted">Total Expenses</div>
          <div className="mt-0.5 text-lg font-bold text-terracotta">
            {loading ? '...' : formatCurrency(pnl.totalExpenses)}
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-ink-muted">Operating Profit</div>
          <div className={`mt-0.5 text-lg font-bold ${pnl.operatingProfit >= 0 ? 'text-status-success' : 'text-status-error'}`}>
            {loading ? '...' : formatCurrency(pnl.operatingProfit)}
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 1. Daily Revenue Chart */}
        <div
          className="min-w-0 select-none rounded-2xl border border-ivory-200 bg-white p-4 shadow-card sm:p-5"
          onPointerDown={(e) => {
            dragStartX.current = e.clientX;
          }}
          onPointerUp={(e) => {
            if (dragStartX.current === null) return;
            const dx = e.clientX - dragStartX.current;
            dragStartX.current = null;
            if (Math.abs(dx) > 40) {
              setDailyOffset((o) => (dx > 0 ? o - 1 : o + 1));
            }
          }}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-serif text-base font-semibold text-forest">Daily Revenue (14-Day Window)</h3>
              <p className="text-[11px] text-ink-muted">{dailyWindowLabel} • Drag or use arrows to move</p>
            </div>
            <div className="flex items-center gap-1 rounded-xl border border-ivory-200 bg-ivory-50 p-0.5">
              <button
                type="button"
                onClick={() => setDailyOffset((o) => o - 1)}
                className="rounded-lg p-1.5 text-forest hover:bg-white"
                title="Older 7 days"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              {dailyOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => setDailyOffset(0)}
                  className="rounded-lg px-2 py-1 text-[11px] font-semibold text-forest hover:bg-white"
                  title="Jump to current"
                >
                  Today
                </button>
              )}
              <button
                type="button"
                onClick={() => setDailyOffset((o) => o + 1)}
                className="rounded-lg p-1.5 text-forest hover:bg-white"
                title="Newer / Future 7 days"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="h-56 sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyRevenueData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFE6D5" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val: number) => formatCurrency(val)} />
                <Area type="monotone" dataKey="revenue" stroke="#174D38" fill="#D5E7DD" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 2. Monthly Income vs Expenses */}
        <div
          className="min-w-0 select-none rounded-2xl border border-ivory-200 bg-white p-4 shadow-card sm:p-5"
          onPointerDown={(e) => {
            dragStartX.current = e.clientX;
          }}
          onPointerUp={(e) => {
            if (dragStartX.current === null) return;
            const dx = e.clientX - dragStartX.current;
            dragStartX.current = null;
            if (Math.abs(dx) > 40) {
              setMonthlyOffset((o) => (dx > 0 ? o - 1 : o + 1));
            }
          }}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-serif text-base font-semibold text-forest">Monthly Income vs Expenses</h3>
              <p className="text-[11px] text-ink-muted">{monthlyWindowLabel} • Drag or use arrows to move</p>
            </div>
            <div className="flex items-center gap-1 rounded-xl border border-ivory-200 bg-ivory-50 p-0.5">
              <button
                type="button"
                onClick={() => setMonthlyOffset((o) => o - 1)}
                className="rounded-lg p-1.5 text-forest hover:bg-white"
                title="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              {monthlyOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => setMonthlyOffset(0)}
                  className="rounded-lg px-2 py-1 text-[11px] font-semibold text-forest hover:bg-white"
                  title="Jump to current"
                >
                  Current
                </button>
              )}
              <button
                type="button"
                onClick={() => setMonthlyOffset((o) => o + 1)}
                className="rounded-lg p-1.5 text-forest hover:bg-white"
                title="Next / Future month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="h-56 sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyTrendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFE6D5" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val: number) => formatCurrency(val)} />
                <Legend />
                <Bar dataKey="income" name="Income" fill="#174D38" radius={[6, 6, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses" fill="#6E382B" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 3. Monthly Profit Trend */}
        <div
          className="min-w-0 select-none rounded-2xl border border-ivory-200 bg-white p-4 shadow-card sm:p-5"
          onPointerDown={(e) => {
            dragStartX.current = e.clientX;
          }}
          onPointerUp={(e) => {
            if (dragStartX.current === null) return;
            const dx = e.clientX - dragStartX.current;
            dragStartX.current = null;
            if (Math.abs(dx) > 40) {
              setMonthlyOffset((o) => (dx > 0 ? o - 1 : o + 1));
            }
          }}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-serif text-base font-semibold text-forest">Monthly Profit Trend</h3>
              <p className="text-[11px] text-ink-muted">{monthlyWindowLabel} • Drag or use arrows to move</p>
            </div>
            <div className="flex items-center gap-1 rounded-xl border border-ivory-200 bg-ivory-50 p-0.5">
              <button
                type="button"
                onClick={() => setMonthlyOffset((o) => o - 1)}
                className="rounded-lg p-1.5 text-forest hover:bg-white"
                title="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              {monthlyOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => setMonthlyOffset(0)}
                  className="rounded-lg px-2 py-1 text-[11px] font-semibold text-forest hover:bg-white"
                  title="Jump to current"
                >
                  Current
                </button>
              )}
              <button
                type="button"
                onClick={() => setMonthlyOffset((o) => o + 1)}
                className="rounded-lg p-1.5 text-forest hover:bg-white"
                title="Next / Future month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="h-56 sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={monthlyTrendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFE6D5" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val: number) => formatCurrency(val)} />
                <Line type="monotone" dataKey="profit" name="Operating Profit" stroke="#D5A34D" strokeWidth={3} dot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 4. Expense Category Breakdown + 5. Meal-wise Revenue */}
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div className="min-w-0 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card sm:p-5">
            <h3 className="mb-3 font-serif text-base font-semibold text-forest">Expense Breakdown</h3>
            <div className="h-56">
              {expenseCategoryData.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-ink-muted">
                  No expenses recorded for this period.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={expenseCategoryData} dataKey="value" nameKey="name" innerRadius={36} outerRadius={64}>
                      {expenseCategoryData.map((_, idx) => (
                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: number, name: string) => [formatCurrency(val), name]}
                      contentStyle={{ borderRadius: '12px' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="min-w-0 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card sm:p-5">
            <h3 className="mb-3 font-serif text-base font-semibold text-forest">Meal-wise Revenue</h3>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={mealWiseData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#EFE6D5" />
                  <XAxis type="number" tick={{ fontSize: 10 }} />
                  <YAxis dataKey="meal" type="category" width={68} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val: number) => formatCurrency(val)} />
                  <Bar dataKey="revenue" fill="#D5A34D" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
