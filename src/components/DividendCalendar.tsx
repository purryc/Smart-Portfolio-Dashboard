import React, { useEffect, useState } from 'react';
import { Calendar, RefreshCw, Plus, Trash2 } from 'lucide-react';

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

interface DividendCalendarProps {
  onRefresh?: () => void;
}

export default function DividendCalendar({ onRefresh }: DividendCalendarProps) {
  const [dividends, setDividends] = useState<DividendEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [newTicker, setNewTicker] = useState('');
  const [syncingTicker, setSyncingTicker] = useState<string | null>(null);

  useEffect(() => {
    fetchDividends();
  }, []);

  const fetchDividends = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/dividends');
      const data = await response.json();
      if (response.ok) {
        setDividends(data.dividends || []);
        setError('');
      } else {
        setError(data.error || 'Failed to fetch dividends');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch dividends');
    } finally {
      setLoading(false);
    }
  };

  const syncSingleTicker = async (ticker: string) => {
    try {
      setSyncingTicker(ticker);
      const response = await fetch(`/api/dividends/sync/${ticker}`, { method: 'POST' });
      const data = await response.json();
      if (response.ok) {
        setError('');
        fetchDividends();
      } else {
        setError(data.error || 'Failed to sync dividend');
      }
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
      if (response.ok) {
        setError('');
        fetchDividends();
        if (onRefresh) onRefresh();
      } else {
        setError(data.error || 'Failed to sync dividends');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync dividends');
    } finally {
      setLoading(false);
    }
  };

  const handleAddTicker = async () => {
    if (!newTicker.trim()) return;
    
    await syncSingleTicker(newTicker.toUpperCase());
    setNewTicker('');
  };

  const formatDate = (date: string) => {
    return new Date(date).toLocaleDateString('en-CA', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  const getDaysUntil = (date: string) => {
    const now = new Date();
    const target = new Date(date);
    const diff = Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    return diff;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:gap-3">
        <div className="flex-1">
          <label className="mb-2 block text-sm font-medium text-slate-700">Add New Ticker</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={newTicker}
              onChange={(e) => setNewTicker(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && handleAddTicker()}
              placeholder="XDIV, XEI, etc."
              className="flex-1 rounded-2xl border border-slate-300 px-4 py-2 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-200"
            />
            <button
              onClick={handleAddTicker}
              disabled={syncingTicker === newTicker}
              className="inline-flex gap-2 rounded-2xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:bg-slate-400"
            >
              {syncingTicker === newTicker ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Add
            </button>
          </div>
        </div>

        <button
          onClick={syncAllTickers}
          disabled={loading || dividends.length === 0}
          className="inline-flex gap-2 rounded-2xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:bg-slate-400"
        >
          {loading ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Sync All
        </button>
      </div>

      {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      {dividends.length > 0 ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="min-w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-6 py-4 font-medium">Ticker</th>
                <th className="px-6 py-4 font-medium">Ex-Dividend</th>
                <th className="px-6 py-4 font-medium">Payment</th>
                <th className="px-6 py-4 font-medium text-right">Dividend</th>
                <th className="px-6 py-4 font-medium">Days</th>
                <th className="px-6 py-4 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dividends
                .sort((a, b) => new Date(a.payment_date).getTime() - new Date(b.payment_date).getTime())
                .map((dividend) => (
                  <tr key={dividend.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-6 py-4 font-semibold text-slate-900">{dividend.ticker}</td>
                    <td className="whitespace-nowrap px-6 py-4">{formatDate(dividend.ex_dividend_date)}</td>
                    <td className="whitespace-nowrap px-6 py-4">{formatDate(dividend.payment_date)}</td>
                    <td className="whitespace-nowrap px-6 py-4 text-right">
                      ${dividend.amount.toFixed(2)}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                        getDaysUntil(dividend.payment_date) < 7
                          ? 'bg-red-100 text-red-700'
                          : getDaysUntil(dividend.payment_date) < 30
                          ? 'bg-yellow-100 text-yellow-700'
                          : 'bg-green-100 text-green-700'
                      }`}>
                        {getDaysUntil(dividend.payment_date)} days
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <button
                        onClick={() => syncSingleTicker(dividend.ticker)}
                        disabled={syncingTicker === dividend.ticker}
                        className="inline-flex gap-1 rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-600 transition hover:bg-slate-200 disabled:bg-slate-300"
                      >
                        {syncingTicker === dividend.ticker ? (
                          <RefreshCw className="h-3 w-3 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3 w-3" />
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-10 text-center">
          <Calendar className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="mt-4 text-lg font-semibold text-slate-900">No dividend calendar yet</h3>
          <p className="mt-2 text-sm text-slate-500">Add your first ticker to start tracking dividend dates</p>
        </div>
      )}
    </div>
  );
}
