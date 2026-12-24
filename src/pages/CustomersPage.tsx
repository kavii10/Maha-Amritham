import React, { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Plus, Search, UserX, UserCheck, Edit2, X, Phone, MapPin, ChevronRight, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import { useAuth } from '@/contexts/AuthContext';
import {
  deleteCustomer,
  fetchCustomerHistory,
  fetchCustomers,
  toggleCustomerStatus,
  upsertCustomer,
} from '@/services/api';
import { formatCurrency, getLatestInvoicesByCustomer } from '@/lib/calculations';
import type { Customer, DailyEntry, MealTiming, MonthlyInvoice, Payment } from '@/types/database';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

const customerSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required'),
  phone: z.string().trim().optional().nullable(),
  alternate_phone: z.string().trim().optional().nullable(),
  address: z.string().trim().optional().nullable(),
  joining_date: z.string().optional(),
  status: z.enum(['active', 'inactive']),
  notes: z.string().trim().optional().nullable(),
});

type CustomerFormValues = z.infer<typeof customerSchema>;

export function CustomersPage() {
  const { isConfigured } = useAuth();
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
      alternate_phone: '',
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
      phone: c.phone,
      alternate_phone: c.alternate_phone || '',
      address: c.address,
      joining_date: c.joining_date,
      status: c.status,
      notes: c.notes || '',
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: CustomerFormValues) => {
    setSubmitError(null);
    try {
      await upsertCustomer(
        {
          full_name: values.full_name,
          phone: values.phone || '',
          alternate_phone: values.alternate_phone || null,
          address: values.address || '',
          joining_date: values.joining_date || format(new Date(), 'yyyy-MM-dd'),
          status: values.status,
          notes: values.notes || null,
        },
        editingCustomer?.id
      );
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
    const outstanding = latestInv ? Number(latestInv.remaining_balance || 0) : 0;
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
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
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
                    placeholder="e.g., Lakshmi Narayanan"
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                  />
                  {errors.full_name && <p className="mt-1 text-xs text-status-error">{errors.full_name.message}</p>}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">Phone Number</label>
                  <input
                    type="tel"
                    {...register('phone')}
                    placeholder="Optional"
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                  />
                  {errors.phone && <p className="mt-1 text-xs text-status-error">{errors.phone.message}</p>}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">Alternate Phone</label>
                  <input
                    type="tel"
                    {...register('alternate_phone')}
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                  />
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
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Address</label>
                <textarea
                  rows={2}
                  {...register('address')}
                  placeholder="Optional (door no, street, area)"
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
          <div className="safe-bottom flex h-full w-full max-w-2xl flex-col bg-white shadow-elevated">
            <div className="safe-top flex items-center justify-between border-b border-ivory-200 bg-forest px-6 py-4 text-white dark:border-[#272730] dark:bg-[#0D0D10]">
              <div>
                <h2 className="font-serif text-xl font-bold">{profileCustomer.full_name}</h2>
              </div>
              <button onClick={() => setProfileCustomer(null)} className="rounded-lg p-1.5 hover:bg-white/10">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="no-scrollbar flex gap-2 overflow-x-auto border-b border-ivory-200 bg-ivory-50 px-4 py-3 sm:px-6">
              {(['overview', 'breakfast', 'lunch', 'dinner', 'invoices', 'payments'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setProfileTab(t)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
                    profileTab === t ? 'bg-forest text-white' : 'text-ink-muted hover:bg-ivory-200'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {profileLoading ? (
                <p className="text-sm text-ink-muted">Loading customer history...</p>
              ) : (
                <>
                  {profileTab === 'overview' && (
                    <div className="space-y-4">
                      {/* Inside Profile Actions: Edit, Pause/Activate, Delete */}
                      <div className="grid grid-cols-3 gap-2">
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
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-ivory-50 py-2.5 text-xs font-semibold text-forest hover:bg-ivory-200"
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

                      {/* Financial Summary Cards */}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="rounded-2xl border border-ivory-200 bg-ivory-50 p-4">
                          <div className="text-xs font-medium text-ink-muted">Total Amount</div>
                          <div className="mt-1 text-xl font-bold text-forest">
                            {formatCurrency(profileSummary.totalAmount)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-ink-muted">
                            {profileSummary.ordersCount} meal entries
                          </div>
                        </div>
                        <div className="rounded-2xl border border-forest-100 bg-forest-50 p-4">
                          <div className="text-xs font-medium text-ink-muted">Total Paid</div>
                          <div className="mt-1 text-xl font-bold text-status-success">
                            {formatCurrency(profileSummary.totalPaid)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-ink-muted">
                            {profilePayments.filter((p) => p.status === 'completed').length} payments
                          </div>
                        </div>
                        <div className="rounded-2xl border border-gold/40 bg-gold-50 p-4">
                          <div className="text-xs font-medium text-ink-muted">
                            {profileSummary.outstanding < 0 ? 'Advance Credit' : 'Outstanding Balance'}
                          </div>
                          <div
                            className={`mt-1 text-xl font-bold ${
                              profileSummary.outstanding < 0 ? 'text-status-success' : 'text-terracotta'
                            }`}
                          >
                            {formatCurrency(Math.abs(profileSummary.outstanding))}
                          </div>
                          <div className="mt-0.5 text-[11px] text-ink-muted">
                            {profileSummary.outstanding < 0
                              ? 'Available for future bills'
                              : `${profileInvoices.filter((i) => i.status !== 'revised' && Number(i.remaining_balance) > 0).length} open bills`}
                          </div>
                        </div>
                      </div>

                      {/* Meal-wise Breakdown */}
                      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-ivory-200 bg-white p-3 text-center text-xs">
                        <div>
                          <div className="text-ink-muted">Breakfast</div>
                          <div className="mt-0.5 font-bold text-ink">
                            {formatCurrency(profileSummary.breakfastTotal)}
                          </div>
                        </div>
                        <div className="border-x border-ivory-100">
                          <div className="text-ink-muted">Lunch</div>
                          <div className="mt-0.5 font-bold text-ink">
                            {formatCurrency(profileSummary.lunchTotal)}
                          </div>
                        </div>
                        <div>
                          <div className="text-ink-muted">Dinner</div>
                          <div className="mt-0.5 font-bold text-ink">
                            {formatCurrency(profileSummary.dinnerTotal)}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2 rounded-2xl border border-ivory-200 p-4 text-sm">
                        <div className="flex items-center gap-2">
                          <Phone className="h-4 w-4 text-forest" />
                          <span>{profileCustomer.phone || 'Not provided'}</span>
                          {profileCustomer.alternate_phone && (
                            <span className="text-ink-muted">/ {profileCustomer.alternate_phone}</span>
                          )}
                        </div>
                        <div className="flex items-start gap-2">
                          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-forest" />
                          <span>{profileCustomer.address || 'Not provided'}</span>
                        </div>
                        <div className="text-xs text-ink-muted">
                          Joined: {profileCustomer.joining_date} • Status:{' '}
                          <span className="font-semibold capitalize text-ink">{profileCustomer.status}</span> • Notes:{' '}
                          {profileCustomer.notes || 'None'}
                        </div>
                      </div>
                    </div>
                  )}

                  {(profileTab === 'breakfast' || profileTab === 'lunch' || profileTab === 'dinner') && (
                    <div className="space-y-2">
                      {filterMealEntries(profileTab).length === 0 ? (
                        <p className="text-sm text-ink-muted">No {profileTab} history recorded.</p>
                      ) : (
                        filterMealEntries(profileTab).map((e) => (
                          <div key={e.id} className="rounded-xl border border-ivory-200 p-3 text-xs">
                            <div className="flex justify-between font-semibold">
                              <span>{e.entry_date}</span>
                              <span className="text-forest">{formatCurrency(e.total_amount)}</span>
                            </div>
                            <div className="mt-1 text-ink-muted">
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
                    <div className="space-y-2">
                      {profileInvoices.length === 0 ? (
                        <p className="text-sm text-ink-muted">No monthly invoices generated yet.</p>
                      ) : (
                        profileInvoices.map((inv) => (
                          <div key={inv.id} className="flex items-center justify-between rounded-xl border border-ivory-200 p-3 text-xs">
                            <div>
                              <div className="font-semibold text-forest">{inv.invoice_number}</div>
                              <div className="text-ink-muted">
                                {inv.period_start} to {inv.period_end}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-semibold">{formatCurrency(inv.current_charges)}</div>
                              <div className="text-terracotta">Due: {formatCurrency(inv.remaining_balance)}</div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {profileTab === 'payments' && (
                    <div className="space-y-2">
                      {profilePayments.length === 0 ? (
                        <p className="text-sm text-ink-muted">No payments recorded yet.</p>
                      ) : (
                        profilePayments.map((p) => (
                          <div key={p.id} className="flex items-center justify-between rounded-xl border border-ivory-200 p-3 text-xs">
                            <div>
                              <div className="font-semibold">{p.receipt_number}</div>
                              <div className="text-ink-muted">
                                {p.payment_date} • {p.payment_method.toUpperCase()}
                              </div>
                            </div>
                            <div className="font-bold text-status-success">{formatCurrency(p.amount)}</div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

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
