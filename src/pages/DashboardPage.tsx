import React, { useEffect, useMemo, useState } from 'react';
import {
  Users,
  UserCheck,
  Utensils,
  IndianRupee,
  TrendingUp,
  Receipt,
  Clock,
  CalendarOff,
  AlertCircle,
  CheckCircle2,
  ArrowUpRight,
} from 'lucide-react';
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
import { format, parseISO, startOfMonth, endOfMonth, startOfWeek, endOfWeek, subDays } from 'date-fns';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchCustomers,
  fetchDailyEntriesRange,
  fetchExpenses,
  fetchHolidays,
  fetchMealSessionsByDate,
  fetchMonthlyInvoices,
  fetchPayments,
} from '@/services/api';
import { calculateProfitAndLoss, formatCurrency, roundMoney } from '@/lib/calculations';
import type {
  Customer,
  DailyEntry,
  Expense,
  Holiday,
  MealSession,
  MonthlyInvoice,
  Payment,
} from '@/types/database';

type DateRangePreset = 'today' | 'week' | 'month' | 'custom';

const CHART_COLORS = ['#174D38', '#D5A34D', '#6E382B', '#31845A', '#4A7C59', '#9B6A6C'];

export function DashboardPage() {
  const { isConfigured } = useAuth();
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  const [preset, setPreset] = useState<DateRangePreset>('month');
  const [customStart, setCustomStart] = useState(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [customEnd, setCustomEnd] = useState(todayStr);

  const [loading, setLoading] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [todaySessions, setTodaySessions] = useState<MealSession[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [invoices, setInvoices] = useState<MonthlyInvoice[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);

  const { rangeStart, rangeEnd } = useMemo(() => {
    const now = new Date();
    if (preset === 'today') return { rangeStart: todayStr, rangeEnd: todayStr };
    if (preset === 'week')
      return {
        rangeStart: format(startOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
        rangeEnd: format(endOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
      };
    if (preset === 'month')
      return {
        rangeStart: format(startOfMonth(now), 'yyyy-MM-dd'),
        rangeEnd: format(endOfMonth(now), 'yyyy-MM-dd'),
      };
    return { rangeStart: customStart, rangeEnd: customEnd };
  }, [preset, customStart, customEnd, todayStr]);

  useEffect(() => {
    if (!isConfigured) return;
    let active = true;
    setLoading(true);
    Promise.all([
      fetchCustomers(),
      fetchDailyEntriesRange(rangeStart, rangeEnd),
      fetchMealSessionsByDate(todayStr),
      fetchExpenses(),
      fetchPayments(),
      fetchMonthlyInvoices(),
      fetchHolidays(todayStr),
    ])
      .then(([c, e, s, exp, pay, inv, hol]) => {
        if (!active) return;
        setCustomers(c);
        setEntries(e);
        setTodaySessions(s);
        setExpenses(exp);
        setPayments(pay);
        setInvoices(inv);
        setHolidays(hol.filter((h) => h.status === 'active'));
      })
      .catch((err) => {
        if (active) {
          toast.error(err instanceof Error ? err.message : 'Failed to load dashboard data');
        }
      })
      .finally(() => active && setLoading(false));

    return () => {
      active = false;
    };
  }, [isConfigured, rangeStart, rangeEnd, todayStr]);

  const activeCustomers = useMemo(
    () => customers.filter((c) => c.status === 'active'),
    [customers]
  );

  const todayEntries = useMemo(
    () => entries.filter((e) => e.entry_date === todayStr && e.status !== 'cancelled'),
    [entries, todayStr]
  );

  const todayMealsServed = useMemo(() => {
    return todayEntries.reduce((sum, entry) => {
      const qtySum = (entry.daily_entry_items || []).reduce((s, i) => s + Number(i.quantity), 0);
      return sum + qtySum;
    }, 0);
  }, [todayEntries]);

  const todayRevenue = useMemo(
    () => todayEntries.reduce((sum, e) => sum + Number(e.total_amount), 0),
    [todayEntries]
  );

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

  const pendingCustomerPayments = useMemo(
    () =>
      invoices
        .filter((i) => i.status !== 'revised' && Number(i.remaining_balance) > 0)
        .reduce((sum, i) => sum + Number(i.remaining_balance), 0),
    [invoices]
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

  // Chart 1: Daily Revenue
  const dailyRevenueData = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 13; i >= 0; i--) {
      const d = format(subDays(new Date(), i), 'yyyy-MM-dd');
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
  }, [entries]);

  // Chart 2 & 3: Monthly Income vs Expenses & Profit Trend
  const monthlyTrendData = useMemo(() => {
    const map = new Map<string, { month: string; income: number; expenses: number; profit: number }>();
    const addKey = (dateStr: string) => {
      const key = dateStr.slice(0, 7);
      if (!map.has(key)) {
        map.set(key, {
          month: format(parseISO(`${key}-01`), 'MMM yyyy'),
          income: 0,
          expenses: 0,
          profit: 0,
        });
      }
      return map.get(key)!;
    };
    for (const e of entries) {
      const item = addKey(e.entry_date);
      item.income = roundMoney(item.income + Number(e.total_amount));
    }
    for (const ex of expenses) {
      if (ex.status !== 'active') continue;
      const item = addKey(ex.expense_date);
      item.expenses = roundMoney(item.expenses + Number(ex.amount));
    }
    for (const val of map.values()) {
      val.profit = roundMoney(val.income - val.expenses);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, v]) => v);
  }, [entries, expenses]);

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

  // Customers missing today's entries
  const customersMissingToday = useMemo(() => {
    const enteredIds = new Set(todayEntries.map((e) => e.customer_id));
    return activeCustomers.filter((c) => !enteredIds.has(c.id));
  }, [activeCustomers, todayEntries]);

  const summaryCards = [
    { label: 'Total Customers', value: String(customers.length), icon: Users, accent: 'text-forest' },
    { label: 'Active Customers', value: String(activeCustomers.length), icon: UserCheck, accent: 'text-status-success' },
    { label: "Today's Meals Served", value: String(todayMealsServed), icon: Utensils, accent: 'text-gold-600' },
    { label: "Today's Revenue", value: formatCurrency(todayRevenue), icon: IndianRupee, accent: 'text-forest' },
    { label: 'Earned Revenue (Period)', value: formatCurrency(pnl.recognizedRevenue), icon: TrendingUp, accent: 'text-forest' },
    { label: 'Expenses (Period)', value: formatCurrency(pnl.totalExpenses), icon: Receipt, accent: 'text-terracotta' },
    {
      label: 'Operating Profit (Accrual)',
      value: formatCurrency(pnl.operatingProfit),
      icon: TrendingUp,
      accent: pnl.operatingProfit >= 0 ? 'text-status-success' : 'text-status-error',
    },
    { label: 'Pending Customer Payments', value: formatCurrency(pendingCustomerPayments), icon: Clock, accent: 'text-terracotta' },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header & Date Filters */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest">Business Dashboard</h1>
          <p className="text-sm text-ink-muted">
            Operational & financial overview — Accrual Revenue vs Cash Collected
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['today', 'week', 'month', 'custom'] as DateRangePreset[]).map((p) => (
            <button
              key={p}
              onClick={() => setPreset(p)}
              className={`rounded-xl px-3.5 py-2 text-xs font-medium capitalize transition-colors ${
                preset === p
                  ? 'bg-forest text-white shadow-sm'
                  : 'border border-ivory-200 bg-white text-ink hover:bg-ivory-50'
              }`}
            >
              {p === 'today' ? 'Today' : p === 'week' ? 'This Week' : p === 'month' ? 'This Month' : 'Custom'}
            </button>
          ))}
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

      {/* Accrual vs Cash Distinction Banner */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-gold/40 bg-white p-4 shadow-card sm:grid-cols-3">
        <div>
          <div className="text-xs font-medium text-ink-muted">Invoiced / Earned Revenue</div>
          <div className="mt-0.5 text-lg font-bold text-forest">{formatCurrency(pnl.recognizedRevenue)}</div>
        </div>
        <div>
          <div className="text-xs font-medium text-ink-muted">Actual Money Collected</div>
          <div className="mt-0.5 text-lg font-bold text-status-success">{formatCurrency(pnl.totalCollected)}</div>
        </div>
        <div>
          <div className="text-xs font-medium text-ink-muted">Net Cash Flow (Collected − Expenses)</div>
          <div className={`mt-0.5 text-lg font-bold ${pnl.netCashFlow >= 0 ? 'text-forest' : 'text-status-error'}`}>
            {formatCurrency(pnl.netCashFlow)}
          </div>
        </div>
      </div>

      {/* 8 Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="min-w-0 rounded-2xl border border-ivory-200 bg-white p-3.5 shadow-card transition-shadow hover:shadow-elevated sm:p-5"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-medium leading-snug text-ink-muted sm:text-xs">
                  {card.label}
                </span>
                <div className="shrink-0 rounded-xl bg-ivory p-1.5 sm:p-2">
                  <Icon className={`h-3.5 w-3.5 sm:h-4 sm:w-4 ${card.accent}`} />
                </div>
              </div>
              <div className={`mt-2 truncate text-lg font-bold sm:mt-3 sm:text-2xl ${card.accent}`}>
                {loading ? '...' : card.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 1. Daily Revenue Chart */}
        <div className="min-w-0 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card sm:p-5">
          <h3 className="mb-4 font-serif text-base font-semibold text-forest">Daily Revenue (Last 14 Days)</h3>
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
        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
          <h3 className="mb-4 font-serif text-base font-semibold text-forest">Monthly Income vs Expenses</h3>
          <div className="h-64">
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
        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
          <h3 className="mb-4 font-serif text-base font-semibold text-forest">Monthly Profit Trend</h3>
          <div className="h-64">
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
          <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
            <h3 className="mb-3 font-serif text-base font-semibold text-forest">Expense Breakdown</h3>
            <div className="h-56">
              {expenseCategoryData.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-ink-muted">
                  No expenses recorded for this period.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={expenseCategoryData} dataKey="value" nameKey="name" innerRadius={40} outerRadius={72}>
                      {expenseCategoryData.map((_, idx) => (
                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: number) => formatCurrency(val)} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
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

      {/* Operational Panels */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Today's Meal Entry Status */}
        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-serif text-base font-semibold text-forest">Today's Meal Status</h3>
            <Link to="/daily-meals" className="inline-flex items-center gap-1 text-xs font-medium text-forest hover:underline">
              Open Entry <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="space-y-2.5">
            {(['breakfast', 'lunch', 'dinner'] as const).map((timing) => {
              const sess = todaySessions.find((s) => s.meal_timing === timing);
              const status = sess?.status || 'not_started';
              return (
                <div key={timing} className="flex items-center justify-between rounded-xl bg-ivory-50 px-3.5 py-2.5">
                  <div>
                    <div className="text-sm font-medium capitalize text-ink">{timing}</div>
                    <div className="text-xs text-ink-muted">
                      {sess ? `${sess.total_customers} customers • ${formatCurrency(sess.total_revenue)}` : 'No entries yet'}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                      status === 'closed'
                        ? 'bg-forest text-white'
                        : status === 'saved'
                        ? 'bg-forest-100 text-forest'
                        : status === 'draft'
                        ? 'bg-gold-100 text-terracotta'
                        : 'bg-ivory-200 text-ink-muted'
                    }`}
                  >
                    {status.replace('_', ' ')}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Customers Missing Today's Entry */}
        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-serif text-base font-semibold text-forest">Missing Today's Entries</h3>
            <span className="rounded-full bg-gold-100 px-2.5 py-0.5 text-xs font-semibold text-terracotta">
              {customersMissingToday.length}
            </span>
          </div>
          {customersMissingToday.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl bg-forest-50 p-3 text-xs text-forest">
              <CheckCircle2 className="h-4 w-4" /> All active customers have at least one meal entry today.
            </div>
          ) : (
            <ul className="max-h-48 space-y-2 overflow-y-auto text-xs">
              {customersMissingToday.slice(0, 8).map((c) => (
                <li key={c.id} className="flex items-center justify-between rounded-xl bg-ivory-50 px-3 py-2">
                  <span className="font-medium text-ink">{c.full_name}</span>
                  <span className="text-ink-muted">{c.customer_code}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Upcoming Holidays */}
        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-serif text-base font-semibold text-forest">Upcoming Holidays</h3>
            <Link to="/holidays" className="text-xs font-medium text-forest hover:underline">
              Manage
            </Link>
          </div>
          {holidays.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl bg-ivory-50 p-3 text-xs text-ink-muted">
              <CalendarOff className="h-4 w-4" /> No upcoming business holidays scheduled.
            </div>
          ) : (
            <ul className="max-h-48 space-y-2 overflow-y-auto text-xs">
              {holidays.slice(0, 6).map((h) => (
                <li key={h.id} className="flex items-center justify-between rounded-xl bg-gold-50 px-3 py-2">
                  <div>
                    <div className="font-semibold text-terracotta">{h.holiday_date}</div>
                    <div className="text-ink-muted">{h.reason || 'Business Holiday'}</div>
                  </div>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold uppercase text-terracotta">
                    {h.holiday_type.replace('_', ' ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Bottom Row: Pending Payments & Recent Customers */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-serif text-base font-semibold text-forest">Pending Customer Payments</h3>
            <Link to="/payments" className="text-xs font-medium text-forest hover:underline">
              Record Payment
            </Link>
          </div>
          {invoices.filter((i) => i.status !== 'revised' && Number(i.remaining_balance) > 0).length === 0 ? (
            <p className="text-xs text-ink-muted">No pending invoice balances.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-ivory-200 text-ink-muted">
                    <th className="pb-2">Customer</th>
                    <th className="pb-2">Invoice</th>
                    <th className="pb-2 text-right">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-100">
                  {invoices
                    .filter((i) => i.status !== 'revised' && Number(i.remaining_balance) > 0)
                    .slice(0, 5)
                    .map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2 font-medium">{inv.customers?.full_name}</td>
                        <td className="py-2 text-ink-muted">{inv.invoice_number}</td>
                        <td className="py-2 text-right font-semibold text-terracotta">
                          {formatCurrency(inv.remaining_balance)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-serif text-base font-semibold text-forest">Recently Added Customers</h3>
            <Link to="/customers" className="text-xs font-medium text-forest hover:underline">
              View All
            </Link>
          </div>
          {customers.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-ink-muted">
              <AlertCircle className="h-4 w-4" /> No customers added yet.
            </div>
          ) : (
            <div className="space-y-2">
              {customers.slice(0, 5).map((c) => (
                <div key={c.id} className="flex items-center justify-between rounded-xl bg-ivory-50 px-3 py-2 text-xs">
                  <div>
                    <span className="font-semibold text-ink">{c.full_name}</span>
                    <span className="ml-2 text-ink-muted">{c.phone}</span>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      c.status === 'active'
                        ? 'bg-forest-100 text-forest'
                        : 'bg-ivory-200 text-ink-muted'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
