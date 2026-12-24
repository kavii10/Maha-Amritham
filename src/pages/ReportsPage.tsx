import React, { useEffect, useMemo, useState } from 'react';
import { format, startOfMonth, endOfMonth } from 'date-fns';
import { toast } from 'sonner';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchCustomers,
  fetchDailyEntriesRange,
  fetchExpenses,
  fetchHolidays,
  fetchMonthlyInvoices,
  fetchPayments,
} from '@/services/api';
import { formatCurrency, getLatestInvoicesByCustomer } from '@/lib/calculations';
import { exportTableToPDF, exportToCSV, exportToExcel } from '@/lib/exportUtils';
import type {
  Customer,
  DailyEntry,
  Expense,
  Holiday,
  MonthlyInvoice,
  Payment,
} from '@/types/database';

type ReportType =
  | 'individual_bill'
  | 'all_billing'
  | 'daily_distribution'
  | 'breakfast'
  | 'lunch'
  | 'dinner'
  | 'holiday'
  | 'expense'
  | 'payment_collection'
  | 'profit_loss'
  | 'outstanding_balance';

const REPORT_OPTIONS: Array<{ id: ReportType; label: string }> = [
  { id: 'individual_bill', label: '1. Individual Customer Monthly Bill' },
  { id: 'all_billing', label: '2. All Customers Monthly Billing Report' },
  { id: 'daily_distribution', label: '3. Daily Food Distribution Report' },
  { id: 'breakfast', label: '4. Breakfast Report' },
  { id: 'lunch', label: '5. Lunch Report' },
  { id: 'dinner', label: '6. Dinner Report' },
  { id: 'holiday', label: '7. Holiday Report' },
  { id: 'expense', label: '8. Expense Report' },
  { id: 'payment_collection', label: '9. Payment Collection Report' },
  { id: 'profit_loss', label: '10. Profit & Loss Report' },
  { id: 'outstanding_balance', label: '11. Outstanding Balance Report' },
];

export function ReportsPage() {
  const { isConfigured } = useAuth();
  const [reportType, setReportType] = useState<ReportType>('all_billing');
  const [startDate, setStartDate] = useState(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [endDate, setEndDate] = useState(format(endOfMonth(new Date()), 'yyyy-MM-dd'));
  const [customerId, setCustomerId] = useState('all');

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [invoices, setInvoices] = useState<MonthlyInvoice[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);

  useEffect(() => {
    if (!isConfigured) return;
    Promise.all([
      fetchCustomers(),
      fetchDailyEntriesRange(startDate, endDate),
      fetchMonthlyInvoices(),
      fetchHolidays(startDate, endDate),
      fetchExpenses(),
      fetchPayments(),
    ])
      .then(([c, e, inv, hol, exp, pay]) => {
        setCustomers(c);
        setEntries(e);
        setInvoices(inv);
        setHolidays(hol);
        setExpenses(exp);
        setPayments(pay);
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Failed to load reports data');
      });
  }, [isConfigured, startDate, endDate]);

  const overallNumbers = useMemo(() => {
    const filterCust = (cid: string) => customerId === 'all' || cid === customerId;
    const totalMealRevenue = entries
      .filter((e) => filterCust(e.customer_id))
      .reduce((s, e) => s + Number(e.total_amount || 0), 0);
    const totalBilled = invoices
      .filter(
        (i) =>
          i.status !== 'revised' &&
          filterCust(i.customer_id) &&
          i.period_end >= startDate &&
          i.period_start <= endDate
      )
      .reduce((s, i) => s + Number(i.current_charges || 0), 0);
    const totalCollected = payments
      .filter(
        (p) =>
          p.status === 'completed' &&
          p.payment_date >= startDate &&
          p.payment_date <= endDate &&
          filterCust(p.customer_id)
      )
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const totalExpenses = expenses
      .filter((ex) => ex.status === 'active' && ex.expense_date >= startDate && ex.expense_date <= endDate)
      .reduce((s, ex) => s + Number(ex.amount || 0), 0);
    const latestCustomerInvoices = getLatestInvoicesByCustomer(invoices).filter((i) =>
      filterCust(i.customer_id)
    );
    const totalOutstanding = latestCustomerInvoices
      .filter((i) => Number(i.remaining_balance) > 0)
      .reduce((s, i) => s + Number(i.remaining_balance || 0), 0);
    const netProfit = totalMealRevenue - totalExpenses;

    return {
      totalMealRevenue,
      totalBilled,
      totalCollected,
      totalExpenses,
      totalOutstanding,
      netProfit,
    };
  }, [entries, invoices, payments, expenses, customerId, startDate, endDate]);

  const reportData = useMemo((): { columns: string[]; rows: (string | number)[][] } => {
    const filterCust = (cid: string) => customerId === 'all' || cid === customerId;

    if (reportType === 'individual_bill' || reportType === 'all_billing') {
      const filtered = invoices.filter(
        (i) => filterCust(i.customer_id) && i.period_end >= startDate && i.period_start <= endDate
      );
      return {
        columns: ['Invoice #', 'Customer', 'Period', 'Charges', 'Paid', 'Balance', 'Status'],
        rows: filtered.map((i) => [
          i.invoice_number,
          i.customers?.full_name || '',
          `${i.period_start} to ${i.period_end}`,
          i.current_charges,
          i.payments_allocated,
          i.remaining_balance,
          i.status.toUpperCase(),
        ]),
      };
    }

    if (
      reportType === 'daily_distribution' ||
      reportType === 'breakfast' ||
      reportType === 'lunch' ||
      reportType === 'dinner'
    ) {
      const filtered = entries.filter((e) => {
        if (!filterCust(e.customer_id)) return false;
        if (reportType !== 'daily_distribution' && e.meal_timing !== reportType) return false;
        return true;
      });
      return {
        columns: ['Date', 'Customer', 'Meal', 'Items', 'Amount'],
        rows: filtered.map((e) => [
          e.entry_date,
          e.customers?.full_name || '',
          e.meal_timing.toUpperCase(),
          (e.daily_entry_items || []).map((it) => `${it.food_name_snapshot} x${it.quantity}`).join(', '),
          e.total_amount,
        ]),
      };
    }

    if (reportType === 'holiday') {
      return {
        columns: ['Date', 'Type', 'Reason', 'Affected Customers', 'Status'],
        rows: holidays.map((h) => [
          h.holiday_date,
          h.holiday_type.replace('_', ' ').toUpperCase(),
          h.reason || '-',
          h.affected_customers_count,
          h.status.toUpperCase(),
        ]),
      };
    }

    if (reportType === 'expense') {
      const filtered = expenses.filter(
        (ex) => ex.status === 'active' && ex.expense_date >= startDate && ex.expense_date <= endDate
      );
      return {
        columns: ['Date', 'Title', 'Category', 'Vendor', 'Method', 'Amount'],
        rows: filtered.map((ex) => [
          ex.expense_date,
          ex.title,
          ex.expense_categories?.name || '',
          ex.vendor_name || '-',
          ex.payment_method.toUpperCase(),
          ex.amount,
        ]),
      };
    }

    if (reportType === 'payment_collection') {
      const filtered = payments.filter(
        (p) =>
          p.status === 'completed' &&
          p.payment_date >= startDate &&
          p.payment_date <= endDate &&
          filterCust(p.customer_id)
      );
      return {
        columns: ['Receipt #', 'Date', 'Customer', 'Method', 'Ref', 'Amount'],
        rows: filtered.map((p) => [
          p.receipt_number,
          p.payment_date,
          p.customers?.full_name || '',
          p.payment_method.toUpperCase(),
          p.transaction_ref || '-',
          p.amount,
        ]),
      };
    }

    if (reportType === 'outstanding_balance') {
      const filtered = getLatestInvoicesByCustomer(invoices).filter(
        (i) => Number(i.remaining_balance) > 0 && filterCust(i.customer_id)
      );
      return {
        columns: ['Customer', 'Phone', 'Invoice #', 'Period End', 'Remaining Balance'],
        rows: filtered.map((i) => [
          i.customers?.full_name || '',
          i.customers?.phone || '',
          i.invoice_number,
          i.period_end,
          i.remaining_balance,
        ]),
      };
    }

    // profit_loss
    const rev = entries.reduce((s, e) => s + Number(e.total_amount), 0);
    const exp = expenses
      .filter((e) => e.status === 'active' && e.expense_date >= startDate && e.expense_date <= endDate)
      .reduce((s, e) => s + Number(e.amount), 0);
    const col = payments
      .filter((p) => p.status === 'completed' && p.payment_date >= startDate && p.payment_date <= endDate)
      .reduce((s, p) => s + Number(p.amount), 0);
    return {
      columns: ['Metric', 'Accounting Basis', 'Amount (INR)'],
      rows: [
        ['Recognized Meal Revenue', 'Accrual', rev],
        ['Recorded Operating Expenses', 'Accrual', exp],
        ['Estimated Operating Profit', 'Accrual (Revenue - Expenses)', rev - exp],
        ['Payments Collected', 'Cash', col],
        ['Net Cash Flow', 'Cash (Collected - Expenses)', col - exp],
      ],
    };
  }, [reportType, invoices, entries, holidays, expenses, payments, customerId, startDate, endDate]);

  const toObjectRows = () =>
    reportData.rows.map((r) => {
      const obj: Record<string, unknown> = {};
      reportData.columns.forEach((col, i) => {
        obj[col] = r[i];
      });
      return obj;
    });

  const activeLabel = REPORT_OPTIONS.find((o) => o.id === reportType)?.label || 'Report';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold text-forest">Reports & Exports</h1>
        <p className="text-sm text-ink-muted">
          Overall business totals at a glance, plus printable PDF, Excel (.xlsx), and CSV reports.
        </p>
      </div>

      {/* Top Overall Numbers Summary Headers */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-2xl border border-ivory-200 bg-white p-3.5 shadow-card">
          <div className="text-[11px] font-medium text-ink-muted">Meal Revenue</div>
          <div className="mt-1 text-base font-bold text-forest sm:text-lg">
            {formatCurrency(overallNumbers.totalMealRevenue)}
          </div>
        </div>
        <div className="rounded-2xl border border-ivory-200 bg-white p-3.5 shadow-card">
          <div className="text-[11px] font-medium text-ink-muted">Total Billed</div>
          <div className="mt-1 text-base font-bold text-forest sm:text-lg">
            {formatCurrency(overallNumbers.totalBilled)}
          </div>
        </div>
        <div className="rounded-2xl border border-ivory-200 bg-white p-3.5 shadow-card">
          <div className="text-[11px] font-medium text-ink-muted">Collected</div>
          <div className="mt-1 text-base font-bold text-status-success sm:text-lg">
            {formatCurrency(overallNumbers.totalCollected)}
          </div>
        </div>
        <div className="rounded-2xl border border-ivory-200 bg-white p-3.5 shadow-card">
          <div className="text-[11px] font-medium text-ink-muted">Expenses</div>
          <div className="mt-1 text-base font-bold text-terracotta sm:text-lg">
            {formatCurrency(overallNumbers.totalExpenses)}
          </div>
        </div>
        <div className="rounded-2xl border border-ivory-200 bg-white p-3.5 shadow-card">
          <div className="text-[11px] font-medium text-ink-muted">Outstanding</div>
          <div className="mt-1 text-base font-bold text-terracotta sm:text-lg">
            {formatCurrency(overallNumbers.totalOutstanding)}
          </div>
        </div>
        <div className="rounded-2xl border border-ivory-200 bg-white p-3.5 shadow-card">
          <div className="text-[11px] font-medium text-ink-muted">Net Profit</div>
          <div
            className={`mt-1 text-base font-bold sm:text-lg ${
              overallNumbers.netProfit >= 0 ? 'text-status-success' : 'text-status-error'
            }`}
          >
            {formatCurrency(overallNumbers.netProfit)}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card md:grid-cols-4">
        <div className="md:col-span-2">
          <label className="mb-1 block text-xs font-medium text-ink">Report Type</label>
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value as ReportType)}
            className="w-full rounded-xl border border-ivory-200 bg-ivory-50 px-3 py-2 text-sm font-medium"
          >
            {REPORT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-ink">Start Date</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full rounded-xl border border-ivory-200 bg-ivory-50 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-ink">End Date</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full rounded-xl border border-ivory-200 bg-ivory-50 px-3 py-2 text-sm"
          />
        </div>

        <div className="md:col-span-2">
          <label className="mb-1 block text-xs font-medium text-ink">Customer Filter</label>
          <select
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className="w-full rounded-xl border border-ivory-200 bg-ivory-50 px-3 py-2 text-sm"
          >
            <option value="all">All Customers</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.full_name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-end gap-2 md:col-span-2 md:justify-end">
          <button
            onClick={() => {
              if (reportData.rows.length === 0) {
                toast.info('No records to export.');
                return;
              }
              void exportTableToPDF(
                `maha-amritham-${reportType}`,
                activeLabel,
                `Period: ${startDate} to ${endDate}`,
                reportData.columns,
                reportData.rows
              );
            }}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-forest px-3.5 py-2 text-xs font-semibold text-white hover:bg-forest-700 sm:flex-none"
          >
            <FileText className="h-4 w-4" /> PDF
          </button>
          <button
            onClick={() => {
              if (reportData.rows.length === 0) {
                toast.info('No records to export.');
                return;
              }
              void exportToExcel(`maha-amritham-${reportType}`, reportType, toObjectRows());
            }}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-forest bg-forest-50 px-3.5 py-2 text-xs font-semibold text-forest hover:bg-forest-100 sm:flex-none"
          >
            <FileSpreadsheet className="h-4 w-4" /> Excel
          </button>
          <button
            onClick={() => {
              if (reportData.rows.length === 0) {
                toast.info('No records to export.');
                return;
              }
              void exportToCSV(`maha-amritham-${reportType}`, toObjectRows());
            }}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-ivory-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink hover:bg-ivory sm:flex-none"
          >
            <Download className="h-4 w-4" /> CSV
          </button>
        </div>
      </div>

      {/* Mobile Card Preview */}
      <div className="space-y-3 md:hidden">
        {reportData.rows.length === 0 ? (
          <div className="rounded-2xl border border-ivory-200 bg-white p-6 text-center text-xs text-ink-muted">
            No records found for this report filter.
          </div>
        ) : (
          reportData.rows.map((row, idx) => (
            <div key={idx} className="space-y-1.5 rounded-2xl border border-ivory-200 bg-white p-4 text-xs shadow-card">
              {reportData.columns.map((col, cIdx) => (
                <div key={col} className="flex items-start justify-between gap-3">
                  <span className="font-medium text-ink-muted">{col}</span>
                  <span className="text-right font-semibold text-ink">
                    {typeof row[cIdx] === 'number' ? formatCurrency(row[cIdx] as number) : row[cIdx]}
                  </span>
                </div>
              ))}
            </div>
          ))
        )}
      </div>

      {/* Desktop Report Preview Table */}
      <div className="hidden overflow-hidden rounded-2xl border border-ivory-200 bg-white shadow-card md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-ivory-200 bg-ivory-50 font-semibold uppercase text-ink-muted">
              <tr>
                {reportData.columns.map((col) => (
                  <th key={col} className="px-4 py-3">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-100">
              {reportData.rows.length === 0 ? (
                <tr>
                  <td colSpan={reportData.columns.length} className="px-4 py-8 text-center text-ink-muted">
                    No records found for this report filter.
                  </td>
                </tr>
              ) : (
                reportData.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-ivory-50">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-4 py-3">
                        {typeof cell === 'number' ? formatCurrency(cell) : cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
