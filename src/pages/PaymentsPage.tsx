import React, { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { CreditCard, Download, Plus, RotateCcw, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchCustomers,
  fetchMonthlyInvoices,
  fetchPayments,
  recordCustomerPayment,
  reversePayment,
} from '@/services/api';
import { formatCurrency, validatePaymentAmount } from '@/lib/calculations';
import { generatePaymentReceiptPDF } from '@/lib/exportUtils';
import type { Customer, MonthlyInvoice, Payment, PaymentMethod } from '@/types/database';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

export function PaymentsPage() {
  const { isConfigured, settings } = useAuth();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<MonthlyInvoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [paymentDate, setPaymentDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('upi');
  const [txRef, setTxRef] = useState('');
  const [isAdvance, setIsAdvance] = useState(false);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [reverseTarget, setReverseTarget] = useState<Payment | null>(null);

  const loadAll = async () => {
    if (!isConfigured) return;
    try {
      const [custs, invs, pays] = await Promise.all([
        fetchCustomers(),
        fetchMonthlyInvoices(),
        fetchPayments(),
      ]);
      setCustomers(custs);
      if (custs.length > 0 && !customerId) setCustomerId(custs[0].id);
      setInvoices(invs);
      setPayments(pays);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load payments');
    }
  };

  useEffect(() => {
    loadAll();
  }, [isConfigured]);

  const customerOpenInvoices = useMemo(
    () =>
      invoices.filter(
        (i) => i.customer_id === customerId && i.status !== 'revised' && Number(i.remaining_balance) > 0
      ),
    [invoices, customerId]
  );

  const customerOutstanding = useMemo(
    () => customerOpenInvoices.reduce((s, i) => s + Number(i.remaining_balance), 0),
    [customerOpenInvoices]
  );

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      toast.error('Please select a customer first.');
      return;
    }
    const numericAmount = Number(amount);
    const check = validatePaymentAmount(numericAmount, customerOutstanding, isAdvance);
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    setSubmitting(true);
    try {
      const idempotencyKey = `${customerId}-${paymentDate}-${numericAmount}-${Date.now()}`;
      await recordCustomerPayment({
        customer_id: customerId,
        payment_date: paymentDate,
        amount: numericAmount,
        payment_method: method,
        transaction_ref: txRef || undefined,
        idempotency_key: idempotencyKey,
        is_advance: isAdvance,
        invoice_id: invoiceId || customerOpenInvoices[0]?.id,
        notes: notes || undefined,
      });
      toast.success('Payment recorded and allocated.');
      setModalOpen(false);
      setAmount('');
      setTxRef('');
      setNotes('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to record payment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReverse = async () => {
    if (!reverseTarget) return;
    try {
      await reversePayment(reverseTarget, 'Reversed by owner');
      toast.success('Payment reversed with audit trail.');
      setReverseTarget(null);
      await loadAll();
    } catch {
      toast.error('Failed to reverse payment');
    }
  };

  const totalCollected = useMemo(
    () =>
      payments
        .filter((p) => p.status === 'completed')
        .reduce((s, p) => s + Number(p.amount), 0),
    [payments]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest">Payments</h1>
          <p className="text-sm text-ink-muted">
            Record customer collections, allocate to monthly invoices, and issue receipts.
          </p>
        </div>
        <button
          onClick={() => setModalOpen(true)}
          disabled={!isConfigured}
          className="inline-flex items-center gap-2 rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-forest-700 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" /> Record Payment
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
          <div className="text-xs font-medium text-ink-muted">Total Money Collected</div>
          <div className="mt-2 text-2xl font-bold text-status-success">{formatCurrency(totalCollected)}</div>
        </div>
        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
          <div className="text-xs font-medium text-ink-muted">Completed Payment Transactions</div>
          <div className="mt-2 text-2xl font-bold text-forest">
            {payments.filter((p) => p.status === 'completed').length}
          </div>
        </div>
      </div>

      {/* Mobile Payment Cards */}
      <div className="space-y-3 md:hidden">
        {payments.length === 0 ? (
          <div className="rounded-2xl border border-ivory-200 bg-white p-6 text-center text-sm text-ink-muted">
            No payments recorded yet.
          </div>
        ) : (
          payments.map((p) => (
            <div key={p.id} className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono text-[11px] font-semibold text-forest">{p.receipt_number}</div>
                  <div className="truncate text-sm font-bold text-ink">{p.customers?.full_name}</div>
                  <div className="text-xs text-ink-muted">
                    {p.payment_date} • {p.payment_method.replace('_', ' ').toUpperCase()}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-base font-bold text-status-success">{formatCurrency(p.amount)}</div>
                  <span
                    className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      p.status === 'completed'
                        ? 'bg-forest-100 text-forest'
                        : 'bg-terracotta-50 text-status-error'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
              </div>
              <div className="mt-3 flex gap-2 border-t border-ivory-100 pt-3">
                <button
                  onClick={() => void generatePaymentReceiptPDF(p, settings)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-forest-50 py-2 text-xs font-semibold text-forest"
                >
                  <Download className="h-3.5 w-3.5" /> Receipt PDF
                </button>
                {p.status === 'completed' && (
                  <button
                    onClick={() => setReverseTarget(p)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-terracotta-50 px-3 py-2 text-xs font-semibold text-terracotta"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reverse
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Payments Table */}
      <div className="hidden overflow-hidden rounded-2xl border border-ivory-200 bg-white shadow-card md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-ivory-200 bg-ivory-50 text-xs font-semibold uppercase text-ink-muted">
              <tr>
                <th className="px-4 py-3">Receipt #</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-100">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-ink-muted">
                    No payments recorded yet.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="hover:bg-ivory-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-forest">
                      {p.receipt_number}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">{p.payment_date}</td>
                    <td className="px-4 py-3 font-medium">{p.customers?.full_name}</td>
                    <td className="px-4 py-3 uppercase text-xs text-ink-muted">
                      {p.payment_method.replace('_', ' ')}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-status-success">
                      {formatCurrency(p.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                          p.status === 'completed'
                            ? 'bg-forest-100 text-forest'
                            : 'bg-terracotta-50 text-status-error'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => void generatePaymentReceiptPDF(p, settings)}
                          className="rounded-lg p-1.5 text-forest hover:bg-forest-50"
                          title="Download Receipt"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        {p.status === 'completed' && (
                          <button
                            onClick={() => setReverseTarget(p)}
                            className="rounded-lg p-1.5 text-terracotta hover:bg-terracotta-50"
                            title="Reverse Payment"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Payment Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between border-b border-ivory-200 pb-3">
              <h2 className="flex items-center gap-2 font-serif text-xl font-bold text-forest">
                <CreditCard className="h-5 w-5" /> Record Payment
              </h2>
              <button onClick={() => setModalOpen(false)} className="rounded-lg p-1 hover:bg-ivory">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium">Customer *</label>
                <select
                  value={customerId}
                  onChange={(e) => {
                    setCustomerId(e.target.value);
                    setInvoiceId('');
                  }}
                  className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name} ({c.customer_code})
                    </option>
                  ))}
                </select>
                <div className="mt-1 text-xs text-terracotta">
                  Pending Balance: <strong>{formatCurrency(customerOutstanding)}</strong>
                </div>
              </div>

              {customerOpenInvoices.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-medium">Allocate to Invoice</label>
                  <select
                    value={invoiceId || customerOpenInvoices[0]?.id || ''}
                    onChange={(e) => setInvoiceId(e.target.value)}
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm"
                  >
                    {customerOpenInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoice_number} — Due {formatCurrency(inv.remaining_balance)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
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
                <div>
                  <label className="mb-1 block text-xs font-medium">Payment Date *</label>
                  <input
                    type="date"
                    required
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Method</label>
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
                <div>
                  <label className="mb-1 block text-xs font-medium">Transaction Ref</label>
                  <input
                    type="text"
                    value={txRef}
                    onChange={(e) => setTxRef(e.target.value)}
                    placeholder="Optional UTR / Ref"
                    className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={isAdvance}
                  onChange={(e) => setIsAdvance(e.target.checked)}
                  className="h-4 w-4 accent-forest"
                />
                <span>Record as Advance Payment (allows exceeding current balance)</span>
              </label>

              <div>
                <label className="mb-1 block text-xs font-medium">Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
                />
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
                  disabled={submitting}
                  className="rounded-xl bg-forest px-5 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(reverseTarget)}
        title="Reverse Payment Record?"
        description={`This will mark receipt ${reverseTarget?.receipt_number} (${formatCurrency(
          reverseTarget?.amount || 0
        )}) as reversed in the audit log without deleting financial history.`}
        confirmLabel="Reverse Payment"
        variant="danger"
        onConfirm={handleReverse}
        onCancel={() => setReverseTarget(null)}
      />
    </div>
  );
}
