import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { Calendar, ChevronLeft, ChevronRight, List, RefreshCw } from 'lucide-react';
import type { DividendWindow } from '../engine/types';
import InfoTip from './InfoTip';
import TickerHoverCard from './TickerHoverCard';

const panelSx = { bgcolor: '#1e293b', borderRadius: 2, border: '1px solid #334155', color: '#e2e8f0' };
const borderColor = '#334155';

const statusColor = (status: DividendWindow['status']) => {
  if (status === 'open') return '#22c55e';
  if (status === 'closed') return '#ef4444';
  return '#f59e0b';
};

const money = (value: number | null) => value === null || value === undefined
  ? '-'
  : new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(value);

const dateText = (value: string | null) => value || '-';
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const parseDate = (value: string | null) => value ? new Date(`${value}T00:00:00`) : null;
const addMonths = (date: Date, delta: number) => new Date(date.getFullYear(), date.getMonth() + delta, 1);

const sortWindows = (windows: DividendWindow[]) => {
  const order: Record<DividendWindow['status'], number> = { open: 0, upcoming: 1, closed: 2 };
  return [...windows].sort((a, b) => {
    const statusDiff = order[a.status] - order[b.status];
    if (statusDiff) return statusDiff;
    return String(a.ex_div_date || '').localeCompare(String(b.ex_div_date || '')) || a.ticker.localeCompare(b.ticker);
  });
};

const calendarDays = (month: Date) => {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return date;
  });
};

export default function DividendWindowPanel() {
  const [windows, setWindows] = useState<DividendWindow[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [calendarMonth, setCalendarMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));

  const load = async (syncAll = false) => {
    setLoading(!syncAll);
    setSyncing(syncAll);
    setError('');
    try {
      const response = await fetch(`/api/dividend/windows${syncAll ? '?sync=all' : ''}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to fetch dividend windows.');
      const nextWindows = Array.isArray(data.windows) ? data.windows : [];
      setWindows(nextWindows);
      const firstFuture = sortWindows(nextWindows).find((item) => item.status === 'open' || item.status === 'upcoming');
      const target = parseDate(firstFuture?.ex_div_date || null);
      if (target) setCalendarMonth(new Date(target.getFullYear(), target.getMonth(), 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch dividend windows.');
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const sortedWindows = useMemo(() => sortWindows(windows), [windows]);
  const monthLabel = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' }).format(calendarMonth);
  const days = useMemo(() => calendarDays(calendarMonth), [calendarMonth]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, Array<{ ticker: string; label: string; tone: string }>>();
    const push = (date: string | null, event: { ticker: string; label: string; tone: string }) => {
      if (!date) return;
      map.set(date, [...(map.get(date) || []), event]);
    };

    for (const item of windows) {
      push(item.ex_div_date, { ticker: item.ticker, label: 'Ex', tone: 'bg-sky-400/15 text-sky-200 border-sky-400/30' });
      push(item.payment_date, { ticker: item.ticker, label: 'Pay', tone: 'bg-emerald-400/15 text-emerald-200 border-emerald-400/30' });

      const open = parseDate(item.buy_window_open);
      const close = parseDate(item.buy_window_close);
      if (!open || !close) continue;
      for (const cursor = new Date(open); cursor <= close; cursor.setDate(cursor.getDate() + 1)) {
        push(dayKey(cursor), { ticker: item.ticker, label: 'Buy', tone: 'bg-amber-400/15 text-amber-200 border-amber-400/30' });
      }
    }
    return map;
  }, [windows]);

  return (
    <Card sx={panelSx}>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, mb: 3, flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Calendar size={22} color="#38bdf8" />
            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Typography variant="h6" sx={{ color: '#f8fafc', fontWeight: 700 }}>Dividend Windows / 分红窗口</Typography>
                <InfoTip content="这里是规划用窗口：Ex 是除息日，Pay 是预计付款日，Buy 是为了赶上这次分红而需要提前买入的窗口。它不代表真实到账收入。" title="分红窗口" />
              </Box>
              <Typography variant="body2" sx={{ color: '#94a3b8' }}>Ex-dividend timing and buy-window planning. Predictions stay here only.</Typography>
            </Box>
          </Box>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-600 bg-slate-900 p-1">
              <button
                type="button"
                onClick={() => setView('list')}
                className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-bold ${view === 'list' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}
              >
                <List className="h-4 w-4" /> List
              </button>
              <button
                type="button"
                onClick={() => setView('calendar')}
                className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-bold ${view === 'calendar' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}
              >
                <Calendar className="h-4 w-4" /> Calendar
              </button>
            </div>
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={syncing}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-bold text-slate-200 transition hover:bg-slate-700 disabled:text-slate-500"
              title="Updates dividend-window forecasts, not actual received monthly income."
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              Sync window data
            </button>
          </div>
        </Box>

        {loading && <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>}
        {error && <Alert severity="error" sx={{ bgcolor: '#450a0a', color: '#fecaca' }}>{error}</Alert>}
        {!loading && !error && !windows.length && <Alert severity="info">No dividend windows</Alert>}

        {!loading && !error && windows.length > 0 && view === 'list' && (
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  {['Ticker', 'Ex-Div Date', 'Record Date', 'Pay Date', 'Est Amount', 'Buy Window'].map((label) => (
                    <TableCell key={label} sx={{ color: '#94a3b8', borderColor, fontWeight: 700 }}>{label}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {sortedWindows.map((window) => (
                  <TableRow key={`${window.ticker}-${window.ex_div_date}-${window.payment_date}`}>
                    <TableCell sx={{ color: '#f8fafc', borderColor, fontWeight: 700 }}>
                      <TickerHoverCard
                        ticker={window.ticker}
                        variant="table"
                        snapshot={{
                          stage: window.status,
                          reasons: [`Ex ${dateText(window.ex_div_date)} / Pay ${dateText(window.payment_date)}`],
                        }}
                      />
                    </TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{dateText(window.ex_div_date)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{dateText(window.record_date)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{dateText(window.payment_date)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>{money(window.estimated_amount)}</TableCell>
                    <TableCell sx={{ color: '#cbd5e1', borderColor }}>
                      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                        <Chip
                          label={window.status}
                          size="small"
                          sx={{ alignSelf: 'flex-start', bgcolor: `${statusColor(window.status)}22`, color: statusColor(window.status), fontWeight: 700, textTransform: 'capitalize' }}
                        />
                        <Typography variant="caption" sx={{ color: '#94a3b8' }}>{window.buy_window_open} to {window.buy_window_close}</Typography>
                      </Box>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {!loading && !error && windows.length > 0 && view === 'calendar' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button onClick={() => setCalendarMonth(addMonths(calendarMonth, -1))} className="rounded-lg border border-slate-600 p-2 text-slate-200 hover:bg-slate-700"><ChevronLeft className="h-4 w-4" /></button>
                <button onClick={() => setCalendarMonth(addMonths(calendarMonth, 1))} className="rounded-lg border border-slate-600 p-2 text-slate-200 hover:bg-slate-700"><ChevronRight className="h-4 w-4" /></button>
                <button onClick={() => setCalendarMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))} className="rounded-lg border border-slate-600 px-3 py-2 text-sm font-bold text-slate-200 hover:bg-slate-700">Today</button>
              </div>
              <h3 className="text-lg font-bold text-slate-50">{monthLabel}</h3>
            </div>
            <div className="grid grid-cols-7 border-l border-t border-slate-700 text-xs font-bold uppercase tracking-wide text-slate-500">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label) => (
                <div key={label} className="border-b border-r border-slate-700 bg-slate-900 px-2 py-2">{label}</div>
              ))}
              {days.map((date) => {
                const key = dayKey(date);
                const inMonth = monthKey(date) === monthKey(calendarMonth);
                const events = eventsByDate.get(key) || [];
                return (
                  <div key={key} className={`min-h-28 border-b border-r border-slate-700 p-2 ${inMonth ? 'bg-slate-900/40' : 'bg-slate-950/40 text-slate-600'}`}>
                    <div className="mb-2 text-sm font-bold text-slate-200">{date.getDate()}</div>
                    <div className="space-y-1">
                      {events.slice(0, 4).map((event, index) => (
                        <div key={`${event.ticker}-${event.label}-${index}`} className={`flex min-w-0 items-center gap-1 rounded border px-1.5 py-1 text-[11px] font-bold ${event.tone}`}>
                          <TickerHoverCard ticker={event.ticker} variant="compact" className="min-w-0" snapshot={{ stage: event.label }} />
                          <span className="shrink-0">{event.label}</span>
                        </div>
                      ))}
                      {events.length > 4 && <div className="text-[11px] text-slate-500">+{events.length - 4} more</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
