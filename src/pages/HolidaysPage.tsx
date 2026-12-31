import React, { useEffect, useMemo, useState } from 'react';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  getDay,
  startOfMonth,
  subMonths,
} from 'date-fns';
import { toast } from 'sonner';
import { CalendarOff, ChevronLeft, ChevronRight, Plus, AlertTriangle, XCircle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  cancelBusinessHoliday,
  cancelCustomerHoliday,
  createBusinessHoliday,
  createCustomerHoliday,
  fetchCustomers,
  fetchCustomerHolidays,
  fetchDailyEntriesForDate,
  fetchHolidays,
} from '@/services/api';
import { checkHolidayConflict, formatCurrency } from '@/lib/calculations';
import type { Customer, CustomerHoliday, Holiday, HolidayType, MealTiming } from '@/types/database';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

export function HolidaysPage() {
  const { isConfigured } = useAuth();
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(format(new Date(), 'yyyy-MM-dd'));

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [customerHolidays, setCustomerHolidays] = useState<CustomerHoliday[]>([]);

  // Business Holiday Dialog
  const [pendingBusinessHoliday, setPendingBusinessHoliday] = useState<{
    type: HolidayType;
    reason: string;
    existingEntriesCount: number;
    existingEntriesTotal: number;
    existingTimings: string[];
  } | null>(null);
  const [checkingExistingEntries, setCheckingExistingEntries] = useState(false);
  const [holidayReason, setHolidayReason] = useState('');

  // Individual Customer Holiday Form
  const [indCustomerId, setIndCustomerId] = useState('');
  const [indStart, setIndStart] = useState(selectedDate);
  const [indEnd, setIndEnd] = useState(selectedDate);
  const [indTiming, setIndTiming] = useState<'all' | MealTiming>('all');
  const [indReason, setIndReason] = useState('');

  const [cancelTarget, setCancelTarget] = useState<{ kind: 'business' | 'customer'; id: string } | null>(
    null
  );

  const loadHolidays = async () => {
    if (!isConfigured) return;
    try {
      const [custs, hols, custHols] = await Promise.all([
        fetchCustomers(),
        fetchHolidays(),
        fetchCustomerHolidays(),
      ]);
      const activeCusts = custs.filter((c) => c.status === 'active');
      setCustomers(activeCusts);
      if (activeCusts.length > 0 && !indCustomerId) setIndCustomerId(activeCusts[0].id);
      setHolidays(hols);
      setCustomerHolidays(custHols);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load holidays');
    }
  };

  useEffect(() => {
    loadHolidays();
  }, [isConfigured]);

  const activeHolidays = useMemo(() => holidays.filter((h) => h.status === 'active'), [holidays]);
  const activeCustomerHolidays = useMemo(
    () => customerHolidays.filter((ch) => ch.status === 'active'),
    [customerHolidays]
  );

  const calendarDays = useMemo(() => {
    const start = startOfMonth(currentMonth);
    const end = endOfMonth(currentMonth);
    return eachDayOfInterval({ start, end });
  }, [currentMonth]);

  const leadingEmptyDays = getDay(startOfMonth(currentMonth));

  const requestBusinessHoliday = async (type: HolidayType) => {
    const conflict = checkHolidayConflict(activeHolidays, selectedDate, type);
    if (conflict.hasConflict) {
      toast.error(conflict.message);
      return;
    }
    setHolidayReason('');
    setCheckingExistingEntries(true);
    let existingEntriesCount = 0;
    let existingEntriesTotal = 0;
    const timingsSet = new Set<string>();
    try {
      const entries = await fetchDailyEntriesForDate(
        selectedDate,
        type === 'full_day' ? undefined : type
      );
      const activeEntries = entries.filter(
        (e) => e.status !== 'cancelled' && Number(e.total_amount) > 0
      );
      existingEntriesCount = activeEntries.length;
      existingEntriesTotal = activeEntries.reduce(
        (sum, e) => sum + Number(e.total_amount || 0),
        0
      );
      for (const e of activeEntries) {
        timingsSet.add(e.meal_timing.charAt(0).toUpperCase() + e.meal_timing.slice(1));
      }
    } catch {
      // Proceed even if pre-check fails
    } finally {
      setCheckingExistingEntries(false);
    }

    setPendingBusinessHoliday({
      type,
      reason: '',
      existingEntriesCount,
      existingEntriesTotal,
      existingTimings: Array.from(timingsSet),
    });
  };

  const confirmBusinessHoliday = async () => {
    if (!pendingBusinessHoliday) return;
    try {
      await createBusinessHoliday({
        holiday_date: selectedDate,
        holiday_type: pendingBusinessHoliday.type,
        reason: holidayReason || `${pendingBusinessHoliday.type.replace('_', ' ')} holiday`,
        affected_customers_count: customers.length,
      });
      toast.success('Holiday recorded. Cancelled meals will not generate charges.');
      setPendingBusinessHoliday(null);
      await loadHolidays();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create holiday');
    }
  };

  const handleAddCustomerHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!indCustomerId) {
      toast.error('Please select a customer.');
      return;
    }
    if (indEnd < indStart) {
      toast.error('End date must be on or after the start date.');
      return;
    }
    try {
      await createCustomerHoliday({
        customer_id: indCustomerId,
        start_date: indStart,
        end_date: indEnd,
        meal_timing: indTiming,
        reason: indReason || undefined,
      });
      toast.success('Individual customer holiday saved.');
      setIndReason('');
      await loadHolidays();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save customer holiday');
    }
  };

  const confirmCancelHoliday = async () => {
    if (!cancelTarget) return;
    try {
      if (cancelTarget.kind === 'business') {
        const restoredCount = await cancelBusinessHoliday(cancelTarget.id, 'Cancelled by owner');
        toast.success(
          restoredCount > 0
            ? `Holiday cancelled and ${restoredCount} meal ${restoredCount === 1 ? 'entry' : 'entries'} restored.`
            : 'Holiday cancelled and meal entries re-enabled.'
        );
      } else {
        await cancelCustomerHoliday(cancelTarget.id, 'Cancelled by owner');
        toast.success('Customer holiday cancelled.');
      }
      setCancelTarget(null);
      await loadHolidays();
    } catch {
      toast.error('Failed to cancel holiday');
    }
  };

  const selectedDateBusinessHolidays = activeHolidays.filter((h) => h.holiday_date === selectedDate);
  const selectedDateCustomerHolidays = activeCustomerHolidays.filter(
    (ch) => selectedDate >= ch.start_date && selectedDate <= ch.end_date
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold text-forest">Holiday Management</h1>
        <p className="text-sm text-ink-muted">
          Manage full-day business holidays, meal-specific holidays, and individual customer absences.
        </p>
      </div>

      {/* Action Bar for Selected Date */}
      <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="text-xs font-semibold uppercase text-ink-muted">Selected Date</div>
            <div className="text-lg font-bold text-forest">{selectedDate}</div>
            <div className="text-xs text-ink-muted">
              Active customers affected by business-wide holiday: <strong>{customers.length}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <button
              onClick={() => void requestBusinessHoliday('full_day')}
              disabled={!isConfigured || checkingExistingEntries}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gold px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-forest-800 shadow-sm hover:bg-gold-600 hover:text-white disabled:opacity-50"
            >
              <CalendarOff className="h-4 w-4" /> Mark Entire Day as Holiday
            </button>
            <div className="grid grid-cols-3 gap-2 sm:flex sm:gap-2">
              <button
                onClick={() => void requestBusinessHoliday('breakfast')}
                disabled={!isConfigured || checkingExistingEntries}
                className="rounded-xl border border-orange-200 bg-orange-50 px-2 py-2 text-[11px] font-semibold text-orange-800 hover:bg-orange-100 sm:px-3 sm:text-xs disabled:opacity-50"
              >
                Breakfast
              </button>
              <button
                onClick={() => void requestBusinessHoliday('lunch')}
                disabled={!isConfigured || checkingExistingEntries}
                className="rounded-xl border border-green-200 bg-green-50 px-2 py-2 text-[11px] font-semibold text-green-800 hover:bg-green-100 sm:px-3 sm:text-xs disabled:opacity-50"
              >
                Lunch
              </button>
              <button
                onClick={() => void requestBusinessHoliday('dinner')}
                disabled={!isConfigured || checkingExistingEntries}
                className="rounded-xl border border-blue-200 bg-blue-50 px-2 py-2 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 sm:px-3 sm:text-xs disabled:opacity-50"
              >
                Dinner
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Monthly Holiday Calendar */}
        <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-serif text-lg font-bold text-forest">
              {format(currentMonth, 'MMMM yyyy')}
            </h3>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentMonth((m) => subMonths(m, 1))}
                className="rounded-lg border border-ivory-200 p-1.5 hover:bg-ivory"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                onClick={() => setCurrentMonth((m) => addMonths(m, 1))}
                className="rounded-lg border border-ivory-200 p-1.5 hover:bg-ivory"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Legend */}
          <div className="mb-4 flex flex-wrap gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-gold-600" /> Full Business Holiday
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-orange-200" /> Breakfast Holiday
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-green-200" /> Lunch Holiday
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-blue-200" /> Dinner Holiday
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-purple-500" /> Individual Customer
            </span>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-semibold text-ink-muted">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-1.5">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {Array.from({ length: leadingEmptyDays }).map((_, i) => (
              <div key={`empty-${i}`} className="h-12 rounded-xl bg-ivory-50/40 sm:h-16" />
            ))}
            {calendarDays.map((day) => {
              const dateStr = format(day, 'yyyy-MM-dd');
              const dayHols = activeHolidays.filter((h) => h.holiday_date === dateStr);
              const hasFull = dayHols.some((h) => h.holiday_type === 'full_day');
              const hasB = dayHols.some((h) => h.holiday_type === 'breakfast');
              const hasL = dayHols.some((h) => h.holiday_type === 'lunch');
              const hasD = dayHols.some((h) => h.holiday_type === 'dinner');
              const hasInd = activeCustomerHolidays.some(
                (ch) => dateStr >= ch.start_date && dateStr <= ch.end_date
              );

              let bgClass = 'bg-white hover:bg-ivory-50 border-ivory-200';
              if (hasFull) bgClass = 'bg-gold-600 text-white border-gold-600';
              else if (hasB) bgClass = 'bg-orange-100 border-orange-200 text-orange-900';
              else if (hasL) bgClass = 'bg-green-100 border-green-200 text-green-900';
              else if (hasD) bgClass = 'bg-blue-100 border-blue-200 text-blue-900';

              return (
                <button
                  key={dateStr}
                  onClick={() => {
                    setSelectedDate(dateStr);
                    setIndStart(dateStr);
                    setIndEnd(dateStr);
                  }}
                  className={`relative flex h-12 flex-col items-start justify-between rounded-xl border p-1 text-left text-[11px] transition-all sm:h-16 sm:p-2 sm:text-xs ${bgClass} ${
                    selectedDate === dateStr ? 'ring-2 ring-forest ring-offset-1' : ''
                  }`}
                >
                  <span className="font-semibold">{format(day, 'd')}</span>
                  <div className="flex w-full items-center justify-between">
                    {dayHols.length > 0 && (
                      <span className="truncate text-[9px] font-bold uppercase">
                        {hasFull ? 'FULL' : dayHols.map((h) => h.holiday_type[0]).join('/')}
                      </span>
                    )}
                    {hasInd && <span className="ml-auto h-2 w-2 rounded-full bg-purple-600" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Date Details + Individual Customer Holiday Form */}
        <div className="space-y-6">
          <div className="rounded-2xl border border-ivory-200 bg-white p-5 shadow-card">
            <h3 className="font-serif text-base font-bold text-forest">
              Holidays on {selectedDate}
            </h3>
            <div className="mt-3 space-y-2 text-xs">
              {selectedDateBusinessHolidays.length === 0 &&
              selectedDateCustomerHolidays.length === 0 ? (
                <p className="text-ink-muted">Normal working day — no holidays active.</p>
              ) : (
                <>
                  {selectedDateBusinessHolidays.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-center justify-between rounded-xl bg-gold-50 p-3"
                    >
                      <div>
                        <div className="font-semibold uppercase text-terracotta">
                          {h.holiday_type.replace('_', ' ')}
                        </div>
                        <div className="text-ink-muted">{h.reason || 'Business Holiday'}</div>
                      </div>
                      <button
                        onClick={() => setCancelTarget({ kind: 'business', id: h.id })}
                        className="text-status-error hover:underline"
                        title="Cancel Holiday"
                      >
                        <XCircle className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  {selectedDateCustomerHolidays.map((ch) => (
                    <div
                      key={ch.id}
                      className="flex items-center justify-between rounded-xl bg-purple-50 p-3"
                    >
                      <div>
                        <div className="font-semibold text-purple-900">
                          {ch.customers?.full_name} ({ch.meal_timing.toUpperCase()})
                        </div>
                        <div className="text-purple-700">
                          {ch.start_date} to {ch.end_date}
                        </div>
                      </div>
                      <button
                        onClick={() => setCancelTarget({ kind: 'customer', id: ch.id })}
                        className="text-status-error"
                      >
                        <XCircle className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>

          <form
            onSubmit={handleAddCustomerHoliday}
            className="space-y-3 rounded-2xl border border-ivory-200 bg-white p-5 shadow-card"
          >
            <h3 className="font-serif text-base font-bold text-forest">
              Individual Customer Absence
            </h3>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Customer</label>
              <select
                value={indCustomerId}
                onChange={(e) => setIndCustomerId(e.target.value)}
                className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-xs"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Start Date</label>
                <input
                  type="date"
                  value={indStart}
                  onChange={(e) => setIndStart(e.target.value)}
                  className="w-full rounded-xl border border-ivory-200 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">End Date</label>
                <input
                  type="date"
                  value={indEnd}
                  onChange={(e) => setIndEnd(e.target.value)}
                  className="w-full rounded-xl border border-ivory-200 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Meal Timing</label>
              <select
                value={indTiming}
                onChange={(e) => setIndTiming(e.target.value as 'all' | MealTiming)}
                className="w-full rounded-xl border border-ivory-200 bg-white px-3 py-2 text-xs"
              >
                <option value="all">All Meals (Full Day)</option>
                <option value="breakfast">Breakfast Only</option>
                <option value="lunch">Lunch Only</option>
                <option value="dinner">Dinner Only</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Reason (optional)</label>
              <input
                type="text"
                value={indReason}
                onChange={(e) => setIndReason(e.target.value)}
                placeholder="e.g., Visiting family"
                className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={!isConfigured}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-forest py-2 text-xs font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add Customer Holiday
            </button>
          </form>
        </div>
      </div>

      {/* Confirmation Dialog for Business Holiday */}
      {pendingBusinessHoliday && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-elevated">
            <h3 className="font-serif text-lg font-bold text-forest">
              Confirm {pendingBusinessHoliday.type === 'full_day' ? 'Entire Day' : pendingBusinessHoliday.type.toUpperCase()} Holiday
            </h3>
            {pendingBusinessHoliday.existingEntriesCount > 0 && (
              <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-status-error/30 bg-terracotta-50 p-3 text-xs text-status-error">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-bold">Warning: Meal entries already filled!</div>
                  <div className="mt-0.5">
                    You have already entered{' '}
                    <strong>{pendingBusinessHoliday.existingEntriesCount}</strong> meal{' '}
                    {pendingBusinessHoliday.existingEntriesCount === 1 ? 'entry' : 'entries'} (
                    <strong>{formatCurrency(pendingBusinessHoliday.existingEntriesTotal)}</strong>
                    {pendingBusinessHoliday.existingTimings.length > 0
                      ? ` in ${pendingBusinessHoliday.existingTimings.join(', ')}`
                      : ''}
                    ) for {selectedDate}. Marking this holiday will pause those entries. If you cancel this holiday later, your entered values will be restored.
                  </div>
                </div>
              </div>
            )}
            <ul className="mt-3 space-y-1.5 rounded-xl bg-gold-50 p-3 text-xs text-ink">
              <li><strong>Date:</strong> {selectedDate}</li>
              <li><strong>Active Customers Affected:</strong> {customers.length}</li>
              <li>
                {pendingBusinessHoliday.type === 'full_day'
                  ? 'Breakfast, Lunch, and Dinner will all be cancelled.'
                  : `Only ${pendingBusinessHoliday.type} will be cancelled; other meals remain active.`}
              </li>
              <li><strong>Billing Rule:</strong> Zero food charges will be generated for cancelled meals.</li>
            </ul>
            <div className="mt-4">
              <label className="mb-1 block text-xs font-medium text-ink">Reason / Note</label>
              <input
                type="text"
                value={holidayReason}
                onChange={(e) => setHolidayReason(e.target.value)}
                placeholder="e.g., Festival / Kitchen Maintenance"
                className="w-full rounded-xl border border-ivory-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="mt-5 flex justify-end gap-3">
              <button
                onClick={() => setPendingBusinessHoliday(null)}
                className="rounded-xl border border-ivory-200 px-4 py-2 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                onClick={confirmBusinessHoliday}
                className="rounded-xl bg-terracotta px-4 py-2 text-sm font-semibold text-white hover:bg-terracotta-700"
              >
                {pendingBusinessHoliday.existingEntriesCount > 0 ? 'Mark Holiday Anyway' : 'Confirm Holiday'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel Scheduled Holiday?"
        description="This will cancel the holiday, re-enable meal entries for this date/timing, and restore any previously entered meal values."
        confirmLabel="Cancel Holiday"
        variant="warning"
        onConfirm={confirmCancelHoliday}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
