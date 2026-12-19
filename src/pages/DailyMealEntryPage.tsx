import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { addDays, format, parseISO, subDays } from 'date-fns';
import { toast } from 'sonner';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Save,
  Lock,
  Unlock,
  Copy,
  Trash2,
  Search,
  CheckSquare,
  AlertTriangle,
  FileCheck2,
  Minus,
  Plus,
  X,
  LayoutGrid,
  Table as TableIcon,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchCustomerHolidays,
  fetchCustomers,
  fetchDailyEntriesForDate,
  fetchFoodItems,
  fetchHolidays,
  fetchMealSessionsByDate,
  saveBulkMealEntries,
  updateMealSessionStatus,
} from '@/services/api';
import {
  calculateBulkMatrixTotals,
  formatCurrency,
  isMealHolidayForBusiness,
} from '@/lib/calculations';
import type {
  Customer,
  CustomerHoliday,
  DailyEntry,
  FoodItem,
  Holiday,
  MealSession,
  MealSessionStatus,
  MealTiming,
} from '@/types/database';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

export function DailyMealEntryPage() {
  const { isConfigured, settings } = useAuth();
  const [selectedDate, setSelectedDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [mealTiming, setMealTiming] = useState<MealTiming>('breakfast');

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [foodItems, setFoodItems] = useState<FoodItem[]>([]);
  const [sessions, setSessions] = useState<MealSession[]>([]);
  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [customerHolidays, setCustomerHolidays] = useState<CustomerHoliday[]>([]);

  // Matrix state: quantities[customerId][foodItemId] = number
  const [quantities, setQuantities] = useState<Record<string, Record<string, number>>>({});
  const [priceSnapshots, setPriceSnapshots] = useState<Record<string, Record<string, number>>>({});
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState(false);

  // Filters & Selection
  const [search, setSearch] = useState('');
  const [entryFilter, setEntryFilter] = useState<'all' | 'with_entries' | 'without_entries'>('all');
  const [selectedCustomers, setSelectedCustomers] = useState<Set<string>>(new Set());
  const [bulkFoodId, setBulkFoodId] = useState('');
  const [bulkQty, setBulkQty] = useState(1);

  // View mode: default to mobile-friendly cards on narrow screens, matrix on tablets/desktops
  const [viewMode, setViewMode] = useState<'cards' | 'matrix'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'cards' : 'matrix'
  );

  // Modals
  const [saving, setSaving] = useState(false);
  const [summaryModalOpen, setSummaryModalOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmCloseSessionOpen, setConfirmCloseSessionOpen] = useState(false);

  const loadData = useCallback(async () => {
    if (!isConfigured) return;
    try {
      const [custs, foods, sess, dayEntries, hols, custHols] = await Promise.all([
        fetchCustomers(),
        fetchFoodItems(),
        fetchMealSessionsByDate(selectedDate),
        fetchDailyEntriesForDate(selectedDate),
        fetchHolidays(selectedDate, selectedDate),
        fetchCustomerHolidays(),
      ]);
      setCustomers(custs.filter((c) => c.status === 'active'));
      setFoodItems(foods);
      setSessions(sess);
      setEntries(dayEntries);
      setHolidays(hols.filter((h) => h.status === 'active'));
      setCustomerHolidays(custHols.filter((ch) => ch.status === 'active'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load daily meal data');
    }
  }, [isConfigured, selectedDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Foods for active meal timing
  const activeFoods = useMemo(() => {
    const list = foodItems.filter(
      (f) => f.is_available && (f.meal_timings || []).includes(mealTiming)
    );
    return list;
  }, [foodItems, mealTiming]);

  useEffect(() => {
    if (activeFoods.length > 0 && !activeFoods.some((f) => f.id === bulkFoodId)) {
      setBulkFoodId(activeFoods[0].id);
    }
  }, [activeFoods, bulkFoodId]);

  // Populate matrix when entries or mealTiming changes
  useEffect(() => {
    const nextQty: Record<string, Record<string, number>> = {};
    const nextPrices: Record<string, Record<string, number>> = {};

    const timingEntries = entries.filter(
      (e) => e.meal_timing === mealTiming && e.status !== 'cancelled'
    );

    for (const entry of timingEntries) {
      nextQty[entry.customer_id] = {};
      nextPrices[entry.customer_id] = {};
      for (const item of entry.daily_entry_items || []) {
        nextQty[entry.customer_id][item.food_item_id] = Number(item.quantity);
        nextPrices[entry.customer_id][item.food_item_id] = Number(item.unit_price_snapshot);
      }
    }
    setQuantities(nextQty);
    setPriceSnapshots(nextPrices);
    setHasUnsavedDraft(false);
    setSelectedCustomers(new Set());
  }, [entries, mealTiming]);

  const currentSession = useMemo(
    () => sessions.find((s) => s.meal_timing === mealTiming),
    [sessions, mealTiming]
  );

  const sessionStatus: MealSessionStatus = currentSession?.status || 'not_started';
  const isClosed = sessionStatus === 'closed';
  const isBusinessHoliday = useMemo(
    () => isMealHolidayForBusiness(holidays, selectedDate, mealTiming),
    [holidays, selectedDate, mealTiming]
  );

  const customerHolidayMap = useMemo(() => {
    const set = new Set<string>();
    for (const ch of customerHolidays) {
      if (
        selectedDate >= ch.start_date &&
        selectedDate <= ch.end_date &&
        (ch.meal_timing === 'all' || ch.meal_timing === mealTiming)
      ) {
        set.add(ch.customer_id);
      }
    }
    return set;
  }, [customerHolidays, selectedDate, mealTiming]);

  const matrixTotals = useMemo(
    () =>
      calculateBulkMatrixTotals(
        customers.map((c) => c.id),
        activeFoods,
        quantities,
        priceSnapshots
      ),
    [customers, activeFoods, quantities, priceSnapshots]
  );

  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      if (search.trim()) {
        const q = search.toLowerCase();
        if (
          !c.full_name.toLowerCase().includes(q) &&
          !c.customer_code.toLowerCase().includes(q) &&
          !c.phone.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      const total = matrixTotals.customerTotals[c.id] || 0;
      if (entryFilter === 'with_entries' && total <= 0) return false;
      if (entryFilter === 'without_entries' && total > 0) return false;
      return true;
    });
  }, [customers, search, entryFilter, matrixTotals.customerTotals]);

  const setCellQuantity = (customerId: string, foodId: string, value: number) => {
    if (isClosed || isBusinessHoliday || customerHolidayMap.has(customerId)) return;
    const safeVal = Math.max(0, Number.isFinite(value) ? value : 0);
    setQuantities((prev) => ({
      ...prev,
      [customerId]: {
        ...(prev[customerId] || {}),
        [foodId]: safeVal,
      },
    }));
    setHasUnsavedDraft(true);
  };

  const toggleSelectAll = () => {
    const eligible = filteredCustomers.filter((c) => !customerHolidayMap.has(c.id));
    if (selectedCustomers.size === eligible.length && eligible.length > 0) {
      setSelectedCustomers(new Set());
    } else {
      setSelectedCustomers(new Set(eligible.map((c) => c.id)));
    }
  };

  const toggleSelectCustomer = (id: string) => {
    setSelectedCustomers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const applyBulkToSelected = () => {
    if (selectedCustomers.size === 0) {
      toast.error('Select at least one customer first.');
      return;
    }
    if (!bulkFoodId) return;
    setQuantities((prev) => {
      const next = { ...prev };
      for (const cid of selectedCustomers) {
        if (customerHolidayMap.has(cid)) continue;
        next[cid] = { ...(next[cid] || {}), [bulkFoodId]: Math.max(0, bulkQty) };
      }
      return next;
    });
    setHasUnsavedDraft(true);
    toast.success(`Applied quantity ${bulkQty} to ${selectedCustomers.size} customers (unsaved draft).`);
  };

  const copyFromPreviousDay = async () => {
    if (!isConfigured || isClosed || isBusinessHoliday) return;
    const prevDate = format(subDays(parseISO(selectedDate), 1), 'yyyy-MM-dd');
    try {
      const prevEntries = await fetchDailyEntriesForDate(prevDate, mealTiming);
      const validPrev = prevEntries.filter((e) => e.status !== 'cancelled');
      if (validPrev.length === 0) {
        toast.info(`No saved ${mealTiming} entries found on ${prevDate}.`);
        return;
      }
      const draftQty: Record<string, Record<string, number>> = { ...quantities };
      for (const entry of validPrev) {
        if (customerHolidayMap.has(entry.customer_id)) continue;
        draftQty[entry.customer_id] = {};
        for (const item of entry.daily_entry_items || []) {
          draftQty[entry.customer_id][item.food_item_id] = Number(item.quantity);
        }
      }
      setQuantities(draftQty);
      setHasUnsavedDraft(true);
      toast.success(`Loaded ${prevDate} quantities as DRAFT. Review and click "Save Entries" to commit.`);
    } catch (err) {
      toast.error('Failed to copy previous day entries');
    }
  };

  const copyCustomerSelectionToSelected = (sourceCustomerId: string) => {
    if (selectedCustomers.size === 0) {
      toast.error('Select target customers using checkboxes first.');
      return;
    }
    const sourceRow = quantities[sourceCustomerId] || {};
    setQuantities((prev) => {
      const next = { ...prev };
      for (const cid of selectedCustomers) {
        if (!customerHolidayMap.has(cid)) {
          next[cid] = { ...sourceRow };
        }
      }
      return next;
    });
    setHasUnsavedDraft(true);
    toast.success('Copied meal selection to selected customers (draft).');
  };

  const clearSelectedOrAll = (all: boolean) => {
    setQuantities((prev) => {
      if (all) return {};
      const next = { ...prev };
      for (const cid of selectedCustomers) {
        delete next[cid];
      }
      return next;
    });
    setHasUnsavedDraft(true);
    setConfirmClearOpen(false);
    toast.info(all ? 'Cleared all quantities in draft.' : 'Cleared selected customer rows in draft.');
  };

  const handleSave = async (targetStatus: 'draft' | 'saved') => {
    if (!isConfigured) return;
    if (isBusinessHoliday) {
      toast.error('Cannot save entries on a business holiday.');
      return;
    }
    setSaving(true);
    try {
      const payloadEntries = customers
        .filter((c) => !customerHolidayMap.has(c.id))
        .map((c) => {
          const row = quantities[c.id] || {};
          const items = activeFoods
            .map((f) => ({
              food_item_id: f.id,
              food_name: f.name,
              quantity: Number(row[f.id] || 0),
              unit_price: priceSnapshots[c.id]?.[f.id] ?? f.price,
            }))
            .filter((it) => it.quantity > 0);
          return { customer_id: c.id, items };
        });

      await saveBulkMealEntries({
        entryDate: selectedDate,
        mealTiming,
        status: targetStatus,
        entries: payloadEntries,
      });

      toast.success(
        targetStatus === 'draft'
          ? 'Meal entries saved as Draft'
          : `Saved ${mealTiming} entries for ${selectedDate}`
      );
      setHasUnsavedDraft(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save bulk meal entries');
    } finally {
      setSaving(false);
    }
  };

  const handleCloseMealTiming = async () => {
    try {
      await updateMealSessionStatus(selectedDate, mealTiming, 'closed');
      toast.success(`${mealTiming} closed and locked for ${selectedDate}.`);
      setConfirmCloseSessionOpen(false);
      setSummaryModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to close meal timing');
    }
  };

  const handleReopenSession = async () => {
    try {
      await updateMealSessionStatus(selectedDate, mealTiming, 'saved', 'Authorized reopening by owner');
      toast.success(`${mealTiming} reopened for authorized editing.`);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to reopen session');
    }
  };

  // Daily Summary calculations for modal
  const dailySummary = useMemo(() => {
    const byTiming = { breakfast: 0, lunch: 0, dinner: 0 };
    for (const e of entries) {
      if (e.status !== 'cancelled') {
        byTiming[e.meal_timing] += Number(e.total_amount);
      }
    }
    const threshold = settings?.high_quantity_warning_threshold ?? 10;
    const highQtyWarnings: string[] = [];
    for (const c of customers) {
      const row = quantities[c.id] || {};
      for (const f of activeFoods) {
        if ((row[f.id] || 0) >= threshold) {
          highQtyWarnings.push(`${c.full_name}: ${row[f.id]} × ${f.name}`);
        }
      }
    }
    return {
      ...byTiming,
      total: byTiming.breakfast + byTiming.lunch + byTiming.dinner,
      highQtyWarnings,
    };
  }, [entries, customers, quantities, activeFoods, settings]);

  return (
    <div className="space-y-5">
      {/* Header & Date Controls */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card lg:flex-row lg:items-center">
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest">Daily Bulk Meal Entry</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span>Active Customers: <strong className="text-ink">{customers.length}</strong></span>
            <span>•</span>
            <span>Entered: <strong className="text-forest">{matrixTotals.customersWithEntries}</strong></span>
            <span>•</span>
            <span>
              Status:{' '}
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                  sessionStatus === 'closed'
                    ? 'bg-forest text-white'
                    : sessionStatus === 'saved'
                    ? 'bg-forest-100 text-forest'
                    : sessionStatus === 'draft'
                    ? 'bg-gold-100 text-terracotta'
                    : 'bg-ivory-200 text-ink-muted'
                }`}
              >
                {hasUnsavedDraft ? 'Unsaved Edits' : sessionStatus.replace('_', ' ')}
              </span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setSelectedDate(format(subDays(parseISO(selectedDate), 1), 'yyyy-MM-dd'))}
            className="rounded-xl border border-ivory-200 p-2 hover:bg-ivory"
            title="Previous Day"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="relative flex items-center">
            <CalendarIcon className="pointer-events-none absolute left-3 h-4 w-4 text-forest" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-xl border border-ivory-200 bg-ivory-50 py-2 pl-9 pr-3 text-sm font-medium text-forest focus:border-forest focus:outline-none"
            />
          </div>
          <button
            onClick={() => setSelectedDate(format(addDays(parseISO(selectedDate), 1), 'yyyy-MM-dd'))}
            className="rounded-xl border border-ivory-200 p-2 hover:bg-ivory"
            title="Next Day"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            onClick={() => setSelectedDate(format(new Date(), 'yyyy-MM-dd'))}
            className="rounded-xl border border-ivory-200 bg-ivory-50 px-3 py-2 text-xs font-semibold text-forest hover:bg-ivory-200"
          >
            Today
          </button>
        </div>
      </div>

      {/* Meal Timing Tabs & View Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="grid grid-cols-3 rounded-2xl border border-ivory-200 bg-white p-1 shadow-card sm:flex">
          {(['breakfast', 'lunch', 'dinner'] as MealTiming[]).map((t) => {
            const isHol = isMealHolidayForBusiness(holidays, selectedDate, t);
            return (
              <button
                key={t}
                onClick={() => setMealTiming(t)}
                className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold capitalize transition-colors sm:px-5 sm:text-sm ${
                  mealTiming === t
                    ? 'bg-forest text-white shadow-sm'
                    : 'text-ink-muted hover:text-forest'
                }`}
              >
                <span>{t}</span>
                {isHol && (
                  <span className="rounded-full bg-gold px-1.5 py-0.5 text-[9px] font-bold text-forest-800 sm:px-2 sm:text-[10px]">
                    HOLIDAY
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
          <div className="rounded-xl border border-ivory-200 bg-white px-3 py-2 text-xs shadow-card sm:px-4 sm:text-sm">
            <span className="text-ink-muted">Revenue: </span>
            <strong className="text-forest">{formatCurrency(matrixTotals.totalRevenue)}</strong>
          </div>
          <div className="inline-flex rounded-xl border border-ivory-200 bg-white p-0.5 shadow-card">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                viewMode === 'cards' ? 'bg-forest text-white' : 'text-ink-muted'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Cards
            </button>
            <button
              type="button"
              onClick={() => setViewMode('matrix')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                viewMode === 'matrix' ? 'bg-forest text-white' : 'text-ink-muted'
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" /> Table
            </button>
          </div>
          <button
            onClick={() => setSummaryModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-forest bg-white px-3 py-2 text-xs font-semibold text-forest hover:bg-forest-50"
          >
            <FileCheck2 className="h-4 w-4" /> Summary & Close
          </button>
          {isClosed && (
            <button
              onClick={handleReopenSession}
              className="inline-flex items-center gap-1.5 rounded-xl bg-terracotta px-3 py-2 text-xs font-semibold text-white hover:bg-terracotta-700"
            >
              <Unlock className="h-4 w-4" /> Reopen
            </button>
          )}
        </div>
      </div>

      {/* Business Holiday Banner */}
      {isBusinessHoliday && (
        <div className="flex items-center gap-3 rounded-2xl border border-gold bg-gold-50 p-4 text-sm text-terracotta">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <div>
            <strong>HOLIDAY ACTIVE:</strong> {mealTiming.toUpperCase()} on {selectedDate} is marked as a
            business holiday. Meal entries are disabled and zero charges will be generated.
          </div>
        </div>
      )}

      {/* Bulk Toolbar & Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer..."
              className="w-full rounded-xl border border-ivory-200 bg-ivory-50 py-2 pl-9 pr-3 text-xs focus:border-forest focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: 'All Active' },
                { id: 'with_entries', label: 'With Entries' },
                { id: 'without_entries', label: 'Without Entries' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                onClick={() => setEntryFilter(f.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium ${
                  entryFilter === f.id
                    ? 'bg-forest text-white'
                    : 'border border-ivory-200 bg-ivory-50 text-ink'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Bulk Action Controls */}
        {!isClosed && !isBusinessHoliday && (
          <div className="flex flex-wrap items-center gap-2 border-t border-ivory-100 pt-3">
            <button
              onClick={toggleSelectAll}
              className="inline-flex items-center gap-1.5 rounded-xl border border-ivory-200 bg-ivory-50 px-3 py-1.5 text-xs font-medium hover:bg-ivory-200"
            >
              <CheckSquare className="h-3.5 w-3.5 text-forest" />
              {selectedCustomers.size > 0 ? `Selected (${selectedCustomers.size})` : 'Select All'}
            </button>

            <div className="flex items-center gap-1.5 rounded-xl border border-ivory-200 bg-ivory-50 px-2 py-1">
              <select
                value={bulkFoodId}
                onChange={(e) => setBulkFoodId(e.target.value)}
                className="bg-transparent text-xs font-medium focus:outline-none"
              >
                {activeFoods.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                value={bulkQty}
                onChange={(e) => setBulkQty(Number(e.target.value))}
                className="w-12 rounded-lg border border-ivory-200 bg-white px-1.5 py-0.5 text-center text-xs"
              />
              <button
                onClick={applyBulkToSelected}
                className="rounded-lg bg-forest px-2.5 py-1 text-xs font-semibold text-white hover:bg-forest-700"
              >
                Apply
              </button>
            </div>

            <button
              onClick={copyFromPreviousDay}
              className="inline-flex items-center gap-1.5 rounded-xl border border-ivory-200 bg-white px-3 py-1.5 text-xs font-medium text-forest hover:bg-ivory-50"
            >
              <Copy className="h-3.5 w-3.5" /> Copy Previous Day
            </button>

            <button
              onClick={() => setConfirmClearOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-ivory-200 bg-white px-3 py-1.5 text-xs font-medium text-terracotta hover:bg-terracotta-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear {selectedCustomers.size > 0 ? 'Selected' : 'All'}
            </button>
          </div>
        )}
      </div>

      {/* Mobile-Optimized Customer Card View OR Desktop Sticky Matrix */}
      {viewMode === 'cards' ? (
        <div className="space-y-3">
          {filteredCustomers.length === 0 ? (
            <div className="rounded-2xl border border-ivory-200 bg-white p-8 text-center text-sm text-ink-muted shadow-card">
              No active customers match the current filter.
            </div>
          ) : (
            filteredCustomers.map((c) => {
              const onHoliday = customerHolidayMap.has(c.id);
              const rowTotal = matrixTotals.customerTotals[c.id] || 0;
              const rowDisabled = isClosed || isBusinessHoliday || onHoliday;

              return (
                <div
                  key={c.id}
                  className={`rounded-2xl border p-4 shadow-card ${
                    onHoliday
                      ? 'border-purple-200 bg-purple-50/60'
                      : rowTotal === 0
                      ? 'border-gold/50 bg-gold-50/20'
                      : 'border-ivory-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 border-b border-ivory-100 pb-3">
                    <label className="flex min-w-0 items-start gap-2.5">
                      <input
                        type="checkbox"
                        disabled={rowDisabled}
                        checked={selectedCustomers.has(c.id)}
                        onChange={() => toggleSelectCustomer(c.id)}
                        className="mt-1 h-4 w-4 shrink-0 accent-forest"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-ink">{c.full_name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                          <span className="font-mono">{c.customer_code}</span>
                          {onHoliday && (
                            <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700">
                              INDIVIDUAL HOLIDAY
                            </span>
                          )}
                        </div>
                      </div>
                    </label>
                    <div className="shrink-0 text-right">
                      <div className="text-[10px] uppercase text-ink-muted">Total</div>
                      <div className="text-base font-bold text-forest">{formatCurrency(rowTotal)}</div>
                    </div>
                  </div>

                  <div className="mt-3 space-y-2">
                    {activeFoods.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        No food items configured for {mealTiming}.
                      </p>
                    ) : (
                      activeFoods.map((food) => {
                        const qty = quantities[c.id]?.[food.id] ?? 0;
                        return (
                          <div
                            key={food.id}
                            className="flex items-center justify-between gap-2 rounded-xl bg-ivory-50 px-3 py-2"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-ink">{food.name}</div>
                              <div className="text-[11px] text-ink-muted">
                                {formatCurrency(food.price)} / {food.unit}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                disabled={rowDisabled || qty <= 0}
                                onClick={() => setCellQuantity(c.id, food.id, qty - 1)}
                                className="flex h-9 w-9 items-center justify-center rounded-xl border border-ivory-200 bg-white text-ink hover:bg-ivory disabled:opacity-30"
                                aria-label={`Decrease ${food.name}`}
                              >
                                <Minus className="h-4 w-4" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                step="1"
                                disabled={rowDisabled}
                                value={qty}
                                onChange={(e) => setCellQuantity(c.id, food.id, Number(e.target.value))}
                                className="h-9 w-12 rounded-xl border border-ivory-200 bg-white text-center text-sm font-bold text-ink focus:border-forest focus:outline-none disabled:bg-ivory-100"
                              />
                              <button
                                type="button"
                                disabled={rowDisabled}
                                onClick={() => setCellQuantity(c.id, food.id, qty + 1)}
                                className="flex h-9 w-9 items-center justify-center rounded-xl border border-forest/30 bg-forest-50 text-forest hover:bg-forest-100 disabled:opacity-30"
                                aria-label={`Increase ${food.name}`}
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {!rowDisabled && rowTotal > 0 && selectedCustomers.size > 0 && (
                    <button
                      type="button"
                      onClick={() => copyCustomerSelectionToSelected(c.id)}
                      className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-forest/30 bg-forest-50 py-2 text-xs font-semibold text-forest"
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy Selection to {selectedCustomers.size} Selected
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* Bulk Entry Matrix Table */
        <div className="overflow-hidden rounded-2xl border border-ivory-200 bg-white shadow-card">
          <div className="max-h-[540px] overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-20 bg-forest text-white">
                <tr>
                  <th className="sticky left-0 z-30 min-w-[210px] border-r border-white/15 bg-forest px-4 py-3 font-semibold">
                    Customer ({filteredCustomers.length})
                  </th>
                  {activeFoods.map((food) => (
                    <th key={food.id} className="min-w-[130px] border-r border-white/10 px-3 py-3 text-center">
                      <div className="font-semibold">{food.name}</div>
                      <div className="text-[10px] font-normal text-gold">
                        {formatCurrency(food.price)} / {food.unit}
                      </div>
                    </th>
                  ))}
                  <th className="sticky right-0 z-30 min-w-[110px] bg-forest-800 px-4 py-3 text-right font-semibold">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-100">
                {filteredCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={activeFoods.length + 2} className="px-4 py-10 text-center text-ink-muted">
                      No active customers match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredCustomers.map((c) => {
                    const onHoliday = customerHolidayMap.has(c.id);
                    const rowTotal = matrixTotals.customerTotals[c.id] || 0;
                    const rowDisabled = isClosed || isBusinessHoliday || onHoliday;

                    return (
                      <tr
                        key={c.id}
                        className={`${
                          onHoliday
                            ? 'bg-purple-50/60'
                            : rowTotal === 0
                            ? 'bg-gold-50/30'
                            : 'bg-white hover:bg-ivory-50'
                        }`}
                      >
                        <td className="sticky left-0 z-10 border-r border-ivory-200 bg-inherit px-4 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                disabled={rowDisabled}
                                checked={selectedCustomers.has(c.id)}
                                onChange={() => toggleSelectCustomer(c.id)}
                                className="h-3.5 w-3.5 accent-forest"
                              />
                              <div>
                                <div className="font-semibold text-ink">{c.full_name}</div>
                                <div className="text-[10px] text-ink-muted">
                                  {c.customer_code}
                                  {onHoliday && (
                                    <span className="ml-1.5 rounded bg-purple-100 px-1.5 py-0.5 font-semibold text-purple-700">
                                      INDIVIDUAL HOLIDAY
                                    </span>
                                  )}
                                </div>
                              </div>
                            </label>
                            {!rowDisabled && rowTotal > 0 && selectedCustomers.size > 0 && (
                              <button
                                onClick={() => copyCustomerSelectionToSelected(c.id)}
                                title="Copy this customer's row to selected customers"
                                className="rounded p-1 text-forest hover:bg-forest-50"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>

                        {activeFoods.map((food) => {
                          const qty = quantities[c.id]?.[food.id] ?? 0;
                          return (
                            <td key={food.id} className="border-r border-ivory-100 px-2 py-2 text-center">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={rowDisabled || qty <= 0}
                                  onClick={() => setCellQuantity(c.id, food.id, qty - 1)}
                                  className="rounded-lg border border-ivory-200 p-1 text-ink-muted hover:bg-ivory disabled:opacity-30"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <input
                                  type="number"
                                  min={0}
                                  step="1"
                                  disabled={rowDisabled}
                                  value={qty}
                                  onChange={(e) => setCellQuantity(c.id, food.id, Number(e.target.value))}
                                  className="w-12 rounded-lg border border-ivory-200 bg-white py-1 text-center font-semibold text-ink focus:border-forest focus:outline-none disabled:bg-ivory-100"
                                />
                                <button
                                  type="button"
                                  disabled={rowDisabled}
                                  onClick={() => setCellQuantity(c.id, food.id, qty + 1)}
                                  className="rounded-lg border border-ivory-200 p-1 text-ink-muted hover:bg-ivory disabled:opacity-30"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            </td>
                          );
                        })}

                        <td className="sticky right-0 z-10 border-l border-ivory-200 bg-inherit px-4 py-2.5 text-right font-bold text-forest">
                          {formatCurrency(rowTotal)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="sticky bottom-0 z-20 border-t-2 border-forest/20 bg-ivory font-semibold">
                <tr>
                  <td className="sticky left-0 z-30 bg-ivory px-4 py-3 text-forest">
                    Column Totals
                  </td>
                  {activeFoods.map((food) => {
                    const ft = matrixTotals.foodTotals[food.id] || { quantity: 0, amount: 0 };
                    return (
                      <td key={food.id} className="px-3 py-3 text-center">
                        <div className="text-ink">{ft.quantity} {food.unit}</div>
                        <div className="text-[10px] text-forest">{formatCurrency(ft.amount)}</div>
                      </td>
                    );
                  })}
                  <td className="sticky right-0 z-30 bg-ivory-200 px-4 py-3 text-right text-sm font-bold text-forest">
                    {formatCurrency(matrixTotals.totalRevenue)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Save Action Bar */}
      {!isClosed && !isBusinessHoliday && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            onClick={() => handleSave('draft')}
            disabled={saving || !isConfigured}
            className="inline-flex items-center gap-2 rounded-xl border border-forest bg-white px-5 py-2.5 text-sm font-semibold text-forest hover:bg-forest-50 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> Save Draft
          </button>
          <button
            onClick={() => handleSave('saved')}
            disabled={saving || !isConfigured}
            className="inline-flex items-center gap-2 rounded-xl bg-forest px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-forest-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Entries'}
          </button>
        </div>
      )}

      {/* Daily Summary & Closing Modal */}
      {summaryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between border-b border-ivory-200 pb-3">
              <h3 className="font-serif text-xl font-bold text-forest">
                Daily Summary & Closing ({selectedDate})
              </h3>
              <button onClick={() => setSummaryModalOpen(false)} className="rounded-lg p-1 hover:bg-ivory">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm">
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-ivory-50 p-3 text-center">
                <div>
                  <div className="text-xs text-ink-muted">Breakfast</div>
                  <div className="font-bold text-forest">{formatCurrency(dailySummary.breakfast)}</div>
                </div>
                <div>
                  <div className="text-xs text-ink-muted">Lunch</div>
                  <div className="font-bold text-forest">{formatCurrency(dailySummary.lunch)}</div>
                </div>
                <div>
                  <div className="text-xs text-ink-muted">Dinner</div>
                  <div className="font-bold text-forest">{formatCurrency(dailySummary.dinner)}</div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-gold/40 bg-gold-50 px-4 py-3">
                <span className="font-semibold text-ink">Total Daily Revenue</span>
                <span className="text-lg font-bold text-forest">{formatCurrency(dailySummary.total)}</span>
              </div>

              {hasUnsavedDraft && (
                <div className="rounded-xl bg-terracotta-50 p-3 text-xs text-terracotta">
                  <strong>Warning:</strong> You have unsaved draft edits in the current matrix. Save
                  them before closing this meal timing.
                </div>
              )}

              {dailySummary.highQtyWarnings.length > 0 && (
                <div className="rounded-xl bg-gold-50 p-3 text-xs text-terracotta">
                  <strong>High Quantity Check:</strong> {dailySummary.highQtyWarnings.join(', ')}
                </div>
              )}
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setSummaryModalOpen(false)}
                className="rounded-xl border border-ivory-200 px-4 py-2 text-sm font-medium hover:bg-ivory"
              >
                Back
              </button>
              {!isClosed && (
                <button
                  disabled={hasUnsavedDraft}
                  onClick={() => setConfirmCloseSessionOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-forest px-5 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
                >
                  <Lock className="h-4 w-4" /> Close & Lock {mealTiming}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear Meal Quantities?"
        description={
          selectedCustomers.size > 0
            ? `This will clear draft quantities for ${selectedCustomers.size} selected customers.`
            : 'This will clear all draft quantities for this meal timing.'
        }
        confirmLabel="Clear Draft"
        variant="warning"
        onConfirm={() => clearSelectedOrAll(selectedCustomers.size === 0)}
        onCancel={() => setConfirmClearOpen(false)}
      />

      <ConfirmDialog
        open={confirmCloseSessionOpen}
        title={`Close ${mealTiming.toUpperCase()} for ${selectedDate}?`}
        description="Locking this meal timing prevents accidental edits. Authorized reopening will be recorded in the audit log."
        confirmLabel="Confirm & Lock"
        variant="primary"
        onConfirm={handleCloseMealTiming}
        onCancel={() => setConfirmCloseSessionOpen(false)}
      />
    </div>
  );
}
