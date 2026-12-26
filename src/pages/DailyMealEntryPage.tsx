import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { addDays, format, getDay, parseISO, subDays } from 'date-fns';
import { toast } from 'sonner';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Save,
  Unlock,
  Copy,
  Trash2,
  Search,
  CheckSquare,
  AlertTriangle,
  Minus,
  Plus,
  SlidersHorizontal,
  Ban,
  RotateCcw,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchCustomerHolidays,
  fetchCustomers,
  fetchDailyEntriesForDate,
  fetchDailyMenuOverridesByDate,
  fetchFoodItems,
  fetchHolidays,
  fetchMealSessionsByDate,
  saveBulkMealEntries,
  saveDailyMenuOverride,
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
  DailyMenuOverride,
  DayOfWeek,
  FoodItem,
  Holiday,
  MealSession,
  MealSessionStatus,
  MealTiming,
} from '@/types/database';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

const ALL_DAYS: DayOfWeek[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_INDEX_TO_SLUG: DayOfWeek[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_LABELS: Record<DayOfWeek, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

function getDaySlug(dateStr: string): DayOfWeek {
  const idx = getDay(parseISO(dateStr));
  return DAY_INDEX_TO_SLUG[idx] ?? 'mon';
}

export function DailyMealEntryPage() {
  const { isConfigured } = useAuth();
  const [selectedDate, setSelectedDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [mealTiming, setMealTiming] = useState<MealTiming>('breakfast');

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [foodItems, setFoodItems] = useState<FoodItem[]>([]);
  const [sessions, setSessions] = useState<MealSession[]>([]);
  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [customerHolidays, setCustomerHolidays] = useState<CustomerHoliday[]>([]);
  const [menuOverrides, setMenuOverrides] = useState<DailyMenuOverride[]>([]);

  // Card state: quantities[customerId][foodItemId] = number
  const [quantities, setQuantities] = useState<Record<string, Record<string, number>>>({});
  const [priceSnapshots, setPriceSnapshots] = useState<Record<string, Record<string, number>>>({});
  const [cancelledCustomers, setCancelledCustomers] = useState<Set<string>>(new Set());
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState(false);
  const [isPrefilled, setIsPrefilled] = useState(false);
  const lastInitializedKeyRef = useRef<string>('');
  const hasUnsavedDraftRef = useRef(false);
  hasUnsavedDraftRef.current = hasUnsavedDraft;

  // Filters & Selection
  const [search, setSearch] = useState('');
  const [entryFilter, setEntryFilter] = useState<'all' | 'with_entries' | 'without_entries'>('all');
  const [selectedCustomers, setSelectedCustomers] = useState<Set<string>>(new Set());
  const [bulkFoodId, setBulkFoodId] = useState('');
  const [bulkQty, setBulkQty] = useState(1);
  const [showAllDishes, setShowAllDishes] = useState(false);

  // Adjust Today's Dishes Modal
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustTimingFilter, setAdjustTimingFilter] = useState<'all' | MealTiming>('all');
  const [overrideFoodIds, setOverrideFoodIds] = useState<string[]>([]);
  const [savingOverride, setSavingOverride] = useState(false);

  // Modals & Unsaved Navigation Guard
  const [saving, setSaving] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [pendingSwitchAction, setPendingSwitchAction] = useState<(() => void) | null>(null);

  // Block route navigation when there are unsaved entries
  const blocker = useBlocker(hasUnsavedDraft);

  useEffect(() => {
    if (!hasUnsavedDraft) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedDraft]);

  const runOrWarnUnsaved = (action: () => void) => {
    if (hasUnsavedDraft) {
      toast.warning('Save your entries first, otherwise you will lose the data you entered.');
      setPendingSwitchAction(() => action);
      return;
    }
    action();
  };

  const loadData = useCallback(async () => {
    if (!isConfigured) return;
    try {
      const [custs, foods, sess, dayEntries, hols, custHols, overrides] = await Promise.all([
        fetchCustomers(),
        fetchFoodItems(),
        fetchMealSessionsByDate(selectedDate),
        fetchDailyEntriesForDate(selectedDate),
        fetchHolidays(selectedDate, selectedDate),
        fetchCustomerHolidays(),
        fetchDailyMenuOverridesByDate(selectedDate),
      ]);
      setCustomers(custs.filter((c) => c.status === 'active'));
      setFoodItems(foods);
      setSessions(sess);
      setEntries(dayEntries);
      setHolidays(hols.filter((h) => h.status === 'active'));
      setCustomerHolidays(custHols.filter((ch) => ch.status === 'active'));
      setMenuOverrides(overrides);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load daily meal data');
    }
  }, [isConfigured, selectedDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const daySlug = useMemo(() => getDaySlug(selectedDate), [selectedDate]);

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

  const currentOverride = useMemo(
    () => menuOverrides.find((o) => o.meal_timing === mealTiming),
    [menuOverrides, mealTiming]
  );

  // All dishes configured for this meal timing (regardless of day)
  const timingFoods = useMemo(
    () => foodItems.filter((f) => f.is_available && (f.meal_timings || []).includes(mealTiming)),
    [foodItems, mealTiming]
  );

  // Scheduled dishes for this specific date + meal timing (override takes precedence over weekly Mon-Sun schedule)
  const scheduledFoods = useMemo(() => {
    if (currentOverride) {
      const idSet = new Set(currentOverride.food_item_ids || []);
      return foodItems.filter((f) => f.is_available && idSet.has(f.id));
    }
    return timingFoods.filter((f) => {
      const days = f.scheduled_days?.length ? f.scheduled_days : ALL_DAYS;
      return days.includes(daySlug);
    });
  }, [currentOverride, foodItems, timingFoods, daySlug]);

  // Dishes displayed on customer cards
  const activeFoods = useMemo(() => {
    if (showAllDishes) return timingFoods;
    const savedFoodIds = new Set<string>();
    for (const row of Object.values(quantities)) {
      for (const [fid, qty] of Object.entries(row)) {
        if (qty > 0) savedFoodIds.add(fid);
      }
    }
    const scheduledIds = new Set(scheduledFoods.map((f) => f.id));
    return foodItems.filter(
      (f) => scheduledIds.has(f.id) || (savedFoodIds.has(f.id) && f.is_available)
    );
  }, [showAllDishes, timingFoods, scheduledFoods, foodItems, quantities]);

  useEffect(() => {
    if (activeFoods.length > 0 && !activeFoods.some((f) => f.id === bulkFoodId)) {
      setBulkFoodId(activeFoods[0].id);
    }
  }, [activeFoods, bulkFoodId]);

  // Populate quantities from saved entries, OR auto-prefill from today's scheduled dishes when not yet saved
  useEffect(() => {
    const initKey = `${selectedDate}__${mealTiming}__${sessionStatus}__${entries.length}__${customers.length}`;
    // Never overwrite user's unsaved edits (e.g. after Adjust Today's Dishes)
    if (hasUnsavedDraftRef.current && lastInitializedKeyRef.current === initKey) {
      return;
    }

    const nextQty: Record<string, Record<string, number>> = {};
    const nextPrices: Record<string, Record<string, number>> = {};

    const timingEntries = entries.filter(
      (e) => e.meal_timing === mealTiming && e.status !== 'cancelled'
    );

    if (timingEntries.length > 0) {
      for (const entry of timingEntries) {
        nextQty[entry.customer_id] = {};
        nextPrices[entry.customer_id] = {};
        for (const item of entry.daily_entry_items || []) {
          nextQty[entry.customer_id][item.food_item_id] = Number(item.quantity);
          nextPrices[entry.customer_id][item.food_item_id] = Number(item.unit_price_snapshot);
        }
      }
      setIsPrefilled(false);
    } else if (
      sessionStatus === 'not_started' &&
      !isBusinessHoliday &&
      scheduledFoods.length > 0 &&
      customers.length > 0
    ) {
      for (const c of customers) {
        if (customerHolidayMap.has(c.id)) continue;
        nextQty[c.id] = {};
        for (const food of scheduledFoods) {
          nextQty[c.id][food.id] = 1;
        }
      }
      setIsPrefilled(true);
    } else {
      setIsPrefilled(false);
    }

    lastInitializedKeyRef.current = initKey;
    setQuantities(nextQty);
    setPriceSnapshots(nextPrices);
    setCancelledCustomers(new Set());
    setHasUnsavedDraft(false);
    setSelectedCustomers(new Set());
  }, [selectedDate, entries, mealTiming, sessionStatus, isBusinessHoliday, scheduledFoods, customers, customerHolidayMap]);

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
          !(c.phone || '').toLowerCase().includes(q)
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
    if (
      isClosed ||
      isBusinessHoliday ||
      customerHolidayMap.has(customerId) ||
      cancelledCustomers.has(customerId)
    ) {
      return;
    }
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

  const handleToggleCancelCustomer = (customerId: string) => {
    if (isClosed || isBusinessHoliday || customerHolidayMap.has(customerId)) return;
    if (cancelledCustomers.has(customerId)) {
      // Restore with 1 of each scheduled dish
      setCancelledCustomers((prev) => {
        const next = new Set(prev);
        next.delete(customerId);
        return next;
      });
      setQuantities((prev) => {
        const restoredRow: Record<string, number> = { ...(prev[customerId] || {}) };
        for (const f of scheduledFoods) {
          restoredRow[f.id] = 1;
        }
        return { ...prev, [customerId]: restoredRow };
      });
    } else {
      // Cancel for today (zero out all quantities for this meal timing)
      setCancelledCustomers((prev) => new Set(prev).add(customerId));
      setQuantities((prev) => ({ ...prev, [customerId]: {} }));
    }
    setHasUnsavedDraft(true);
  };

  const openAdjustDishesModal = () => {
    setOverrideFoodIds(scheduledFoods.map((f) => f.id));
    setAdjustTimingFilter('all');
    setAdjustModalOpen(true);
  };

  const toggleOverrideFood = (foodId: string) => {
    setOverrideFoodIds((prev) =>
      prev.includes(foodId) ? prev.filter((id) => id !== foodId) : [...prev, foodId]
    );
  };

  const handleSaveOverrideDishes = async () => {
    setSavingOverride(true);
    try {
      await saveDailyMenuOverride({
        overrideDate: selectedDate,
        mealTiming,
        foodItemIds: overrideFoodIds,
      });

      const selectedSet = new Set(overrideFoodIds);
      setMenuOverrides((prev) => {
        const without = prev.filter((o) => o.meal_timing !== mealTiming);
        return [
          ...without,
          {
            id: currentOverride?.id || 'local',
            override_date: selectedDate,
            meal_timing: mealTiming,
            food_item_ids: overrideFoodIds,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        ];
      });

      // Update customer quantities for the newly adjusted dishes
      setQuantities((prev) => {
        const next: Record<string, Record<string, number>> = {};
        for (const c of customers) {
          if (customerHolidayMap.has(c.id) || cancelledCustomers.has(c.id)) {
            next[c.id] = {};
            continue;
          }
          const existingRow = prev[c.id] || {};
          const updatedRow: Record<string, number> = {};
          for (const fid of overrideFoodIds) {
            updatedRow[fid] = existingRow[fid] !== undefined ? existingRow[fid] : 1;
          }
          // Preserve any extra non-zero saved item if user had it
          for (const [fid, qty] of Object.entries(existingRow)) {
            if (selectedSet.has(fid)) updatedRow[fid] = qty;
          }
          next[c.id] = updatedRow;
        }
        return next;
      });

      setHasUnsavedDraft(true);
      setAdjustModalOpen(false);
      toast.success(`Updated ${mealTiming} dishes for ${selectedDate} only. Click "Save Entries" to save.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update today’s dishes');
    } finally {
      setSavingOverride(false);
    }
  };

  const toggleSelectAll = () => {
    const eligible = filteredCustomers.filter(
      (c) => !customerHolidayMap.has(c.id) && !cancelledCustomers.has(c.id)
    );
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
        if (customerHolidayMap.has(cid) || cancelledCustomers.has(cid)) continue;
        next[cid] = { ...(next[cid] || {}), [bulkFoodId]: Math.max(0, bulkQty) };
      }
      return next;
    });
    setHasUnsavedDraft(true);
    toast.success(`Applied quantity ${bulkQty} to ${selectedCustomers.size} customers. Click "Save Entries" to save.`);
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
        if (customerHolidayMap.has(entry.customer_id) || cancelledCustomers.has(entry.customer_id)) continue;
        draftQty[entry.customer_id] = {};
        for (const item of entry.daily_entry_items || []) {
          draftQty[entry.customer_id][item.food_item_id] = Number(item.quantity);
        }
      }
      setQuantities(draftQty);
      setHasUnsavedDraft(true);
      toast.success(`Loaded ${prevDate} quantities. Review and click "Save Entries" to save.`);
    } catch {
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
        if (!customerHolidayMap.has(cid) && !cancelledCustomers.has(cid)) {
          next[cid] = { ...sourceRow };
        }
      }
      return next;
    });
    setHasUnsavedDraft(true);
    toast.success('Copied meal selection to selected customers. Click "Save Entries" to save.');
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
    toast.info(all ? 'Cleared all quantities. Click "Save Entries" to save.' : 'Cleared selected customer rows. Click "Save Entries" to save.');
  };

  const handleSave = async () => {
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
          if (cancelledCustomers.has(c.id)) {
            return { customer_id: c.id, items: [] };
          }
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
        status: 'saved',
        entries: payloadEntries,
      });

      toast.success(`Saved ${mealTiming} entries for ${selectedDate}`);
      setHasUnsavedDraft(false);
      setIsPrefilled(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save meal entries');
    } finally {
      setSaving(false);
    }
  };

  const handleReopenSession = async () => {
    try {
      await updateMealSessionStatus(selectedDate, mealTiming, 'saved', 'Authorized reopening by owner');
      toast.success(`${mealTiming} reopened for editing.`);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to reopen session');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Date Controls */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-ivory-200 bg-white p-4 shadow-card lg:flex-row lg:items-center">
        <div>
          <h1 className="font-serif text-2xl font-bold text-forest">Daily Meal Entry</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span className="font-semibold text-forest">{DAY_LABELS[daySlug]}</span>
            <span>•</span>
            <span>Active: <strong className="text-ink">{customers.length}</strong></span>
            <span>•</span>
            <span>Entered: <strong className="text-forest">{matrixTotals.customersWithEntries}</strong></span>
            <span>•</span>
            <span>
              Status:{' '}
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                  hasUnsavedDraft
                    ? 'bg-terracotta-50 text-terracotta'
                    : isPrefilled
                    ? 'bg-gold-100 text-terracotta'
                    : sessionStatus === 'closed'
                    ? 'bg-forest text-white'
                    : sessionStatus === 'saved'
                    ? 'bg-forest-100 text-forest'
                    : 'bg-ivory-200 text-ink-muted'
                }`}
              >
                {hasUnsavedDraft
                  ? 'Unsaved Changes'
                  : isPrefilled
                  ? 'Pre-filled (Not Saved)'
                  : sessionStatus.replace('_', ' ')}
              </span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() =>
              runOrWarnUnsaved(() =>
                setSelectedDate(format(subDays(parseISO(selectedDate), 1), 'yyyy-MM-dd'))
              )
            }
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
              onChange={(e) => {
                const nextDate = e.target.value;
                if (nextDate) {
                  runOrWarnUnsaved(() => setSelectedDate(nextDate));
                }
              }}
              className="rounded-xl border border-ivory-200 bg-ivory-50 py-2 pl-9 pr-3 text-sm font-medium text-forest focus:border-forest focus:outline-none"
            />
          </div>
          <button
            onClick={() =>
              runOrWarnUnsaved(() =>
                setSelectedDate(format(addDays(parseISO(selectedDate), 1), 'yyyy-MM-dd'))
              )
            }
            className="rounded-xl border border-ivory-200 p-2 hover:bg-ivory"
            title="Next Day"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            onClick={() =>
              runOrWarnUnsaved(() => setSelectedDate(format(new Date(), 'yyyy-MM-dd')))
            }
            className="rounded-xl border border-ivory-200 bg-ivory-50 px-3 py-2 text-xs font-semibold text-forest hover:bg-ivory-200"
          >
            Today
          </button>
        </div>
      </div>

      {/* Unsaved Reminder Banner */}
      {hasUnsavedDraft && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-terracotta/30 bg-terracotta-50 px-4 py-3 text-xs text-terracotta">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              <strong>Unsaved changes:</strong> Please click <strong>Save Entries</strong> before leaving this page, otherwise you will lose the data you entered.
            </span>
          </div>
          <button
            onClick={handleSave}
            disabled={saving || !isConfigured}
            className="shrink-0 rounded-xl bg-forest px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Now'}
          </button>
        </div>
      )}

      {/* Meal Timing Tabs, Adjust Today's Dishes & Revenue */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="grid grid-cols-3 rounded-2xl border border-ivory-200 bg-white p-1 shadow-card sm:flex">
          {(['breakfast', 'lunch', 'dinner'] as MealTiming[]).map((t) => {
            const isHol = isMealHolidayForBusiness(holidays, selectedDate, t);
            return (
              <button
                key={t}
                onClick={() => runOrWarnUnsaved(() => setMealTiming(t))}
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
          {!isClosed && !isBusinessHoliday && (
            <button
              type="button"
              onClick={openAdjustDishesModal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-forest/30 bg-forest-50 px-3 py-2 text-xs font-semibold text-forest hover:bg-forest-100"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Adjust Today&apos;s Dishes ({scheduledFoods.length})
            </button>
          )}
          <div className="rounded-xl border border-ivory-200 bg-white px-3 py-2 text-xs shadow-card sm:px-4 sm:text-sm">
            <span className="text-ink-muted">Revenue: </span>
            <strong className="text-forest">{formatCurrency(matrixTotals.totalRevenue)}</strong>
          </div>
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
            <button
              type="button"
              onClick={() => setShowAllDishes((v) => !v)}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium ${
                showAllDishes
                  ? 'bg-gold text-forest-800'
                  : 'border border-ivory-200 bg-ivory-50 text-ink-muted'
              }`}
            >
              {showAllDishes ? 'Showing All Dishes' : "Today's Dishes Only"}
            </button>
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

      {/* Customer Cards List */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {filteredCustomers.length === 0 ? (
          <div className="rounded-2xl border border-ivory-200 bg-white p-8 text-center text-sm text-ink-muted shadow-card md:col-span-2">
            No active customers match the current filter.
          </div>
        ) : (
          filteredCustomers.map((c) => {
            const onHoliday = customerHolidayMap.has(c.id);
            const isCancelledToday = cancelledCustomers.has(c.id);
            const rowTotal = matrixTotals.customerTotals[c.id] || 0;
            const rowDisabled = isClosed || isBusinessHoliday || onHoliday || isCancelledToday;

            return (
              <div
                key={c.id}
                className={`rounded-2xl border p-4 shadow-card ${
                  onHoliday
                    ? 'border-purple-200 bg-purple-50/60'
                    : isCancelledToday
                    ? 'border-terracotta/30 bg-terracotta-50/40 opacity-80'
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
                      <div className="mt-0.5 flex flex-wrap gap-1.5">
                        {onHoliday && (
                          <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700">
                            INDIVIDUAL HOLIDAY
                          </span>
                        )}
                        {isCancelledToday && (
                          <span className="rounded bg-terracotta-50 px-1.5 py-0.5 text-[10px] font-semibold text-status-error">
                            CANCELLED TODAY
                          </span>
                        )}
                      </div>
                    </div>
                  </label>
                  <div className="flex shrink-0 items-center gap-2">
                    {!isClosed && !isBusinessHoliday && !onHoliday && (
                      <button
                        type="button"
                        onClick={() => handleToggleCancelCustomer(c.id)}
                        className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold ${
                          isCancelledToday
                            ? 'bg-forest-50 text-forest hover:bg-forest-100'
                            : 'bg-terracotta-50 text-status-error hover:bg-terracotta-50/80'
                        }`}
                      >
                        {isCancelledToday ? (
                          <>
                            <RotateCcw className="h-3 w-3" /> Restore
                          </>
                        ) : (
                          <>
                            <Ban className="h-3 w-3" /> Cancel Today
                          </>
                        )}
                      </button>
                    )}
                    <div className="text-right">
                      <div className="text-[10px] uppercase text-ink-muted">Total</div>
                      <div className="text-base font-bold text-forest">{formatCurrency(rowTotal)}</div>
                    </div>
                  </div>
                </div>

                <div className="mt-3 space-y-2">
                  {activeFoods.length === 0 ? (
                    <p className="text-xs text-ink-muted">
                      No dishes scheduled for {DAY_LABELS[daySlug]} {mealTiming}. Tap{' '}
                      <strong>Adjust Today&apos;s Dishes</strong> to add dishes.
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

      {/* Save Action Bar */}
      {!isClosed && !isBusinessHoliday && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            onClick={handleSave}
            disabled={saving || !isConfigured}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-forest px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-forest-700 disabled:opacity-50 sm:w-auto"
          >
            <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Entries'}
          </button>
        </div>
      )}

      {/* Adjust Today's Dishes Modal (Single-Day Override) */}
      {adjustModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between border-b border-ivory-200 pb-3">
              <div>
                <h2 className="font-serif text-lg font-bold text-forest">
                  Adjust {mealTiming} Dishes
                </h2>
                <p className="text-xs text-ink-muted">
                  Applies only to {selectedDate} ({DAY_LABELS[daySlug]}). Weekly schedule stays unchanged.
                </p>
              </div>
              <button onClick={() => setAdjustModalOpen(false)} className="rounded-lg p-1 hover:bg-ivory">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Top Headers: All / Breakfast / Lunch / Dinner */}
              <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-ivory-50 p-1">
                {(['all', 'breakfast', 'lunch', 'dinner'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setAdjustTimingFilter(tab)}
                    className={`rounded-lg py-1.5 text-xs font-semibold capitalize transition-colors ${
                      adjustTimingFilter === tab
                        ? 'bg-forest text-white shadow-sm'
                        : 'text-ink-muted hover:text-forest'
                    }`}
                  >
                    {tab === 'all' ? 'All Meals' : tab}
                  </button>
                ))}
              </div>

              {foodItems.filter((f) => f.is_available).length === 0 ? (
                <p className="text-sm text-ink-muted">
                  No available dishes configured. Add dishes in Food Menu &amp; Pricing.
                </p>
              ) : (
                <div className="space-y-4">
                  {(['breakfast', 'lunch', 'dinner'] as MealTiming[])
                    .filter((t) => adjustTimingFilter === 'all' || adjustTimingFilter === t)
                    .map((timingSection) => {
                      const sectionFoods = foodItems.filter(
                        (f) => f.is_available && (f.meal_timings || []).includes(timingSection)
                      );
                      if (sectionFoods.length === 0) return null;
                      return (
                        <div key={timingSection} className="space-y-2">
                          <div className="flex items-center justify-between border-b border-ivory-200 pb-1">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-forest">
                              {timingSection}
                            </h3>
                            <span className="text-[11px] text-ink-muted">
                              {sectionFoods.filter((f) => overrideFoodIds.includes(f.id)).length} / {sectionFoods.length} selected
                            </span>
                          </div>
                          {sectionFoods.map((food) => {
                            const checked = overrideFoodIds.includes(food.id);
                            return (
                              <label
                                key={`${timingSection}-${food.id}`}
                                className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 ${
                                  checked
                                    ? 'border-forest/40 bg-forest-50'
                                    : 'border-ivory-200 bg-ivory-50'
                                }`}
                              >
                                <div className="flex items-center gap-3">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleOverrideFood(food.id)}
                                    className="h-4 w-4 accent-forest"
                                  />
                                  <div>
                                    <div className="text-sm font-semibold text-ink">{food.name}</div>
                                    <div className="text-xs text-ink-muted">
                                      {formatCurrency(food.price)} / {food.unit}
                                    </div>
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setAdjustModalOpen(false)}
                className="rounded-xl border border-ivory-200 px-4 py-2 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingOverride}
                onClick={handleSaveOverrideDishes}
                className="rounded-xl bg-forest px-5 py-2 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
              >
                {savingOverride ? 'Updating...' : 'Apply for Today'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear Meal Quantities?"
        description={
          selectedCustomers.size > 0
            ? `This will clear quantities for ${selectedCustomers.size} selected customers.`
            : 'This will clear all quantities for this meal timing.'
        }
        confirmLabel="Clear"
        variant="warning"
        onConfirm={() => clearSelectedOrAll(selectedCustomers.size === 0)}
        onCancel={() => setConfirmClearOpen(false)}
      />

      {/* Navigation Blocker Dialog */}
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Unsaved Meal Entries"
        description="Save your entries before going to another page, otherwise you will lose the data you entered."
        confirmLabel="Leave Without Saving"
        cancelLabel="Stay & Save"
        variant="warning"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />

      {/* Date / Meal Timing Switch Warning Dialog */}
      <ConfirmDialog
        open={Boolean(pendingSwitchAction)}
        title="Unsaved Meal Entries"
        description="Save your entries before switching date or meal timing, otherwise you will lose the data you entered."
        confirmLabel="Discard & Switch"
        cancelLabel="Stay & Save"
        variant="warning"
        onConfirm={() => {
          const fn = pendingSwitchAction;
          setPendingSwitchAction(null);
          setHasUnsavedDraft(false);
          fn?.();
        }}
        onCancel={() => setPendingSwitchAction(null)}
      />
    </div>
  );
}
