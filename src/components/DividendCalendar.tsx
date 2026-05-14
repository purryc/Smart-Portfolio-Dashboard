import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import TickerHoverCard from './TickerHoverCard';

interface DividendEvent {
  id: string;
  ticker: string;
  record_date: string | null;
  ex_dividend_date: string;
  payment_date: string;
  amount: number;
  currency: string;
  fetched_at: number;
  updated_at: number;
}

interface PortfolioHolding {
  ticker: string;
  shares: number;
  market_value: number | null;
  allocation_target: number | null;
}

interface DividendCalendarProps {
  onRefresh?: () => void;
}

type CalendarMode = 'month' | 'week';
type CalendarItemType = 'record' | 'ex' | 'payment' | 'buy' | 'sell';

interface CalendarItem {
  id: string;
  date: string;
  ticker: string;
  type: CalendarItemType;
  label: string;
  amount: number;
  currency: string;
  estimatedPayout: number | null;
}

const typeStyles: Record<CalendarItemType, string> = {
  buy: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  ex: 'border-rose-200 bg-rose-50 text-rose-800',
  record: 'border-amber-200 bg-amber-50 text-amber-900',
  payment: 'border-lime-200 bg-lime-50 text-lime-800',
  sell: 'border-violet-200 bg-violet-50 text-violet-800',
};

const typeLabels: Record<CalendarItemType, string> = {
  record: 'Record',
  ex: 'Ex-date',
  payment: 'Payment',
  buy: 'Buy window',
  sell: 'Sell window',
};

const money = (value: number, currency = 'CAD') => new Intl.NumberFormat('en-CA', {
  style: 'currency',
  currency,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(value);

const parseDate = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const addDays = (date: Date, days: number) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const startOfWeek = (date: Date) => addDays(date, -date.getDay());

const sameMonth = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();

const formatShort = (date: string) => new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric' }).format(parseDate(date));

const daysUntil = (date: string) => {
  const today = parseDate(dateKey(new Date()));
  return Math.ceil((parseDate(date).getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
};

export default function DividendCalendar({ onRefresh }: DividendCalendarProps) {
  const [dividends, setDividends] = useState<DividendEvent[]>([]);
  const [holdings, setHoldings] = useState<PortfolioHolding[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [newTicker, setNewTicker] = useState('');
  const [syncingTicker, setSyncingTicker] = useState<string | null>(null);
  const [mode, setMode] = useState<CalendarMode>('month');
  const [cursorDate, setCursorDate] = useState(() => new Date());

  useEffect(() => {
    void fetchDividends();
  }, []);

  const fetchDividends = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/dividends');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to fetch dividends');
      setDividends(data.dividends || []);
      setHoldings(data.holdings || []);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch dividends');
    } finally {
      setLoading(false);
    }
  };

  const syncSingleTicker = async (ticker: string) => {
    try {
      setSyncingTicker(ticker);
      const response = await fetch(`/api/dividends/sync/${encodeURIComponent(ticker)}`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to sync dividend');
      setError('');
      void fetchDividends();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync dividend');
    } finally {
      setSyncingTicker(null);
    }
  };

  const syncAllTickers = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/dividends/sync-all', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to sync dividends');
      setError('');
      void fetchDividends();
      onRefresh?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync dividends');
    } finally {
      setLoading(false);
    }
  };

  const handleAddTicker = async () => {
    const ticker = newTicker.trim().toUpperCase();
    if (!ticker) return;
    await syncSingleTicker(ticker);
    setNewTicker('');
  };

  const holdingByTicker = useMemo(() => {
    const map = new Map<string, PortfolioHolding>();
    for (const holding of holdings) {
      map.set(holding.ticker.toUpperCase(), holding);
    }
    return map;
  }, [holdings]);

  const calendarItems = useMemo(() => {
    const items: CalendarItem[] = [];
    for (const dividend of dividends) {
      const shares = holdingByTicker.get(dividend.ticker.toUpperCase())?.shares || 0;
      const estimatedPayout = shares > 0 ? shares * dividend.amount : null;
      const addItem = (date: string, type: CalendarItemType, label: string) => {
        items.push({
          id: `${dividend.id}-${type}-${date}`,
          date,
          ticker: dividend.ticker,
          type,
          label,
          amount: dividend.amount,
          currency: dividend.currency,
          estimatedPayout,
        });
      };

      if (dividend.record_date) addItem(dividend.record_date, 'record', 'Record date');
      addItem(dividend.ex_dividend_date, 'ex', 'Ex-dividend date');
      addItem(dividend.payment_date, 'payment', 'Payment date');

      const exDate = parseDate(dividend.ex_dividend_date);
      for (let offset = -5; offset <= -3; offset++) {
        addItem(dateKey(addDays(exDate, offset)), 'buy', 'Buy for eligibility');
      }

      const paymentDate = parseDate(dividend.payment_date);
      for (let offset = 1; offset <= 3; offset++) {
        addItem(dateKey(addDays(paymentDate, offset)), 'sell', 'Sell after payment');
      }
    }
    return items;
  }, [dividends, holdingByTicker]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of calendarItems) {
      const existing = map.get(item.date) || [];
      existing.push(item);
      map.set(item.date, existing);
    }
    return map;
  }, [calendarItems]);

  const visibleDays = useMemo(() => {
    if (mode === 'week') {
      const start = startOfWeek(cursorDate);
      return Array.from({ length: 7 }, (_, index) => addDays(start, index));
    }

    const first = new Date(cursorDate.getFullYear(), cursorDate.getMonth(), 1);
    const gridStart = startOfWeek(first);
    return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
  }, [cursorDate, mode]);

  const upcomingStrategies = useMemo(() => {
    return dividends
      .slice()
      .sort((a, b) => parseDate(a.ex_dividend_date).getTime() - parseDate(b.ex_dividend_date).getTime())
      .slice(0, 10)
      .map((dividend) => {
        const holding = holdingByTicker.get(dividend.ticker.toUpperCase());
        return {
          ...dividend,
          shares: holding?.shares || 0,
          estimatedPayout: holding?.shares ? holding.shares * dividend.amount : null,
          buyWindow: `${formatShort(dateKey(addDays(parseDate(dividend.ex_dividend_date), -5)))} - ${formatShort(dateKey(addDays(parseDate(dividend.ex_dividend_date), -3)))}`,
          sellWindow: `${formatShort(dateKey(addDays(parseDate(dividend.payment_date), 1)))} - ${formatShort(dateKey(addDays(parseDate(dividend.payment_date), 3)))}`,
        };
      });
  }, [dividends, holdingByTicker]);

  const moveCursor = (direction: -1 | 1) => {
    const next = new Date(cursorDate);
    if (mode === 'month') {
      next.setMonth(next.getMonth() + direction);
    } else {
      next.setDate(next.getDate() + direction * 7);
    }
    setCursorDate(next);
  };

  const title = mode === 'month'
    ? new Intl.DateTimeFormat('en-CA', { month: 'long', year: 'numeric' }).format(cursorDate)
    : `${formatShort(dateKey(visibleDays[0]))} - ${formatShort(dateKey(visibleDays[6]))}`;

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-teal-100 p-3 text-teal-700">
                <CalendarDays className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-slate-950">Dividend Strategy Calendar</h2>
                <p className="text-sm text-slate-500">Record date, ex-date, payment date, buy window, and sell window.</p>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 md:flex-row md:items-end">
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">Add ticker</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newTicker}
                  onChange={(event) => setNewTicker(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && void handleAddTicker()}
                  placeholder="XDIV, XEI, GOOGL"
                  className="w-48 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-200"
                />
                <button
                  onClick={() => void handleAddTicker()}
                  disabled={syncingTicker === newTicker.trim().toUpperCase()}
                  className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:bg-slate-400"
                >
                  {syncingTicker === newTicker.trim().toUpperCase() ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  Add
                </button>
              </div>
            </div>

            <button
              onClick={() => void syncAllTickers()}
              disabled={loading || dividends.length === 0}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-400"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Sync All
            </button>
          </div>
        </div>

        {error && <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <button onClick={() => moveCursor(-1)} className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="min-w-64 text-center text-lg font-semibold text-slate-950">{title}</div>
            <button onClick={() => moveCursor(1)} className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setCursorDate(new Date())} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Today</button>
            {(['month', 'week'] as CalendarMode[]).map((item) => (
              <button
                key={item}
                onClick={() => setMode(item)}
                className={`rounded-xl px-3 py-2 text-sm font-semibold capitalize transition ${mode === item ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <div key={day} className="px-3 py-3">{day}</div>)}
        </div>

        <div className="grid grid-cols-7">
          {visibleDays.map((day) => {
            const key = dateKey(day);
            const dayItems = itemsByDate.get(key) || [];
            const isToday = key === dateKey(new Date());
            const muted = mode === 'month' && !sameMonth(day, cursorDate);
            return (
              <div key={key} className={`min-h-32 border-b border-r border-slate-100 p-2 ${muted ? 'bg-slate-50/70 text-slate-400' : 'bg-white text-slate-900'}`}>
                <div className={`mb-2 flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold ${isToday ? 'bg-teal-700 text-white' : ''}`}>
                  {day.getDate()}
                </div>
                <div className="space-y-1">
                  {dayItems.slice(0, mode === 'week' ? 8 : 4).map((item) => (
                    <div key={item.id} className={`rounded-lg border px-2 py-1 text-xs leading-4 ${typeStyles[item.type]}`}>
                      <div className="flex items-center justify-between gap-2">
                        <TickerHoverCard ticker={item.ticker} variant="compact" snapshot={{ stage: typeLabels[item.type] }} />
                        <span>{typeLabels[item.type]}</span>
                      </div>
                      {item.estimatedPayout !== null && (item.type === 'payment' || item.type === 'ex') && (
                        <div className="mt-0.5 font-medium">{money(item.estimatedPayout, item.currency)}</div>
                      )}
                    </div>
                  ))}
                  {dayItems.length > (mode === 'week' ? 8 : 4) && (
                    <div className="text-xs font-medium text-slate-500">+{dayItems.length - (mode === 'week' ? 8 : 4)} more</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-6 py-5">
            <h3 className="text-lg font-semibold text-slate-950">Upcoming Capture Plans</h3>
            <p className="mt-1 text-sm text-slate-500">Buy 3-5 days before ex-date; sell only after the payment date if the dividend capture plan is complete.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-6 py-4 font-medium">Ticker</th>
                  <th className="px-6 py-4 font-medium">Record</th>
                  <th className="px-6 py-4 font-medium">Ex-date</th>
                  <th className="px-6 py-4 font-medium">Payment</th>
                  <th className="px-6 py-4 font-medium">Buy Window</th>
                  <th className="px-6 py-4 font-medium">Sell Window</th>
                  <th className="px-6 py-4 text-right font-medium">Est. Payout</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {upcomingStrategies.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-6 py-4">
                      <TickerHoverCard
                        ticker={item.ticker}
                        variant="table"
                        snapshot={{
                          stage: 'Dividend',
                          reasons: [`Ex ${formatShort(item.ex_dividend_date)} / Payment ${formatShort(item.payment_date)}`],
                        }}
                      />
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">{item.record_date ? formatShort(item.record_date) : '-'}</td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <span className="font-medium text-amber-700">{formatShort(item.ex_dividend_date)}</span>
                      <span className="ml-2 text-xs text-slate-400">{daysUntil(item.ex_dividend_date)}d</span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">{formatShort(item.payment_date)}</td>
                    <td className="whitespace-nowrap px-6 py-4 text-blue-700">{item.buyWindow}</td>
                    <td className="whitespace-nowrap px-6 py-4 text-rose-700">{item.sellWindow}</td>
                    <td className="whitespace-nowrap px-6 py-4 text-right font-semibold text-slate-950">
                      {item.estimatedPayout !== null ? money(item.estimatedPayout, item.currency) : <span className="text-slate-400">Add shares</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!upcomingStrategies.length && (
              <div className="p-10 text-center text-sm text-slate-500">Add a ticker to start building dividend capture windows.</div>
            )}
          </div>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <h3 className="text-lg font-semibold text-slate-950">Legend</h3>
          <div className="mt-4 space-y-3">
            {(['buy', 'record', 'ex', 'payment', 'sell'] as CalendarItemType[]).map((type) => (
              <div key={type} className={`rounded-xl border px-3 py-2 text-sm ${typeStyles[type]}`}>
                <span className="font-semibold">{typeLabels[type]}</span>
              </div>
            ))}
          </div>
          <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm font-semibold text-slate-900">Passive income target</p>
            <p className="mt-2 text-sm text-slate-600">Goal: CAD 8,100 per month. Estimated payouts appear when Wealthsimple shares are synced.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
