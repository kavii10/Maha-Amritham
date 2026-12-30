import React, { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import {
  Plus,
  Search,
  UserX,
  UserCheck,
  Edit2,
  X,
  Phone,
  MapPin,
  ChevronRight,
  Trash2,
  CreditCard,
  Eye,
  Download,
  Share2,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { format } from 'date-fns';
import { useAuth } from '@/contexts/AuthContext';
import {
  deleteCustomer,
  fetchCustomerHistory,
  fetchCustomers,
  recordCustomerPayment,
  reversePayment,
  toggleCustomerStatus,
  updateCustomerPayment,
  upsertCustomer,
} from '@/services/api';
import { formatCurrency, getLatestInvoicesByCustomer, roundMoney, validatePaymentAmount } from '@/lib/calculations';
import { generateInvoicePDF, generatePaymentReceiptPDF, shareInvoicePDF } from '@/lib/exportUtils';
import type { Customer, DailyEntry, MealTiming, MonthlyInvoice, Payment, PaymentMethod } from '@/types/database';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

const customerSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required'),
  phone: z.string().trim().optional().nullable(),
  address: z.string().trim().optional().nullable(),
  joining_date: z.string().optional(),
  status: z.enum(['active', 'inactive']),
  notes: z.string().trim().optional().nullable(),
});

type CustomerFormValues = z.infer<typeof customerSchema>;

export function CustomersPage() {
  const { isConfigured, settings } = useAuth();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Customer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Profile Drawer State
  const [profileCustomer, setProfileCustomer] = useState<Customer | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileTab, setProfileTab] = useState<'overview' | 'breakfast' | 'lunch' | 'dinner' | 'invoices' | 'payments'>('overview');
  const [profileEntries, setProfileEntries] = useState<DailyEntry[]>([]);
  const [profileInvoices, setProfileInvoices] = useState<MonthlyInvoice[]>([]);
  const [profilePayments, setProfilePayments] = useState<Payment[]>([]);

  // Profile Billing / Payment Modals
  const [previewInvoice, setPreviewInvoice] = useState<MonthlyInvoice | null>(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentInvoiceContext, setPaymentInvoiceContext] = useState<MonthlyInvoice | null>(null);
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [payMethod, setPayMethod] = useState<PaymentMethod>('upi');
  const [payTxRef, setPayTxRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<Payment | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      joining_date: format(new Date(), 'yyyy-MM-dd'),
      status: 'active',
    },
  });

  const loadCustomers = async () => {
    if (!isConfigured) return;
    setLoading(true);
    try {
      const data = await fetchCustomers();
      setCustomers(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, [isConfigured]);

  const openAddModal = () => {
    setEditingCustomer(null);
    setSubmitError(null);
    reset({
      full_name: '',
      phone: '',
      address: '',
      joining_date: format(new Date(), 'yyyy-MM-dd'),
      status: 'active',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (c: Customer) => {
    setEditingCustomer(c);
    setSubmitError(null);
    reset({
      full_name: c.full_name,
      phone: c.phone || '',
      address: c.address || '',
      joining_date: c.joining_date,
      status: c.status,
      notes: c.notes || '',
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: CustomerFormValues) => {
    setSubmitError(null);
    try {
      const saved = await upsertCustomer(
        {
          full_name: values.full_name,
          phone: values.phone || '',
          alternate_phone: null,
          address: values.address || '',
          joining_date: values.joining_date || format(new Date(), 'yyyy-MM-dd'),
          status: values.status,
          notes: values.notes || null,
        },
        editingCustomer?.id
      );
      if (profileCustomer && editingCustomer && profileCustomer.id === saved.id) {
        setProfileCustomer(saved);
      }
      toast.success(editingCustomer ? 'Customer updated' : 'Customer added');
      setModalOpen(false);
      await loadCustomers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save customer';
      setSubmitError(msg);
      toast.error(msg);
    }
  };

  const handleToggleStatus = async () => {
    if (!confirmTarget) return;
    try {
      const updated = await toggleCustomerStatus(confirmTarget);
      toast.success(
        confirmTarget.status === 'active' ? 'Customer deactivated (records preserved)' : 'Customer reactivated'
      );
      if (profileCustomer?.id === updated.id) {
        setProfileCustomer(updated);
      }
      setConfirmTarget(null);
      await loadCustomers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update status');
    }
  };

  const handleDeleteCustomer = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteCustomer(deleteTarget);
      toast.success(`Deleted ${deleteTarget.full_name}`);
      if (profileCustomer?.id === deleteTarget.id) {
        setProfileCustomer(null);
      }
      setDeleteTarget(null);
      await loadCustomers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete customer');
    } finally {
      setDeleting(false);
    }
  };

  const openProfile = async (c: Customer) => {
    setProfileCustomer(c);
    setProfileTab('overview');
    setProfileEntries([]);
    setProfileInvoices([]);
    setProfilePayments([]);
    if (!isConfigured) return;
    setProfileLoading(true);
    try {
      const hist = await fetchCustomerHistory(c.id);
      setProfileEntries(hist.entries);
      setProfileInvoices(hist.invoices);
      setProfilePayments(hist.payments);
    } catch {
      toast.error('Failed to load customer history');
    } finally {
      setProfileLoading(false);
    }
  };

  const filtered = useMemo(() => {
    return customers.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          c.full_name.toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [customers, search, statusFilter]);

  const profileSummary = useMemo(() => {
    const activeEntries = profileEntries.filter((e) => e.status !== 'cancelled');
    const totalMealAmount = activeEntries.reduce((sum, e) => sum + Number(e.total_amount || 0), 0);
    const totalBilled = profileInvoices
      .filter((i) => i.status !== 'revised')
      .reduce((sum, i) => sum + Number(i.current_charges || 0), 0);
    const totalPaid = profilePayments
      .filter((p) => p.status === 'completed')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const latestInv = getLatestInvoicesByCustomer(profileInvoices)[0];
    const outstanding = latestInv
      ? Number(latestInv.remaining_balance || 0)
      : roundMoney(totalMealAmount - totalPaid);
    const breakfastTotal = activeEntries
      .filter((e) => e.meal_timing === 'breakfast')
      .reduce((sum, e) => sum + Number(e.total_amount || 0), 0);
    const lunchTotal = activeEntries
      .filter((e) => e.meal_timing === 'lunch')
      .reduce((sum, e) => sum + Number(e.total_amount || 0), 0);
    const dinnerTotal = activeEntries
      .filter((e) => e.meal_timing === 'dinner')
      .reduce((sum, e) => sum + Number(e.total_amount || 0), 0);

    return {
      totalAmount: totalBilled > 0 ? totalBilled : totalMealAmount,
      totalMealAmount,
      totalBilled,
      totalPaid,
      outstanding,
      breakfastTotal,
      lunchTotal,
      dinnerTotal,
      ordersCount: activeEntries.length,
    };
  }, [profileEntries, profileInvoices, profilePayments]);

  const latestProfileInvoice = useMemo(() => {
    const latest = getLatestInvoicesByCustomer(profileInvoices)[0];
    if (!latest || !profileCustomer) return null;
    return { ...latest, customers: profileCustomer };
  }, [profileInvoices, profileCustomer]);

  const activeProfilePayments = useMemo(
    () => profilePayments.filter((p) => p.status !== 'reversed'),
    [profilePayments]
  );

  const openPaymentModal = (inv?: MonthlyInvoice | null) => {
    const targetInv = inv ?? latestProfileInvoice;
    const due = targetInv ? Number(targetInv.remaining_balance || 0) : 0;
    setPaymentInvoiceContext(targetInv);
    setEditingPayment(null);
    setPayAmount(due > 0 ? String(due) : '');
    setPayDate(format(new Date(), 'yyyy-MM-dd'));
    setPayMethod('upi');
    setPayTxRef('');
    setPayNotes('');
    setPaymentModalOpen(true);
  };

  const startEditPayment = (p: Payment) => {
    setEditingPayment(p);
    setPayAmount(String(p.amount));
    setPayDate(p.payment_date);
    setPayMethod(p.payment_method);
    setPayTxRef(p.transaction_ref || '');
    setPayNotes(p.notes || '');
    setPaymentModalOpen(true);
  };

  const cancelEditPayment = () => {
    setEditingPayment(null);
    const due = paymentInvoiceContext ? Number(paymentInvoiceContext.remaining_balance || 0) : 0;
    setPayAmount(due > 0 ? String(due) : '');
    setPayDate(format(new Date(), 'yyyy-MM-dd'));
    setPayMethod('upi');
    setPayTxRef('');
    setPayNotes('');
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileCustomer) return;
    const numericAmount = Number(payAmount);
    const outstanding = Math.max(0, profileSummary.outstanding);
    const check = validatePaymentAmount(numericAmount, outstanding, true);
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    setSavingPayment(true);
    try {
      if (editingPayment) {
        await updateCustomerPayment(editingPayment.id, profileCustomer.id, {
          amount: numericAmount,
          payment_date: payDate,
          payment_method: payMethod,
          transaction_ref: payTxRef || null,
          notes: payNotes || null,
        });
        toast.success('Payment updated and bills recalculated.');
      } else {
        await recordCustomerPayment({
          customer_id: profileCustomer.id,
          payment_date: payDate,
          amount: numericAmount,
          payment_method: payMethod,
          transaction_ref: payTxRef || undefined,
          idempotency_key: `${profileCustomer.id}-${payDate}-${numericAmount}-${Date.now()}`,
          is_advance: numericAmount > outstanding,
          invoice_id: paymentInvoiceContext?.id,
          notes: payNotes || undefined,
        });
        toast.success(
          numericAmount > outstanding
            ? `Payment recorded for ${profileCustomer.full_name} (excess saved as advance credit).`
            : `Payment recorded for ${profileCustomer.full_name}.`
        );
      }
      setEditingPayment(null);
      setPaymentModalOpen(false);
      await openProfile(profileCustomer);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save payment');
    } finally {
      setSavingPayment(false);
    }
  };

  const handleReversePayment = async () => {
    if (!reverseTarget || !profileCustomer) return;
    try {
      await reversePayment(reverseTarget, 'Removed by owner');
      toast.success('Payment removed and bill balance recalculated.');
      setReverseTarget(null);
      await openProfile(profileCustomer);
    } catch {
      toast.error('Failed to remove payment');
    }
  };

  const handleWhatsAppShare = async (inv: MonthlyInvoice) => {
    const withCust: MonthlyInvoice = { ...inv, customers: inv.customers || profileCustomer || undefined };
    try {
      const outcome = await shareInvoicePDF(withCust, settings, {
        dailyEntries: profileEntries,
        payments: profilePayments,
      });
      if (outcome === 'whatsapp_fallback') {
        toast.info('PDF downloaded! Attach it in the opened WhatsApp chat.');
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        toast.error(err instanceof Error ? err.message : 'Failed to share invoice PDF');
      }
    }
  };

  const filterMealEntries = (timing: MealTiming) =>
    profileEntries.filter((e) => e.meal_timing === timing);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest">Customers</h1>
          <p className="text-sm text-ink-muted">
            Manage elder & patient meal subscribers. Historical records are always preserved.
          </p>
        </div>
        <button
          onClick={openAddModal}
          disabled={!isConfigured}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-forest-700 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" /> Add Customer
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or phone..."
            className="w-full rounded-xl border border-ivory-200 bg-ivory-50 py-2 pl-10 pr-4 text-sm focus:border-forest focus:bg-white focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-2">
          {(['all', 'active', 'inactive'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`rounded-xl px-3.5 py-2 text-xs font-medium capitalize ${
                statusFilter === st
                  ? 'bg-forest text-white'
                  : 'border border-ivory-200 bg-white text-ink hover:bg-ivory-50'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Mobile Card List */}
      <div className="space-y-3 md:hidden">
        {loading ? (
          <div className="rounded-2xl border border-ivory-200 bg-white p-6 text-center text-sm text-ink-muted">
            Loading customers...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-ivory-200 bg-white p-6 text-center text-sm text-ink-muted">
            No customers found.
          </div>
        ) : (
          filtered.map((c) => (
            <button
              type="button"
              key={c.id}
              onClick={() => openProfile(c)}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-ivory-200 bg-white p-4 text-left shadow-card transition-colors hover:bg-ivory-50/70"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <div className="truncate text-base font-bold text-ink">{c.full_name}</div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                      c.status === 'active'
                        ? 'bg-forest-100 text-forest'
                        : 'bg-ivory-200 text-ink-muted'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-3 text-xs text-ink-muted">
                  <span>{c.phone || 'No phone'}</span>
                  <span>•</span>
                  <span>Joined {c.joining_date}</span>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-ink-muted" />
            </button>
          ))
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-2xl border border-ivory-200 bg-white shadow-card md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-ivory-200 bg-ivory-50 text-xs font-semibold uppercase text-ink-muted">
              <tr>
                <th className="px-4 py-3.5">Full Name</th>
                <th className="px-4 py-3.5">Phone</th>
                <th className="px-4 py-3.5">Joining Date</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-ink-muted">
                    Loading customers...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-ink-muted">
                    No customers found.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => openProfile(c)}
                    className="cursor-pointer hover:bg-ivory-50/70"
                  >
                    <td className="px-4 py-3 font-medium text-ink">{c.full_name}</td>
                    <td className="px-4 py-3 text-ink-muted">{c.phone || '-'}</td>
                    <td className="px-4 py-3 text-ink-muted">{c.joining_date}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                          c.status === 'active'
                            ? 'bg-forest-100 text-forest'
                            : 'bg-ivory-200 text-ink-muted'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <ChevronRight className="ml-auto h-5 w-5 text-ink-muted" />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between border-b border-ivory-200 pb-3">
              <h2 className="font-serif text-xl font-bold text-forest">
                {editingCustomer ? `Edit ${editingCustomer.full_name}` : 'Add New Customer'}
              </h2>
              <button onClick={() => setModalOpen(false)} className="rounded-lg p-1 hover:bg-ivory">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="mt-4 space-y-4">
              {submitError && (
                <div className="rounded-xl border border-status-error/30 bg-terracotta-50 px-3 py-2 text-xs text-status-error">
                  {submitError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">Full Name *</label>
                  <input
                    {...register('full_name')}
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                  />
                  {errors.full_name && <p className="mt-1 text-xs text-status-error">{errors.full_name.message}</p>}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">Phone Number</label>
                  <input
                    type="tel"
                    {...register('phone')}
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                  />
                  {errors.phone && <p className="mt-1 text-xs text-status-error">{errors.phone.message}</p>}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Joining Date</label>
                <input
                  type="date"
                  {...register('joining_date')}
                  className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                />
                {errors.joining_date && (
                  <p className="mt-1 text-xs text-status-error">{errors.joining_date.message}</p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Address</label>
                <textarea
                  rows={2}
                  {...register('address')}
                  className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                />
                {errors.address && <p className="mt-1 text-xs text-status-error">{errors.address.message}</p>}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">Status</label>
                  <select
                    {...register('status')}
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                  {errors.status && <p className="mt-1 text-xs text-status-error">{errors.status.message}</p>}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">Notes (Dietary / Medical)</label>
                  <input
                    {...register('notes')}
                    placeholder="e.g., Low salt, diabetic-friendly"
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-ivory-200 px-4 py-2 text-sm font-medium hover:bg-ivory"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-xl bg-forest px-5 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
                >
                  {isSubmitting ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Profile Drawer */}
      {profileCustomer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm">
          <div className="safe-bottom flex h-full w-full max-w-2xl flex-col bg-ivory-50 shadow-elevated dark:bg-[#0D0D10]">
            {/* Profile Header */}
            <div className="safe-top border-b border-ivory-200 bg-forest px-5 py-4 text-white dark:border-[#272730] dark:bg-[#111116] sm:px-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate font-serif text-xl font-bold">{profileCustomer.full_name}</h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                        profileCustomer.status === 'active'
                          ? 'bg-emerald-400/20 text-emerald-100'
                          : 'bg-white/15 text-white/80'
                      }`}
                    >
                      {profileCustomer.status}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/80">
                    <span>Joined {profileCustomer.joining_date}</span>
                    {profileCustomer.phone && <span>• {profileCustomer.phone}</span>}
                  </div>
                </div>
                <button
                  onClick={() => setProfileCustomer(null)}
                  className="shrink-0 rounded-xl bg-white/10 p-1.5 text-white hover:bg-white/20"
                  aria-label="Close profile"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Segmented Tabs */}
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto border-b border-ivory-200 bg-white px-4 py-2.5 dark:border-[#272730] dark:bg-[#14141A] sm:px-6">
              {(['overview', 'breakfast', 'lunch', 'dinner', 'invoices', 'payments'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setProfileTab(t)}
                  className={`shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                    profileTab === t
                      ? 'bg-forest text-white shadow-sm'
                      : 'text-ink-muted hover:bg-ivory-100 hover:text-ink'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {profileLoading ? (
                <div className="rounded-2xl border border-ivory-200 bg-white p-8 text-center text-sm text-ink-muted">
                  Loading customer history...
                </div>
              ) : (
                <>
                  {profileTab === 'overview' && (
                    <div className="space-y-5">
                      {/* Quick Billing & Payment Actions Card */}
                      <div className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
                        <div className="mb-3 flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                            Billing &amp; Share
                          </span>
                          <span className="text-[11px] font-medium text-forest">
                            {latestProfileInvoice ? latestProfileInvoice.invoice_number : 'No invoice yet'}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                          <button
                            type="button"
                            onClick={() => openPaymentModal(latestProfileInvoice)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-forest px-3 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-forest-700"
                          >
                            <CreditCard className="h-3.5 w-3.5" /> Pay / Edit
                          </button>
                          <button
                            type="button"
                            disabled={!latestProfileInvoice}
                            onClick={() => latestProfileInvoice && setPreviewInvoice(latestProfileInvoice)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-forest/20 bg-forest-50 px-3 py-2.5 text-xs font-semibold text-forest hover:bg-forest-100 disabled:opacity-40"
                          >
                            <Eye className="h-3.5 w-3.5" /> View Bill
                          </button>
                          <button
                            type="button"
                            disabled={!latestProfileInvoice}
                            onClick={() =>
                              latestProfileInvoice &&
                              void generateInvoicePDF(latestProfileInvoice, settings, {
                                dailyEntries: profileEntries,
                                payments: profilePayments,
                              })
                            }
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-gold/30 bg-gold-50 px-3 py-2.5 text-xs font-semibold text-gold-600 hover:bg-gold-100 disabled:opacity-40"
                          >
                            <Download className="h-3.5 w-3.5" /> PDF
                          </button>
                          <button
                            type="button"
                            disabled={!latestProfileInvoice}
                            onClick={() =>
                              latestProfileInvoice && void handleWhatsAppShare(latestProfileInvoice)
                            }
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/25 bg-forest-50 px-3 py-2.5 text-xs font-semibold text-status-success hover:bg-forest-100 disabled:opacity-40"
                          >
                            <Share2 className="h-3.5 w-3.5" /> Share PDF
                          </button>
                        </div>
                      </div>

                      {/* Financial Summary Cards */}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
                          <div className="text-xs font-medium text-ink-muted">Total Billed</div>
                          <div className="mt-1.5 text-xl font-bold text-forest">
                            {formatCurrency(profileSummary.totalAmount)}
                          </div>
                          <div className="mt-1 text-[11px] text-ink-muted">
                            {profileSummary.ordersCount} meal entries
                          </div>
                        </div>
                        <div className="rounded-2xl border border-forest-100 bg-forest-50 p-4 shadow-card">
                          <div className="text-xs font-medium text-ink-muted">Total Paid</div>
                          <div className="mt-1.5 text-xl font-bold text-status-success">
                            {formatCurrency(profileSummary.totalPaid)}
                          </div>
                          <div className="mt-1 text-[11px] text-ink-muted">
                            {activeProfilePayments.length} payments
                          </div>
                        </div>
                        <div className="rounded-2xl border border-gold/40 bg-gold-50 p-4 shadow-card">
                          <div className="text-xs font-medium text-ink-muted">
                            {profileSummary.outstanding < 0 ? 'Advance Credit' : 'Outstanding Due'}
                          </div>
                          <div
                            className={`mt-1.5 text-xl font-bold ${
                              profileSummary.outstanding < 0 ? 'text-status-success' : 'text-terracotta'
                            }`}
                          >
                            {formatCurrency(Math.abs(profileSummary.outstanding))}
                          </div>
                          <div className="mt-1 text-[11px] text-ink-muted">
                            {profileSummary.outstanding < 0
                              ? 'Available for future bills'
                              : `${profileInvoices.filter((i) => i.status !== 'revised' && Number(i.remaining_balance) > 0).length} open bills`}
                          </div>
                        </div>
                      </div>

                      {/* Meal-wise Breakdown */}
                      <div className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
                        <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                          Meal-wise Spend
                        </div>
                        <div className="grid grid-cols-3 divide-x divide-ivory-200 text-center">
                          <div className="px-2">
                            <div className="text-xs text-ink-muted">Breakfast</div>
                            <div className="mt-1 text-base font-bold text-ink">
                              {formatCurrency(profileSummary.breakfastTotal)}
                            </div>
                          </div>
                          <div className="px-2">
                            <div className="text-xs text-ink-muted">Lunch</div>
                            <div className="mt-1 text-base font-bold text-ink">
                              {formatCurrency(profileSummary.lunchTotal)}
                            </div>
                          </div>
                          <div className="px-2">
                            <div className="text-xs text-ink-muted">Dinner</div>
                            <div className="mt-1 text-base font-bold text-ink">
                              {formatCurrency(profileSummary.dinnerTotal)}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Contact & Dietary Details */}
                      <div className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
                        <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                          Customer Details
                        </div>
                        <div className="space-y-2.5 text-sm">
                          <div className="flex items-center gap-2.5">
                            <Phone className="h-4 w-4 shrink-0 text-forest" />
                            <span>{profileCustomer.phone || 'Phone not provided'}</span>
                          </div>
                          <div className="flex items-start gap-2.5">
                            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-forest" />
                            <span>{profileCustomer.address || 'Address not provided'}</span>
                          </div>
                          {profileCustomer.notes && (
                            <div className="rounded-xl bg-ivory-50 px-3 py-2 text-xs text-ink-muted">
                              <strong className="text-ink">Dietary / Notes:</strong> {profileCustomer.notes}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Account Management Actions */}
                      <div className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
                        <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                          Manage Customer
                        </div>
                        <div className="grid grid-cols-3 gap-2.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(profileCustomer)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gold-50 py-2.5 text-xs font-semibold text-gold-600 hover:bg-gold-100"
                          >
                            <Edit2 className="h-3.5 w-3.5" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmTarget(profileCustomer)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-ivory-100 py-2.5 text-xs font-semibold text-forest hover:bg-ivory-200"
                          >
                            {profileCustomer.status === 'active' ? (
                              <>
                                <UserX className="h-3.5 w-3.5" /> Pause
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" /> Activate
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(profileCustomer)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-terracotta-50 py-2.5 text-xs font-semibold text-status-error hover:bg-terracotta-50/80"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {(profileTab === 'breakfast' || profileTab === 'lunch' || profileTab === 'dinner') && (
                    <div className="space-y-2.5">
                      {filterMealEntries(profileTab).length === 0 ? (
                        <div className="rounded-2xl border border-ivory-200 bg-white p-6 text-center text-sm text-ink-muted">
                          No {profileTab} history recorded.
                        </div>
                      ) : (
                        filterMealEntries(profileTab).map((e) => (
                          <div key={e.id} className="rounded-2xl border border-ivory-200 bg-white p-3.5 text-xs shadow-card">
                            <div className="flex items-center justify-between font-semibold">
                              <span className="text-ink">{e.entry_date}</span>
                              <span className="text-sm text-forest">{formatCurrency(e.total_amount)}</span>
                            </div>
                            <div className="mt-1.5 text-ink-muted">
                              {(e.daily_entry_items || [])
                                .map((i) => `${i.food_name_snapshot} × ${i.quantity}`)
                                .join(', ')}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {profileTab === 'invoices' && (
                    <div className="space-y-3">
                      {profileInvoices.length === 0 ? (
                        <div className="rounded-2xl border border-ivory-200 bg-white p-6 text-center text-sm text-ink-muted">
                          No monthly invoices generated yet.
                        </div>
                      ) : (
                        profileInvoices.map((inv) => {
                          const invWithCust: MonthlyInvoice = { ...inv, customers: profileCustomer };
                          return (
                            <div key={inv.id} className="rounded-2xl border border-ivory-200 bg-white p-4 text-xs shadow-card">
                              <div className="flex items-center justify-between">
                                <div>
                                  <div className="text-sm font-bold text-forest">{inv.invoice_number}</div>
                                  <div className="mt-0.5 text-ink-muted">
                                    {inv.period_start} to {inv.period_end}
                                  </div>
                                </div>
                                <div className="text-right">
                                  <div className="text-sm font-bold">{formatCurrency(inv.current_charges)}</div>
                                  <div
                                    className={
                                      Number(inv.remaining_balance) < 0
                                        ? 'font-semibold text-status-success'
                                        : 'font-semibold text-terracotta'
                                    }
                                  >
                                    {Number(inv.remaining_balance) < 0
                                      ? `Adv ${formatCurrency(Math.abs(Number(inv.remaining_balance)))}`
                                      : `Due: ${formatCurrency(inv.remaining_balance)}`}
                                  </div>
                                </div>
                              </div>
                              <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-ivory-100 pt-3">
                                <button
                                  type="button"
                                  onClick={() => openPaymentModal(invWithCust)}
                                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-forest py-2 text-[11px] font-semibold text-white hover:bg-forest-700"
                                >
                                  <CreditCard className="h-3 w-3" /> Pay / Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPreviewInvoice(invWithCust)}
                                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-forest-50 py-2 text-[11px] font-semibold text-forest"
                                >
                                  <Eye className="h-3 w-3" /> View
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void generateInvoicePDF(invWithCust, settings, {
                                      dailyEntries: profileEntries,
                                      payments: profilePayments,
                                    })
                                  }
                                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-gold-50 py-2 text-[11px] font-semibold text-gold-600"
                                >
                                  <Download className="h-3 w-3" /> PDF
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleWhatsAppShare(invWithCust)}
                                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-forest-50 py-2 text-[11px] font-semibold text-status-success"
                                >
                                  <Share2 className="h-3 w-3" /> Share
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {profileTab === 'payments' && (
                    <div className="space-y-2.5">
                      {activeProfilePayments.length === 0 ? (
                        <div className="rounded-2xl border border-ivory-200 bg-white p-6 text-center text-sm text-ink-muted">
                          No payments recorded yet.
                        </div>
                      ) : (
                        activeProfilePayments.map((p) => {
                          const pWithCust: Payment = { ...p, customers: profileCustomer };
                          return (
                            <div
                              key={p.id}
                              className="flex items-center justify-between gap-2 rounded-2xl border border-ivory-200 bg-white p-3.5 text-xs shadow-card"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-ink">{p.receipt_number}</div>
                                <div className="mt-0.5 text-ink-muted">
                                  {p.payment_date} • {p.payment_method.replace('_', ' ').toUpperCase()}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="mr-1 text-sm font-bold text-status-success">
                                  {formatCurrency(p.amount)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void generatePaymentReceiptPDF(pWithCust, settings)}
                                  className="rounded-lg p-1.5 text-forest hover:bg-ivory-50"
                                  title="Receipt PDF"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => startEditPayment(pWithCust)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-gold-50 px-2.5 py-1.5 text-[11px] font-semibold text-gold-600"
                                >
                                  <Edit2 className="h-3 w-3" /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setReverseTarget(pWithCust)}
                                  className="rounded-lg p-1.5 text-terracotta hover:bg-terracotta-50"
                                  title="Remove Payment"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Payment Modal inside Customer Profile */}
      {paymentModalOpen && profileCustomer && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between border-b border-ivory-200 pb-3">
              <div>
                <h2 className="flex items-center gap-2 font-serif text-lg font-bold text-forest">
                  <CreditCard className="h-5 w-5" />
                  {editingPayment ? 'Edit Payment' : 'Add Payment'}
                </h2>
                <p className="text-xs text-ink-muted">
                  {profileCustomer.full_name}
                  {paymentInvoiceContext ? ` • ${paymentInvoiceContext.invoice_number}` : ''}
                </p>
              </div>
              <button
                onClick={() => {
                  setEditingPayment(null);
                  setPaymentModalOpen(false);
                }}
                className="rounded-lg p-1 hover:bg-ivory"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSavePayment} className="mt-4 space-y-3.5">
              <div className="rounded-xl bg-gold-50 px-3 py-2 text-xs text-terracotta">
                {profileSummary.outstanding < 0 ? (
                  <>
                    Current Advance Credit:{' '}
                    <strong className="text-status-success">
                      {formatCurrency(Math.abs(profileSummary.outstanding))}
                    </strong>
                  </>
                ) : (
                  <>
                    Remaining Balance Due: <strong>{formatCurrency(profileSummary.outstanding)}</strong>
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
                    onClick={() => setPaymentModalOpen(false)}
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

            {/* Payment History for Editing / Removing */}
            <div className="mt-6 border-t border-ivory-200 pt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Payment History ({activeProfilePayments.length})
              </h3>
              {activeProfilePayments.length === 0 ? (
                <p className="text-xs text-ink-muted">No payments recorded for this customer yet.</p>
              ) : (
                <div className="max-h-52 space-y-2 overflow-y-auto">
                  {activeProfilePayments.map((p) => {
                    const pWithCust: Payment = { ...p, customers: profileCustomer };
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-ivory-200 bg-ivory-50 p-2.5 text-xs"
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
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void generatePaymentReceiptPDF(pWithCust, settings)}
                            className="rounded-lg p-1.5 text-forest hover:bg-white"
                            title="Receipt PDF"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditPayment(pWithCust)}
                            className="inline-flex items-center gap-1 rounded-lg bg-gold-50 px-2 py-1 text-[11px] font-semibold text-gold-600 hover:bg-gold-100"
                          >
                            <Edit2 className="h-3 w-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setReverseTarget(pWithCust)}
                            className="rounded-lg p-1.5 text-terracotta hover:bg-terracotta-50"
                            title="Remove Payment"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Invoice Preview Modal inside Customer Profile */}
      {previewInvoice && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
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
                  onClick={() =>
                    void generateInvoicePDF(previewInvoice, settings, {
                      dailyEntries: profileEntries,
                      payments: profilePayments,
                    })
                  }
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
        title="Remove Payment Record?"
        description={`This will remove receipt ${reverseTarget?.receipt_number} (${formatCurrency(
          reverseTarget?.amount || 0
        )}) and recalculate the customer's bills.`}
        confirmLabel="Remove Payment"
        variant="danger"
        onConfirm={handleReversePayment}
        onCancel={() => setReverseTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={confirmTarget?.status === 'active' ? 'Deactivate Customer?' : 'Reactivate Customer?'}
        description={
          confirmTarget?.status === 'active'
            ? `Deactivating ${confirmTarget?.full_name} will exclude them from future daily meal entry lists while preserving all historical bills, meals, and payments.`
            : `Reactivating ${confirmTarget?.full_name} will include them in future daily meal entries.`
        }
        confirmLabel={confirmTarget?.status === 'active' ? 'Deactivate' : 'Reactivate'}
        variant={confirmTarget?.status === 'active' ? 'warning' : 'primary'}
        onConfirm={handleToggleStatus}
        onCancel={() => setConfirmTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.full_name}?`}
        description="This will permanently delete this customer along with their meal entries, holidays, invoices, and payment history. This action cannot be undone."
        confirmLabel="Delete Permanently"
        variant="danger"
        loading={deleting}
        onConfirm={handleDeleteCustomer}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
