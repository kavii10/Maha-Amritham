import React, { useEffect, useMemo, useState } from 'react';
import { format, startOfMonth, endOfMonth, startOfYear, endOfYear } from 'date-fns';
import { toast } from 'sonner';
import { Plus, Search, Download, Trash2, Upload, X, Info, TrendingUp, Wallet, Receipt } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { useAuth } from '@/contexts/AuthContext';
import {
  createExpenseCategory,
  fetchDailyEntriesRange,
  fetchExpenseCategories,
  fetchExpenses,
  fetchPayments,
  reverseExpense,
  saveExpense,
  uploadReceiptFile,
} from '@/services/api';
import { calculateProfitAndLoss, formatCurrency, roundMoney } from '@/lib/calculations';
import { exportToExcel } from '@/lib/exportUtils';
import type { DailyEntry, Expense, ExpenseCategory, Payment, PaymentMethod } from '@/types/database';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

export function ExpensesPage() {
  const { isConfigured } = useAuth();
  const [activeTab, setActiveTab] = useState<'expenses' | 'profit_loss'>('expenses');

  // Expenses State
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [vendor, setVendor] = useState('');
  const [description, setDescription] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [saving, setSaving] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<Expense | null>(null);

  // Profit & Loss State
  const [period, setPeriod] = useState<'monthly' | 'yearly'>('monthly');
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
  const [entries, setEntries] = useState<DailyEntry[]>([]);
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

  const loadData = async () => {
    if (!isConfigured) return;
    try {
      const [cats, exps, ents, pays] = await Promise.all([
        fetchExpenseCategories(),
        fetchExpenses(),
        fetchDailyEntriesRange(startDate, endDate),
        fetchPayments(),
      ]);
      setCategories(cats);
      if (cats.length > 0 && !categoryId) setCategoryId(cats[0].id);
      setExpenses(exps);
      setEntries(ents);
      setPayments(pays);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load expenses & P&L data');
    }
  };

  useEffect(() => {
    loadData();
  }, [isConfigured, startDate, endDate]);

  const handleCreateCategory = async () => {
    if (!newCategoryName.trim()) return;
    try {
      const created = await createExpenseCategory(newCategoryName.trim());
      setCategories((prev) => [...prev, created]);
      setCategoryId(created.id);
      setNewCategoryName('');
      toast.success(`Category "${created.name}" created.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create category');
    }
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryId) {
      toast.error('Please select or add an expense category.');
      return;
    }
    setSaving(true);
    try {
      let receiptUrl: string | null = null;
      if (receiptFile) {
        receiptUrl = await uploadReceiptFile(receiptFile);
      }
      await saveExpense({
        title,
        category_id: categoryId,
        amount: Number(amount),
        expense_date: expenseDate,
        payment_method: method,
        vendor_name: vendor || null,
        description: description || null,
        receipt_url: receiptUrl,
      });
      toast.success('Expense recorded.');
      setModalOpen(false);
      setTitle('');
      setAmount('');
      setVendor('');
      setDescription('');
      setReceiptFile(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save expense');
    } finally {
      setSaving(false);
    }
  };

  const handleReverse = async () => {
    if (!reverseTarget) return;
    try {
      await reverseExpense(reverseTarget.id, 'Reversed by owner');
      toast.success('Expense reversed with audit log.');
      setReverseTarget(null);
      await loadData();
    } catch {
      toast.error('Failed to reverse expense');
    }
  };

  const filtered = useMemo(() => {
    return expenses.filter((ex) => {
      if (catFilter !== 'all' && ex.category_id !== catFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          ex.title.toLowerCase().includes(q) ||
          (ex.vendor_name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [expenses, search, catFilter]);

  const activeExpenses = useMemo(() => filtered.filter((e) => e.status === 'active'), [filtered]);
  const totalAmount = useMemo(
    () => activeExpenses.reduce((s, e) => s + Number(e.amount), 0),
    [activeExpenses]
  );

  const chartData = useMemo(() => {
    const map = new Map<string, number>();
    for (const ex of activeExpenses) {
      const name = ex.expense_categories?.name || 'Other';
      map.set(name, roundMoney((map.get(name) || 0) + Number(ex.amount)));
    }
    return Array.from(map.entries()).map(([category, total]) => ({ category, total }));
  }, [activeExpenses]);

  const handleExport = () => {
    if (activeExpenses.length === 0) {
      toast.info('No active expenses to export.');
      return;
    }
    exportToExcel(
      `maha-amritham-expenses-${format(new Date(), 'yyyy-MM-dd')}`,
      'Expenses',
      activeExpenses.map((e) => ({
        Date: e.expense_date,
        Title: e.title,
        Category: e.expense_categories?.name || '',
        Vendor: e.vendor_name || '',
        Method: e.payment_method,
        Amount: e.amount,
      }))
    );
  };

  // Profit & Loss calculations
  const recognizedRevenue = useMemo(
    () => entries.reduce((s, e) => s + Number(e.total_amount), 0),
    [entries]
  );

  const periodExpenses = useMemo(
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
        totalExpenses: periodExpenses,
      }),
    [recognizedRevenue, totalCollected, periodExpenses]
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
      {/* Header + Mode Switcher */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest">Expenses & Profit / Loss</h1>
          <p className="text-sm text-ink-muted">
            Switch between business expenses tracking and accrual vs cash-flow Profit & Loss.
          </p>
        </div>

        <div className="grid grid-cols-2 rounded-2xl border border-ivory-200 bg-white p-1 shadow-card sm:inline-flex">
          <button
            type="button"
            onClick={() => setActiveTab('expenses')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors sm:text-sm ${
              activeTab === 'expenses'
                ? 'bg-forest text-white shadow-sm'
                : 'text-ink-muted hover:text-forest'
            }`}
          >
            <Receipt className="h-4 w-4" /> Expenses
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('profit_loss')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors sm:text-sm ${
              activeTab === 'profit_loss'
                ? 'bg-forest text-white shadow-sm'
                : 'text-ink-muted hover:text-forest'
            }`}
          >
            <TrendingUp className="h-4 w-4" /> Profit & Loss
          </button>
        </div>
      </div>

      {activeTab === 'expenses' ? (
        <>
          {/* Expense Actions */}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 rounded-xl border border-ivory-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-forest hover:bg-ivory-50"
            >
              <Download className="h-4 w-4" /> Export Excel
            </button>
            <button
              onClick={() => setModalOpen(true)}
              disabled={!isConfigured}
              className="inline-flex items-center gap-2 rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-forest-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" /> Add Expense
            </button>
          </div>

          {/* Summary + Chart */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
              <div className="text-xs font-medium text-ink-muted">Total Active Expenses (Filtered)</div>
              <div className="mt-2 text-3xl font-bold text-terracotta">{formatCurrency(totalAmount)}</div>
              <div className="mt-1 text-xs text-ink-muted">{activeExpenses.length} expense entries</div>
            </div>
            <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card lg:col-span-2">
              <h3 className="mb-3 font-serif text-base font-semibold text-forest">Category Breakdown</h3>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFE6D5" />
                    <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(val: number) => formatCurrency(val)} />
                    <Bar dataKey="total" fill="#6E382B" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-col gap-3 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-ink-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by title or vendor..."
                className="w-full rounded-xl border border-ivory-200 bg-ivory-50 py-2 pl-10 pr-4 text-sm"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="rounded-xl border border-ivory-200 bg-ivory-50 px-3 py-2 text-sm"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Mobile Expense Cards */}
          <div className="space-y-3 md:hidden">
            {filtered.length === 0 ? (
              <div className="rounded-2xl border border-ivory-200 bg-white p-6 text-center text-sm text-ink-muted">
                No expenses recorded.
              </div>
            ) : (
              filtered.map((ex) => (
                <div
                  key={ex.id}
                  className={`rounded-2xl border border-ivory-200 bg-white p-4 shadow-card ${
                    ex.status === 'reversed' ? 'opacity-50' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-ink">{ex.title}</div>
                      <div className="mt-0.5 text-xs text-ink-muted">
                        {ex.expense_date} • {ex.expense_categories?.name}
                      </div>
                      {ex.vendor_name && (
                        <div className="mt-0.5 text-xs text-ink-muted">Vendor: {ex.vendor_name}</div>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="text-base font-bold text-terracotta">{formatCurrency(ex.amount)}</div>
                      {ex.status === 'active' && (
                        <button
                          onClick={() => setReverseTarget(ex)}
                          className="mt-1 inline-flex items-center gap-1 rounded-lg bg-terracotta-50 px-2 py-1 text-[11px] font-semibold text-status-error"
                        >
                          <Trash2 className="h-3 w-3" /> Reverse
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop Expenses Table */}
          <div className="hidden overflow-hidden rounded-2xl border border-ivory-200 bg-white shadow-card md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-ivory-200 bg-ivory-50 text-xs font-semibold uppercase text-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Title</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Vendor</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-100">
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-ink-muted">
                        No expenses recorded.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((ex) => (
                      <tr key={ex.id} className={ex.status === 'reversed' ? 'opacity-50' : 'hover:bg-ivory-50'}>
                        <td className="px-4 py-3 text-ink-muted">{ex.expense_date}</td>
                        <td className="px-4 py-3 font-medium">{ex.title}</td>
                        <td className="px-4 py-3 text-xs">{ex.expense_categories?.name}</td>
                        <td className="px-4 py-3 text-ink-muted">{ex.vendor_name || '-'}</td>
                        <td className="px-4 py-3 text-right font-bold text-terracotta">
                          {formatCurrency(ex.amount)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {ex.status === 'active' && (
                            <button
                              onClick={() => setReverseTarget(ex)}
                              className="rounded-lg p-1.5 text-status-error hover:bg-terracotta-50"
                              title="Reverse Expense"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Profit & Loss Period Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
            <div className="text-xs font-medium text-ink-muted">
              Showing: <strong className="text-ink">{startDate}</strong> to{' '}
              <strong className="text-ink">{endDate}</strong>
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
              <strong>Accounting Basis:</strong> Operating Profit is calculated on an{' '}
              <strong>Accrual Basis</strong> (Recognized Meal Revenue minus Recorded Expenses). Cash Flow
              is reported separately as <strong>Money Collected minus Money Paid</strong>.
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
        </>
      )}

      {/* Add Expense Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between border-b border-ivory-200 pb-3">
              <h2 className="font-serif text-xl font-bold text-forest">Add Business Expense</h2>
              <button onClick={() => setModalOpen(false)} className="rounded-lg p-1 hover:bg-ivory">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium">Expense Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Koyambedu Fresh Vegetables"
                  className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">Category *</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Amount (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-xl bg-ivory-50 p-2.5">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Or add custom category..."
                  className="flex-1 rounded-lg border border-ivory-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={handleCreateCategory}
                  className="rounded-lg bg-forest px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Add
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Date *</label>
                  <input
                    type="date"
                    required
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Payment Method</label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Vendor Name</label>
                <input
                  type="text"
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value)}
                  className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Receipt Photo (Supabase Storage)</label>
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-ivory-200 bg-ivory-50 px-3 py-2.5 text-xs text-ink-muted hover:bg-ivory">
                  <Upload className="h-4 w-4 text-forest" />
                  <span>{receiptFile ? receiptFile.name : 'Upload receipt image or PDF'}</span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-ivory-200 px-4 py-2 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-forest px-5 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(reverseTarget)}
        title="Reverse Expense Entry?"
        description={`This marks "${reverseTarget?.title}" (${formatCurrency(
          reverseTarget?.amount || 0
        )}) as reversed in the audit log.`}
        confirmLabel="Reverse Expense"
        variant="danger"
        onConfirm={handleReverse}
        onCancel={() => setReverseTarget(null)}
      />
    </div>
  );
}
