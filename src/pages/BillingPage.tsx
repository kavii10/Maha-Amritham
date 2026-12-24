import React, { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import {
  FileText,
  Download,
  Printer,
  Share2,
  Search,
  Eye,
  X,
  CreditCard,
  Edit2,
  RotateCcw,
  Users,
  IndianRupee,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchCustomers,
  fetchMonthlyInvoices,
  fetchPayments,
  generateMonthlyInvoiceForCustomer,
  recordCustomerPayment,
  reversePayment,
  updateCustomerPayment,
} from '@/services/api';
import { formatCurrency, validatePaymentAmount } from '@/lib/calculations';
import { generateInvoicePDF, generatePaymentReceiptPDF } from '@/lib/exportUtils';
import type { Customer, MonthlyInvoice, Payment, PaymentMethod } from '@/types/database';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

export function BillingPage() {
  const { isConfigured, settings } = useAuth();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<MonthlyInvoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [generating, setGenerating] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'partially_paid' | 'finalized'>('all');
  const [previewInvoice, setPreviewInvoice] = useState<MonthlyInvoice | null>(null);

  // Add / Edit Payment Modal State
  const [paymentTarget, setPaymentTarget] = useState<MonthlyInvoice | null>(null);
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [payMethod, setPayMethod] = useState<PaymentMethod>('upi');
  const [payTxRef, setPayTxRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<Payment | null>(null);

  const loadBilling = async () => {
    if (!isConfigured) return;
    try {
      const [custs, invs, pays] = await Promise.all([
        fetchCustomers(),
        fetchMonthlyInvoices(year, month),
        fetchPayments(),
      ]);
      setCustomers(custs);
      setInvoices(invs);
      setPayments(pays);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load billing data');
    }
  };

  useEffect(() => {
    loadBilling();
  }, [isConfigured, year, month]);

  // Top Header Totals
  const summaryStats = useMemo(() => {
    const activeCustomersCount = customers.filter((c) => c.status === 'active').length;
    const expectedRevenue = invoices.reduce((sum, inv) => sum + Number(inv.current_charges || 0), 0);
    const collected = invoices.reduce((sum, inv) => sum + Number(inv.payments_allocated || 0), 0);
    const outstanding = invoices
      .filter((inv) => Number(inv.remaining_balance || 0) > 0)
      .reduce((sum, inv) => sum + Number(inv.remaining_balance || 0), 0);

    return {
      activeCustomersCount,
      expectedRevenue,
      collected,
      outstanding,
    };
  }, [customers, invoices]);

  const customerPayments = useMemo(() => {
    if (!paymentTarget) return [];
    return payments.filter((p) => p.customer_id === paymentTarget.customer_id);
  }, [payments, paymentTarget]);

  const handleGenerateAllBills = async () => {
    const activeCusts = customers.filter((c) => c.status === 'active');
    if (activeCusts.length === 0) {
      toast.info('No active customers found.');
      return;
    }
    setGenerating(true);
    let created = 0;
    let updated = 0;
    let failed = 0;

    for (const c of activeCusts) {
      try {
        const res = await generateMonthlyInvoiceForCustomer({ customerId: c.id, year, month });
        if (res.mode === 'created') created += 1;
        else if (res.mode === 'updated') updated += 1;
      } catch {
        failed += 1;
      }
    }

    setGenerating(false);
    if (failed > 0) {
      toast.warning(`Bills generated: ${created} new, ${updated} recalculated (${failed} failed).`);
    } else if (created === 0 && updated === 0) {
      toast.info('No saved daily meal entries found for this month.');
    } else {
      toast.success(`Bills ready: ${created} new, ${updated} updated from saved meal entries.`);
    }
    await loadBilling();
  };

  const openPaymentModal = (inv: MonthlyInvoice) => {
    const due = Number(inv.remaining_balance || 0);
    setPaymentTarget(inv);
    setEditingPayment(null);
    setPayAmount(due > 0 ? String(due) : '');
    setPayDate(format(new Date(), 'yyyy-MM-dd'));
    setPayMethod('upi');
    setPayTxRef('');
    setPayNotes('');
  };

  const startEditPayment = (p: Payment) => {
    setEditingPayment(p);
    setPayAmount(String(p.amount));
    setPayDate(p.payment_date);
    setPayMethod(p.payment_method);
    setPayTxRef(p.transaction_ref || '');
    setPayNotes(p.notes || '');
  };

  const cancelEditPayment = () => {
    setEditingPayment(null);
    const due = Number(paymentTarget?.remaining_balance || 0);
    setPayAmount(due > 0 ? String(due) : '');
    setPayDate(format(new Date(), 'yyyy-MM-dd'));
    setPayMethod('upi');
    setPayTxRef('');
    setPayNotes('');
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const numericAmount = Number(payAmount);
    const outstanding = Math.max(0, Number(paymentTarget.remaining_balance || 0));
    const check = validatePaymentAmount(numericAmount, outstanding, true);
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    setSavingPayment(true);
    try {
      if (editingPayment) {
        await updateCustomerPayment(editingPayment.id, paymentTarget.customer_id, {
          amount: numericAmount,
          payment_date: payDate,
          payment_method: payMethod,
          transaction_ref: payTxRef || null,
          notes: payNotes || null,
        });
        toast.success('Payment updated and bills recalculated.');
      } else {
        await recordCustomerPayment({
          customer_id: paymentTarget.customer_id,
          payment_date: payDate,
          amount: numericAmount,
          payment_method: payMethod,
          transaction_ref: payTxRef || undefined,
          idempotency_key: `${paymentTarget.customer_id}-${payDate}-${numericAmount}-${Date.now()}`,
          is_advance: numericAmount > outstanding,
          invoice_id: paymentTarget.id,
          notes: payNotes || undefined,
        });
        toast.success(
          numericAmount > outstanding
            ? `Payment recorded for ${paymentTarget.customers?.full_name || 'customer'} (excess saved as advance credit).`
            : `Payment recorded for ${paymentTarget.customers?.full_name || 'customer'}.`
        );
      }
      setEditingPayment(null);
      setPaymentTarget(null);
      await loadBilling();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save payment');
    } finally {
      setSavingPayment(false);
    }
  };

  const handleReversePayment = async () => {
    if (!reverseTarget) return;
    try {
      await reversePayment(reverseTarget, 'Reversed by owner');
      toast.success('Payment reversed and bill balance recalculated.');
      setReverseTarget(null);
      await loadBilling();
    } catch {
      toast.error('Failed to reverse payment');
    }
  };

  const handleWhatsAppShare = async (inv: MonthlyInvoice) => {
    const monthLabel = format(new Date(inv.billing_year, inv.billing_month - 1, 1), 'MMMM yyyy');
    const message =
      `*Maha Amritham — Monthly Meal Bill*\n` +
      `Invoice: ${inv.invoice_number}\n` +
      `Customer: ${inv.customers?.full_name}\n` +
      `Period: ${monthLabel}\n` +
      `Breakfast: ${formatCurrency(inv.breakfast_total)}\n` +
      `Lunch: ${formatCurrency(inv.lunch_total)}\n` +
      `Dinner: ${formatCurrency(inv.dinner_total)}\n` +
      `Current Charges: ${formatCurrency(inv.current_charges)}\n` +
      `Previous Balance: ${formatCurrency(inv.previous_balance)}\n` +
      `Payments Received: ${formatCurrency(inv.payments_allocated)}\n` +
      `*Remaining Balance Due: ${formatCurrency(inv.remaining_balance)}*\n\n` +
      `Thank you! — Nutritious Veg Meals for Our Elders`;

    if (navigator.share) {
      try {
        await navigator.share({ title: `Invoice ${inv.invoice_number}`, text: message });
        return;
      } catch {
        // fallback to WhatsApp URL
      }
    }
    const phone = (inv.customers?.phone || '').replace(/\D/g, '');
    const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  const filtered = useMemo(() => {
    return invoices.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          inv.invoice_number.toLowerCase().includes(q) ||
          (inv.customers?.full_name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [invoices, search, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest">Monthly Billing & Payments</h1>
          <p className="text-sm text-ink-muted">
            Automatically calculated from saved daily meal entries with FIFO payment & advance tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm font-medium"
          >
            {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
              <option key={m} value={m}>
                {format(new Date(2026, m - 1, 1), 'MMMM')}
              </option>
            ))}
          </select>
          <input
            type="number"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="w-24 rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm font-medium"
          />
          <button
            onClick={handleGenerateAllBills}
            disabled={generating || !isConfigured}
            className="inline-flex items-center gap-2 rounded-xl bg-forest px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-forest-700 disabled:opacity-50"
          >
            <FileText className="h-4 w-4" /> {generating ? 'Generating...' : 'Generate Bill'}
          </button>
        </div>
      </div>

      {/* Top 4 Summary Header Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <div className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-muted">Total Active Customers</span>
            <Users className="h-4 w-4 text-forest" />
          </div>
          <div className="mt-2 text-xl font-bold text-forest sm:text-2xl">
            {summaryStats.activeCustomersCount}
          </div>
        </div>

        <div className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-muted">Expected Revenue</span>
            <IndianRupee className="h-4 w-4 text-forest" />
          </div>
          <div className="mt-2 text-xl font-bold text-forest sm:text-2xl">
            {formatCurrency(summaryStats.expectedRevenue)}
          </div>
        </div>

        <div className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-muted">Collected</span>
            <CheckCircle2 className="h-4 w-4 text-status-success" />
          </div>
          <div className="mt-2 text-xl font-bold text-status-success sm:text-2xl">
            {formatCurrency(summaryStats.collected)}
          </div>
        </div>

        <div className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-muted">Outstanding</span>
            <Clock className="h-4 w-4 text-terracotta" />
          </div>
          <div className="mt-2 text-xl font-bold text-terracotta sm:text-2xl">
            {formatCurrency(summaryStats.outstanding)}
          </div>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="flex flex-col gap-3 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice # or customer..."
            className="w-full rounded-xl border border-ivory-200 bg-ivory-50 py-2 pl-10 pr-4 text-sm focus:border-forest focus:bg-white focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'finalized', label: 'Unpaid' },
              { id: 'partially_paid', label: 'Partially Paid' },
              { id: 'paid', label: 'Paid' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium ${
                statusFilter === f.id
                  ? 'bg-forest text-white'
                  : 'border border-ivory-200 bg-white text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mobile Invoice Cards */}
      <div className="space-y-3 md:hidden">
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-ivory-200 bg-white p-6 text-center text-sm text-ink-muted">
            No invoices found for this period.
          </div>
        ) : (
          filtered.map((inv) => (
            <div key={inv.id} className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono text-[11px] font-semibold text-forest">
                    {inv.invoice_number}
                  </div>
                  <div className="truncate text-sm font-bold text-ink">
                    {inv.customers?.full_name}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                    inv.status === 'paid'
                      ? 'bg-forest-100 text-forest'
                      : inv.status === 'partially_paid'
                      ? 'bg-gold-100 text-terracotta'
                      : 'bg-terracotta-50 text-terracotta'
                  }`}
                >
                  {inv.status.replace('_', ' ')}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-ivory-50 p-2.5 text-center text-xs">
                <div>
                  <div className="text-[10px] text-ink-muted">Charges</div>
                  <div className="font-semibold">{formatCurrency(inv.current_charges)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-ink-muted">Paid</div>
                  <div className="font-semibold text-status-success">
                    {formatCurrency(inv.payments_allocated)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-ink-muted">
                    {Number(inv.remaining_balance) < 0 ? 'Advance' : 'Due'}
                  </div>
                  <div
                    className={`font-bold ${
                      Number(inv.remaining_balance) < 0 ? 'text-status-success' : 'text-terracotta'
                    }`}
                  >
                    {formatCurrency(Math.abs(Number(inv.remaining_balance)))}
                  </div>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-ivory-100 pt-3">
                <button
                  onClick={() => openPaymentModal(inv)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-forest px-2 py-2 text-[11px] font-semibold text-white hover:bg-forest-700"
                >
                  <CreditCard className="h-3.5 w-3.5" /> Pay / Edit
                </button>
                <button
                  onClick={() => setPreviewInvoice(inv)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-forest-50 py-2 text-[11px] font-semibold text-forest"
                >
                  <Eye className="h-3.5 w-3.5" /> View
                </button>
                <button
                  onClick={() => void generateInvoicePDF(inv, settings)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-gold-50 py-2 text-[11px] font-semibold text-gold-600"
                >
                  <Download className="h-3.5 w-3.5" /> PDF
                </button>
                <button
                  onClick={() => handleWhatsAppShare(inv)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-forest-50 py-2 text-[11px] font-semibold text-status-success"
                >
                  <Share2 className="h-3.5 w-3.5" /> Share
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Invoices Table */}
      <div className="hidden overflow-hidden rounded-2xl border border-ivory-200 bg-white shadow-card md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-ivory-200 bg-ivory-50 text-xs font-semibold uppercase text-ink-muted">
              <tr>
                <th className="px-4 py-3">Invoice #</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3 text-right">Current Charges</th>
                <th className="px-4 py-3 text-right">Prev. Balance</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-right">Remaining</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-ink-muted">
                    No invoices found for this period.
                  </td>
                </tr>
              ) : (
                filtered.map((inv) => (
                  <tr key={inv.id} className="hover:bg-ivory-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-forest">
                      {inv.invoice_number}
                    </td>
                    <td className="px-4 py-3 font-medium">
                      {inv.customers?.full_name}
                    </td>
                    <td className="px-4 py-3 text-right font-medium">{formatCurrency(inv.current_charges)}</td>
                    <td className="px-4 py-3 text-right text-ink-muted">{formatCurrency(inv.previous_balance)}</td>
                    <td className="px-4 py-3 text-right text-status-success">{formatCurrency(inv.payments_allocated)}</td>
                    <td
                      className={`px-4 py-3 text-right font-bold ${
                        Number(inv.remaining_balance) < 0 ? 'text-status-success' : 'text-terracotta'
                      }`}
                    >
                      {Number(inv.remaining_balance) < 0
                        ? `Adv ${formatCurrency(Math.abs(Number(inv.remaining_balance)))}`
                        : formatCurrency(inv.remaining_balance)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                          inv.status === 'paid'
                            ? 'bg-forest-100 text-forest'
                            : inv.status === 'partially_paid'
                            ? 'bg-gold-100 text-terracotta'
                            : 'bg-terracotta-50 text-terracotta'
                        }`}
                      >
                        {inv.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => openPaymentModal(inv)}
                          className="inline-flex items-center gap-1 rounded-lg bg-forest px-2.5 py-1 text-xs font-semibold text-white hover:bg-forest-700"
                          title="Add or Edit Payment"
                        >
                          <CreditCard className="h-3.5 w-3.5" /> Pay / Edit
                        </button>
                        <button
                          onClick={() => setPreviewInvoice(inv)}
                          className="rounded-lg p-1.5 text-forest hover:bg-forest-50"
                          title="Preview"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => void generateInvoicePDF(inv, settings)}
                          className="rounded-lg p-1.5 text-gold-600 hover:bg-gold-50"
                          title="Download PDF"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleWhatsAppShare(inv)}
                          className="rounded-lg p-1.5 text-status-success hover:bg-forest-50"
                          title="Share via WhatsApp"
                        >
                          <Share2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Payment Modal */}
      {paymentTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between border-b border-ivory-200 pb-3">
              <div>
                <h2 className="flex items-center gap-2 font-serif text-lg font-bold text-forest">
                  <CreditCard className="h-5 w-5" />
                  {editingPayment ? 'Edit Payment' : 'Add Payment'}
                </h2>
                <p className="text-xs text-ink-muted">
                  {paymentTarget.customers?.full_name} • {paymentTarget.invoice_number}
                </p>
              </div>
              <button
                onClick={() => {
                  setEditingPayment(null);
                  setPaymentTarget(null);
                }}
                className="rounded-lg p-1 hover:bg-ivory"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSavePayment} className="mt-4 space-y-3.5">
              <div className="rounded-xl bg-gold-50 px-3 py-2 text-xs text-terracotta">
                {Number(paymentTarget.remaining_balance) < 0 ? (
                  <>
                    Current Advance Credit:{' '}
                    <strong className="text-status-success">
                      {formatCurrency(Math.abs(Number(paymentTarget.remaining_balance)))}
                    </strong>
                  </>
                ) : (
                  <>
                    Remaining Balance Due: <strong>{formatCurrency(paymentTarget.remaining_balance)}</strong>
                  </>
                )}
                <div className="mt-0.5 text-[11px] text-ink-muted">
                  Previous unpaid months are settled first; any extra amount is saved as advance credit.
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Amount (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Payment Date *</label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Method</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Transaction Ref</label>
                  <input
                    type="text"
                    value={payTxRef}
                    onChange={(e) => setPayTxRef(e.target.value)}
                    placeholder="Optional UTR / Ref"
                    className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Notes</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-3 pt-1">
                {editingPayment ? (
                  <button
                    type="button"
                    onClick={cancelEditPayment}
                    className="rounded-xl border border-ivory-200 px-4 py-2 text-sm font-medium"
                  >
                    Cancel Edit
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPaymentTarget(null)}
                    className="rounded-xl border border-ivory-200 px-4 py-2 text-sm font-medium"
                  >
                    Close
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingPayment}
                  className="rounded-xl bg-forest px-5 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
                >
                  {savingPayment ? 'Saving...' : editingPayment ? 'Update Payment' : 'Save Payment'}
                </button>
              </div>
            </form>

            {/* Recorded Payments History for this Customer (Edit / Reverse / Receipt) */}
            <div className="mt-6 border-t border-ivory-200 pt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Payment History ({customerPayments.length})
              </h3>
              {customerPayments.length === 0 ? (
                <p className="text-xs text-ink-muted">No payments recorded for this customer yet.</p>
              ) : (
                <div className="max-h-52 space-y-2 overflow-y-auto">
                  {customerPayments.map((p) => (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border border-ivory-200 bg-ivory-50 p-2.5 text-xs ${
                        p.status === 'reversed' ? 'opacity-50' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-ink">
                          {formatCurrency(p.amount)}{' '}
                          <span className="font-normal uppercase text-ink-muted">
                            • {p.payment_method.replace('_', ' ')}
                          </span>
                        </div>
                        <div className="text-[11px] text-ink-muted">
                          {p.payment_date} • {p.receipt_number}
                          {p.status === 'reversed' ? ' (REVERSED)' : ''}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void generatePaymentReceiptPDF(p, settings)}
                          className="rounded-lg p-1.5 text-forest hover:bg-white"
                          title="Receipt PDF"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        {p.status === 'completed' && (
                          <>
                            <button
                              type="button"
                              onClick={() => startEditPayment(p)}
                              className="inline-flex items-center gap-1 rounded-lg bg-gold-50 px-2 py-1 text-[11px] font-semibold text-gold-600 hover:bg-gold-100"
                              title="Edit Payment"
                            >
                              <Edit2 className="h-3 w-3" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setReverseTarget(p)}
                              className="rounded-lg p-1.5 text-terracotta hover:bg-terracotta-50"
                              title="Reverse Payment"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Invoice Preview Modal */}
      {previewInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-elevated">
            <div className="no-print flex items-center justify-between border-b border-ivory-200 pb-3">
              <h3 className="font-serif text-xl font-bold text-forest">
                Invoice Preview: {previewInvoice.invoice_number}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded-xl border border-ivory-200 px-3 py-1.5 text-xs font-medium hover:bg-ivory"
                >
                  <Printer className="h-3.5 w-3.5" /> Print
                </button>
                <button
                  onClick={() => generateInvoicePDF(previewInvoice, settings)}
                  className="inline-flex items-center gap-1 rounded-xl bg-forest px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Download className="h-3.5 w-3.5" /> PDF
                </button>
                <button onClick={() => setPreviewInvoice(null)} className="rounded-lg p-1 hover:bg-ivory">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-4 text-sm">
              <div className="flex justify-between rounded-xl bg-ivory p-4">
                <div>
                  <div className="text-xs text-ink-muted">Billed To</div>
                  <div className="font-bold text-forest">{previewInvoice.customers?.full_name}</div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-ink-muted">Billing Period</div>
                  <div className="font-semibold">
                    {previewInvoice.period_start} to {previewInvoice.period_end}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-xl border border-ivory-200 p-3 text-center text-xs">
                <div>
                  <div className="text-ink-muted">Breakfast</div>
                  <div className="font-bold">{formatCurrency(previewInvoice.breakfast_total)}</div>
                </div>
                <div>
                  <div className="text-ink-muted">Lunch</div>
                  <div className="font-bold">{formatCurrency(previewInvoice.lunch_total)}</div>
                </div>
                <div>
                  <div className="text-ink-muted">Dinner</div>
                  <div className="font-bold">{formatCurrency(previewInvoice.dinner_total)}</div>
                </div>
              </div>

              {(previewInvoice.invoice_items || []).length > 0 && (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-ivory-200 text-ink-muted">
                    <tr>
                      <th className="py-2">Food Item</th>
                      <th className="py-2">Meal</th>
                      <th className="py-2 text-right">Qty</th>
                      <th className="py-2 text-right">Rate</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory-100">
                    {previewInvoice.invoice_items?.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 font-medium">{item.food_name}</td>
                        <td className="py-2 capitalize text-ink-muted">{item.meal_timing}</td>
                        <td className="py-2 text-right">{item.quantity}</td>
                        <td className="py-2 text-right">{formatCurrency(item.unit_price)}</td>
                        <td className="py-2 text-right font-semibold">{formatCurrency(item.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              <div className="space-y-1.5 border-t border-ivory-200 pt-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-ink-muted">Current Month Charges</span>
                  <span className="font-semibold">{formatCurrency(previewInvoice.current_charges)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-muted">Previous Outstanding Balance</span>
                  <span>{formatCurrency(previewInvoice.previous_balance)}</span>
                </div>
                <div className="flex justify-between text-status-success">
                  <span>Payments Allocated</span>
                  <span>-{formatCurrency(previewInvoice.payments_allocated)}</span>
                </div>
                <div className="flex justify-between border-t border-ivory-200 pt-2 text-base font-bold text-terracotta">
                  <span>
                    {Number(previewInvoice.remaining_balance) < 0 ? 'Advance Credit' : 'Remaining Balance Due'}
                  </span>
                  <span className={Number(previewInvoice.remaining_balance) < 0 ? 'text-status-success' : ''}>
                    {formatCurrency(Math.abs(Number(previewInvoice.remaining_balance)))}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(reverseTarget)}
        title="Reverse Payment Record?"
        description={`This will mark receipt ${reverseTarget?.receipt_number} (${formatCurrency(
          reverseTarget?.amount || 0
        )}) as reversed without deleting history, and recalculate the customer's bills.`}
        confirmLabel="Reverse Payment"
        variant="danger"
        onConfirm={handleReversePayment}
        onCancel={() => setReverseTarget(null)}
      />
    </div>
  );
}
