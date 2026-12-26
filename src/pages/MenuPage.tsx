import React, { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Plus, Search, History, Edit2, X, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  deleteFoodItem,
  fetchFoodCategories,
  fetchFoodItems,
  fetchFoodPriceHistory,
  saveFoodItem,
  seedDefaultFoodCategories,
} from '@/services/api';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { formatCurrency } from '@/lib/calculations';
import type { DayOfWeek, FoodCategory, FoodItem, FoodPriceHistory, MealTiming } from '@/types/database';

const DAYS_OF_WEEK: Array<{ id: DayOfWeek; label: string }> = [
  { id: 'mon', label: 'Mon' },
  { id: 'tue', label: 'Tue' },
  { id: 'wed', label: 'Wed' },
  { id: 'thu', label: 'Thu' },
  { id: 'fri', label: 'Fri' },
  { id: 'sat', label: 'Sat' },
  { id: 'sun', label: 'Sun' },
];
const ALL_DAYS: DayOfWeek[] = DAYS_OF_WEEK.map((d) => d.id);

const foodSchema = z.object({
  name: z.string().trim().min(2, 'Food name is required'),
  price: z.coerce.number().min(0, 'Price cannot be negative'),
  unit: z.string().trim().min(1, 'Unit is required (e.g. set, plate, meal)'),
  is_available: z.boolean(),
  description: z.string().optional().nullable(),
  price_change_reason: z.string().optional(),
});

type FoodFormValues = z.infer<typeof foodSchema>;

export function MenuPage() {
  const { isConfigured } = useAuth();
  const [items, setItems] = useState<FoodItem[]>([]);
  const [categories, setCategories] = useState<FoodCategory[]>([]);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [dayFilter, setDayFilter] = useState<'all' | DayOfWeek>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<FoodItem | null>(null);
  const [selectedTimings, setSelectedTimings] = useState<MealTiming[]>(['breakfast']);
  const [selectedDays, setSelectedDays] = useState<DayOfWeek[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [historyItem, setHistoryItem] = useState<FoodItem | null>(null);
  const [priceHistory, setPriceHistory] = useState<FoodPriceHistory[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<FoodItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FoodFormValues>({
    resolver: zodResolver(foodSchema),
    defaultValues: {
      name: '',
      price: 40,
      unit: 'set',
      is_available: true,
      description: '',
      price_change_reason: '',
    },
  });

  const loadMenu = async () => {
    if (!isConfigured) return;
    try {
      const [cats, foods] = await Promise.all([fetchFoodCategories(), fetchFoodItems()]);
      setCategories(cats);
      setItems(foods);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load menu');
    }
  };

  useEffect(() => {
    loadMenu();
  }, [isConfigured]);

  const openAdd = () => {
    setEditingItem(null);
    setSubmitError(null);
    setSelectedTimings(['breakfast']);
    setSelectedDays([]);
    reset({
      name: '',
      price: 40,
      unit: 'set',
      is_available: true,
      description: '',
      price_change_reason: '',
    });
    setModalOpen(true);
  };

  const openEdit = (item: FoodItem) => {
    setEditingItem(item);
    setSubmitError(null);
    setSelectedTimings(item.meal_timings?.length ? item.meal_timings : ['breakfast']);
    setSelectedDays(item.scheduled_days?.length ? item.scheduled_days : []);
    reset({
      name: item.name,
      price: item.price,
      unit: item.unit,
      is_available: item.is_available,
      description: item.description || '',
      price_change_reason: '',
    });
    setModalOpen(true);
  };

  const toggleTiming = (timing: MealTiming) => {
    setSelectedTimings((prev) =>
      prev.includes(timing) ? prev.filter((t) => t !== timing) : [...prev, timing]
    );
  };

  const toggleDay = (day: DayOfWeek) => {
    setSelectedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const onSubmit = async (values: FoodFormValues) => {
    setSubmitError(null);
    if (selectedTimings.length === 0) {
      const msg = 'Select at least one meal timing.';
      setSubmitError(msg);
      toast.error(msg);
      return;
    }
    if (selectedDays.length === 0) {
      const msg = 'Select at least one day (Mon–Sun).';
      setSubmitError(msg);
      toast.error(msg);
      return;
    }
    try {
      let resolvedCategoryId = editingItem?.category_id || categories[0]?.id;
      if (!resolvedCategoryId) {
        const seeded = await seedDefaultFoodCategories();
        setCategories(seeded);
        resolvedCategoryId = seeded[0]?.id;
      }
      if (!resolvedCategoryId) {
        throw new Error('Could not resolve default food category.');
      }
      await saveFoodItem(
        {
          name: values.name,
          category_id: resolvedCategoryId,
          meal_timings: selectedTimings,
          scheduled_days: selectedDays,
          price: values.price,
          unit: values.unit,
          is_available: values.is_available,
          description: values.description || null,
        },
        editingItem || undefined,
        values.price_change_reason
      );
      toast.success(editingItem ? 'Food item updated' : 'Food item added');
      setModalOpen(false);
      await loadMenu();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save food item';
      setSubmitError(msg);
      toast.error(msg);
    }
  };

  const openHistory = async (item: FoodItem) => {
    setHistoryItem(item);
    setPriceHistory([]);
    try {
      const hist = await fetchFoodPriceHistory(item.id);
      setPriceHistory(hist);
    } catch {
      toast.error('Failed to load price history');
    }
  };

  const handleDeleteFood = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteFoodItem(deleteTarget.id);
      toast.success(`${deleteTarget.name} deleted from menu`);
      setDeleteTarget(null);
      await loadMenu();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete food item');
    } finally {
      setDeleting(false);
    }
  };

  const filtered = useMemo(() => {
    return items.filter((it) => {
      if (catFilter !== 'all' && it.category_id !== catFilter) return false;
      if (dayFilter !== 'all') {
        const itemDays = it.scheduled_days?.length ? it.scheduled_days : ALL_DAYS;
        if (!itemDays.includes(dayFilter)) return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        return it.name.toLowerCase().includes(q) || it.food_code.toLowerCase().includes(q);
      }
      return true;
    });
  }, [items, search, catFilter, dayFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest">Food Menu & Pricing</h1>
          <p className="text-sm text-ink-muted">
            Manage vegetarian menu items. Historical meal entries always preserve their price snapshot.
          </p>
        </div>
        <button
          onClick={openAdd}
          disabled={!isConfigured}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-forest-700 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" /> Add Food Item
        </button>
      </div>

      {/* Snapshot Protection Notice */}
      <div className="flex items-center gap-3 rounded-2xl border border-forest-100 bg-forest-50 px-4 py-3 text-xs text-forest">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        <span>
          <strong>Price Snapshot Rule:</strong> Updating a food item price only applies to new daily
          meal entries. Past entries and finalized monthly invoices remain locked at their original price.
        </span>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search menu items..."
            className="w-full rounded-xl border border-ivory-200 bg-ivory-50 py-2 pl-10 pr-4 text-sm focus:border-forest focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="rounded-xl border border-ivory-200 bg-ivory-50 px-3 py-2 text-sm focus:border-forest focus:outline-none"
        >
          <option value="all">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Day of Week Filter */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setDayFilter('all')}
          className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold ${
            dayFilter === 'all'
              ? 'bg-forest text-white'
              : 'border border-ivory-200 bg-white text-ink-muted hover:text-forest'
          }`}
        >
          All Days
        </button>
        {DAYS_OF_WEEK.map((d) => (
          <button
            type="button"
            key={d.id}
            onClick={() => setDayFilter(d.id)}
            className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold ${
              dayFilter === d.id
                ? 'bg-forest text-white'
                : 'border border-ivory-200 bg-white text-ink-muted hover:text-forest'
            }`}
          >
            {d.label}
          </button>
        ))}
      </div>

      {/* Menu Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-ivory-200 bg-white p-8 text-center text-sm text-ink-muted shadow-card">
          No menu items found. Tap <strong>Add Food Item</strong> to add one.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((item) => (
            <div
              key={item.id}
              className={`rounded-2xl border bg-white p-5 shadow-card ${
                item.is_available ? 'border-ivory-200' : 'border-ivory-200 opacity-70'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-[11px] font-semibold text-ink-muted">
                    {item.food_code} • {item.food_categories?.name || 'Menu'}
                  </div>
                  <h3 className="mt-0.5 font-serif text-lg font-bold text-forest">{item.name}</h3>
                </div>
                <div className="text-right">
                  <div className="text-lg font-bold text-forest">{formatCurrency(item.price)}</div>
                  <div className="text-[11px] text-ink-muted">per {item.unit}</div>
                </div>
              </div>

              {item.description && (
                <p className="mt-2 text-xs text-ink-muted">{item.description}</p>
              )}

              <div className="mt-3 flex flex-wrap gap-1.5">
                {(item.meal_timings || []).map((t) => (
                  <span
                    key={t}
                    className="rounded-full bg-gold-50 px-2.5 py-0.5 text-[11px] font-medium capitalize text-terracotta"
                  >
                    {t}
                  </span>
                ))}
                <span
                  className={`ml-auto rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    item.is_available
                      ? 'bg-forest-100 text-forest'
                      : 'bg-ivory-200 text-ink-muted'
                  }`}
                >
                  {item.is_available ? 'Available' : 'Inactive'}
                </span>
              </div>

              <div className="mt-2 text-[11px] text-ink-muted">
                Days:{' '}
                <span className="font-medium text-ink">
                  {!item.scheduled_days || item.scheduled_days.length === 7
                    ? 'All Days (Mon–Sun)'
                    : DAYS_OF_WEEK.filter((d) => item.scheduled_days?.includes(d.id))
                        .map((d) => d.label)
                        .join(', ')}
                </span>
              </div>

              <div className="mt-4 flex items-center justify-end gap-2 border-t border-ivory-100 pt-3">
                <button
                  onClick={() => openHistory(item)}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:bg-ivory"
                >
                  <History className="h-3.5 w-3.5" /> Price History
                </button>
                <button
                  onClick={() => openEdit(item)}
                  className="inline-flex items-center gap-1 rounded-lg bg-ivory px-3 py-1.5 text-xs font-semibold text-forest hover:bg-ivory-200"
                >
                  <Edit2 className="h-3.5 w-3.5" /> Edit
                </button>
                <button
                  onClick={() => setDeleteTarget(item)}
                  className="inline-flex items-center gap-1 rounded-lg bg-terracotta-50 px-2.5 py-1.5 text-xs font-semibold text-status-error hover:bg-terracotta-50/80"
                  title="Delete food item"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between border-b border-ivory-200 pb-3">
              <h2 className="font-serif text-xl font-bold text-forest">
                {editingItem ? `Edit ${editingItem.name}` : 'Add Food Item'}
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

              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Food Name *</label>
                <input
                  {...register('name')}
                  placeholder="e.g., Idly"
                  className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                />
                {errors.name && <p className="mt-1 text-xs text-status-error">{errors.name.message}</p>}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">Price (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    {...register('price')}
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                  />
                  {errors.price && <p className="mt-1 text-xs text-status-error">{errors.price.message}</p>}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">Unit *</label>
                  <input
                    {...register('unit')}
                    placeholder="set / meal / bowl"
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                  />
                  {errors.unit && <p className="mt-1 text-xs text-status-error">{errors.unit.message}</p>}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink">Served In Meal Timings *</label>
                <div className="flex flex-wrap gap-2">
                  {(['breakfast', 'lunch', 'dinner'] as MealTiming[]).map((t) => (
                    <button
                      type="button"
                      key={t}
                      onClick={() => toggleTiming(t)}
                      className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold capitalize ${
                        selectedTimings.includes(t)
                          ? 'bg-forest text-white'
                          : 'border border-ivory-200 bg-ivory-50 text-ink-muted'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-ink">Served On Days (Mon–Sun) *</label>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedDays(selectedDays.length === 7 ? [] : ALL_DAYS)
                    }
                    className="text-[11px] font-semibold text-forest hover:underline"
                  >
                    {selectedDays.length === 7 ? 'Clear All' : 'Select All Days'}
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {DAYS_OF_WEEK.map((d) => (
                    <button
                      type="button"
                      key={d.id}
                      onClick={() => toggleDay(d.id)}
                      className={`rounded-xl py-2 text-xs font-semibold ${
                        selectedDays.includes(d.id)
                          ? 'bg-forest text-white'
                          : 'border border-ivory-200 bg-ivory-50 text-ink-muted'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              {editingItem && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    Price Change Reason (optional)
                  </label>
                  <input
                    {...register('price_change_reason')}
                    placeholder="e.g., Ingredient cost adjustment"
                    className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Description</label>
                <input
                  {...register('description')}
                  className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-sm focus:border-forest focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" {...register('is_available')} className="h-4 w-4 accent-forest" />
                <span>Available for daily meal entry</span>
              </label>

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
                  {isSubmitting ? 'Saving...' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Price History Modal */}
      {historyItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between border-b border-ivory-200 pb-3">
              <h3 className="font-serif text-lg font-bold text-forest">
                Price History: {historyItem.name}
              </h3>
              <button onClick={() => setHistoryItem(null)} className="rounded-lg p-1 hover:bg-ivory">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 max-h-72 space-y-2 overflow-y-auto">
              {priceHistory.length === 0 ? (
                <p className="text-sm text-ink-muted">No price changes recorded yet.</p>
              ) : (
                priceHistory.map((h) => (
                  <div key={h.id} className="rounded-xl border border-ivory-200 bg-ivory-50 p-3 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span>
                        {formatCurrency(h.old_price)} → {formatCurrency(h.new_price)}
                      </span>
                      <span className="text-ink-muted">{h.effective_from.slice(0, 10)}</span>
                    </div>
                    {h.reason && <div className="mt-1 text-ink-muted">{h.reason}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.name}?`}
        description="This removes the dish from your menu. Past daily meal entries and invoices will keep their historical dish name and price snapshot."
        confirmLabel="Delete Dish"
        variant="danger"
        loading={deleting}
        onConfirm={handleDeleteFood}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
