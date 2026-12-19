import React, { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { FileText, Download, Printer, Share2, Search, Eye, X, Plus } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchCustomers,
  fetchMonthlyInvoices,
  generateMonthlyInvoiceForCustomer,
} from '@/services/api';
import { formatCurrency } from '@/lib/calculations';
import { generateInvoicePDF } from '@/lib/exportUtils';
import type { Customer, MonthlyInvoice } from '@/types/database';

export function BillingPage() {
  const { isConfigured, settings } = useAuth();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<MonthlyInvoice[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [generating, setGenerating] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'partially_paid' | 'finalized'>('all');
  const [previewInvoice, setPreviewInvoice] = useState<MonthlyInvoice | null>(null);

  const loadBilling = async () => {
    if (!isConfigured) return;
    try {
      const [custs, invs] = await Promise.all([
        fetchCustomers(),
        fetchMonthlyInvoices(year, month),
      ]);
      setCustomers(custs);
      if (custs.length > 0 && !selectedCustomerId) setSelectedCustomerId(custs[0].id);
      setInvoices(invs);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load billing data');
    }
  };

  useEffect(() => {
    loadBilling();
  }, [isConfigured, year, month]);

  const handleGenerateOne = async () => {
    if (!selectedCustomerId) {
      toast.error('Please select a customer first.');
      return;
    }
    setGenerating(true);
    try {
      await generateMonthlyInvoiceForCustomer({
        customerId: selectedCustomerId,
        year,
        month,
      });
      toast.success('Monthly invoice generated from saved daily meal entries.');
      await loadBilling();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate invoice');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateAllActive = async () => {
    const activeCusts = customers.filter((c) => c.status === 'active');
    if (activeCusts.length === 0) return;
    setGenerating(true);
    let created = 0;
    let skipped = 0;
    for (const c of activeCusts) {
      try {
        await generateMonthlyInvoiceForCustomer({ customerId: c.id, year, month });
        created += 1;
      } catch {
        skipped += 1;
      }
    }
    setGenerating(false);
    toast.success(`Generated ${created} invoices (${skipped} already existed).`);
    await loadBilling();
  };

  const handleWhatsAppShare = async (inv: MonthlyInvoice) => {
    const monthLabel = format(new Date(inv.billing_year, inv.billing_month - 1, 1), 'MMMM yyyy');
    const message =
      `*Maha Amritham — Monthly Meal Bill*\n` +
      `Invoice: ${inv.invoice_number}\n` +
      `Customer: ${inv.customers?.full_name} (${inv.customers?.customer_code})\n` +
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
          (inv.customers?.full_name || '').toLowerCase().includes(q) ||
          (inv.customers?.customer_code || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [invoices, search, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest">Monthly Billing</h1>
          <p className="text-sm text-ink-muted">
            Automatically calculated from saved daily meal entries with historical price snapshots.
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
        </div>
      </div>

      {/* Generate Controls */}
      <div className="flex flex-col gap-3 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedCustomerId}
            onChange={(e) => setSelectedCustomerId(e.target.value)}
            className="min-w-[220px] rounded-xl border border-ivory-200 bg-ivory-50 px-3 py-2 text-sm"
          >
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.full_name} ({c.customer_code})
              </option>
            ))}
          </select>
          <button
            onClick={handleGenerateOne}
            disabled={generating || !isConfigured}
            className="inline-flex items-center gap-1.5 rounded-xl bg-forest px-4 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> Generate Bill
          </button>
        </div>

        <button
          onClick={handleGenerateAllActive}
          disabled={generating || !isConfigured}
          className="inline-flex items-center gap-2 rounded-xl border border-forest bg-forest-50 px-4 py-2 text-sm font-semibold text-forest hover:bg-forest-100 disabled:opacity-50"
        >
          <FileText className="h-4 w-4" /> Generate All Active Customers
        </button>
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
                  <div className="text-[10px] text-ink-muted">Due</div>
                  <div className="font-bold text-terracotta">
                    {formatCurrency(inv.remaining_balance)}
                  </div>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-ivory-100 pt-3">
                <button
                  onClick={() => setPreviewInvoice(inv)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-forest-50 py-2 text-xs font-semibold text-forest"
                >
                  <Eye className="h-3.5 w-3.5" /> View
                </button>
                <button
                  onClick={() => void generateInvoicePDF(inv, settings)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-gold-50 py-2 text-xs font-semibold text-gold-600"
                >
                  <Download className="h-3.5 w-3.5" /> PDF
                </button>
                <button
                  onClick={() => handleWhatsAppShare(inv)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-forest-50 py-2 text-xs font-semibold text-status-success"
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
                    <td className="px-4 py-3">
                      <div className="font-medium">{inv.customers?.full_name}</div>
                      <div className="text-xs text-ink-muted">{inv.customers?.customer_code}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-medium">{formatCurrency(inv.current_charges)}</td>
                    <td className="px-4 py-3 text-right text-ink-muted">{formatCurrency(inv.previous_balance)}</td>
                    <td className="px-4 py-3 text-right text-status-success">{formatCurrency(inv.payments_allocated)}</td>
                    <td className="px-4 py-3 text-right font-bold text-terracotta">
                      {formatCurrency(inv.remaining_balance)}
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
                      <div className="inline-flex items-center gap-1">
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
                  <div className="text-xs text-ink-muted">{previewInvoice.customers?.customer_code}</div>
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
                  <span>Remaining Balance Due</span>
                  <span>{formatCurrency(previewInvoice.remaining_balance)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
