import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';

interface Holding {
  ticker: string;
  shares: number;
  cost_basis: number | null;
  market_value: number | null;
  currency: string;
  account_name: string | null;
  allocation_target: number | null;
  source: string;
  updated_at: number;
}

interface WealthsimpleSummary {
  accounts: Array<{ account_id: string; name: string | null; currency: string | null; net_liquidation_value: number | null }>;
  holdings: Holding[];
  dividends: Array<{ ticker: string | null; amount: number | null; currency: string | null; occurred_at: string | null; description: string | null }>;
  netWorth: Array<{ snapshot_date: string; net_liquidation_value: number | null; net_deposits: number | null }>;
  syncState: { status: string; message: string | null; last_synced_at: number | null } | null;
}

const money = (value: number, currency = 'CAD') => new Intl.NumberFormat('en-CA', {
  style: 'currency',
  currency,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(value);

const MONTHLY_TARGET = 8100;

export default function WealthsimplePanel() {
  const [summary, setSummary] = useState<WealthsimpleSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({ username: '', password: '', otp: '' });

  const fetchSummary = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch('/api/portfolio/summary');
      const data = await response.json();
      setSummary(data);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSummary();
  }, [fetchSummary]);

  const login = async () => {
    setMessage('');
    const response = await fetch('/api/wealthsimple/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error || 'Login failed.');
      return;
    }
    setMessage(data.message || 'Login successful.');
    setForm({ username: form.username, password: '', otp: '' });
    void fetchSummary();
  };

  const sync = async () => {
    setIsSyncing(true);
    setMessage('');
    try {
      const response = await fetch('/api/wealthsimple/sync', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Sync failed.');
      setSummary(data.summary);
      setMessage(data.message || 'Sync completed.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Sync failed.');
    } finally {
      setIsSyncing(false);
    }
  };

  const totals = useMemo(() => {
    const marketValue = (summary?.holdings || []).reduce((sum, holding) => sum + (holding.market_value || 0), 0);
    const recentMonthlyDividends = (summary?.dividends || [])
      .filter((item) => item.amount)
      .slice(0, 90)
      .reduce((sum, item) => sum + Number(item.amount || 0), 0) / 3;
    return {
      marketValue,
      monthlyDividendEstimate: recentMonthlyDividends || 0,
      targetProgress: Math.min(100, Math.round(((recentMonthlyDividends || 0) / MONTHLY_TARGET) * 100)),
    };
  }, [summary]);

  const lastSynced = summary?.syncState?.last_synced_at
    ? new Date(summary.syncState.last_synced_at).toLocaleString()
    : 'Never';

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-emerald-100 p-3 text-emerald-700">
              <Wallet className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.24em] text-emerald-700">Wealthsimple Canada</p>
              <h2 className="text-xl font-bold text-slate-950">Holdings Sync</h2>
              <p className="text-sm text-slate-500">Uses local WSL Python bridge and stores the session outside the repo.</p>
            </div>
          </div>
          <button
            onClick={() => void sync()}
            disabled={isSyncing}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-400"
          >
            <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
            Sync Now
          </button>
        </div>

        {message && (
          <div className="mt-4 flex gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{message}</span>
          </div>
        )}
      </div>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-sm text-slate-500">Portfolio value</p>
          <p className="mt-3 text-3xl font-bold text-slate-950">{money(totals.marketValue || 0)}</p>
          <p className="mt-2 text-sm text-slate-500">{summary?.holdings.length || 0} holdings</p>
        </div>
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-sm text-slate-500">Monthly dividend pace</p>
          <p className="mt-3 text-3xl font-bold text-slate-950">{money(totals.monthlyDividendEstimate)}</p>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${totals.targetProgress}%` }} />
          </div>
          <p className="mt-2 text-sm text-slate-500">{totals.targetProgress}% of {money(MONTHLY_TARGET)} target</p>
        </div>
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-sm text-slate-500">Last sync</p>
          <p className="mt-3 text-lg font-semibold text-slate-950">{isLoading ? 'Loading...' : lastSynced}</p>
          <p className="mt-2 text-sm text-slate-500">{summary?.syncState?.message || 'Install ws-api and log in to start.'}</p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_1fr]">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-slate-100 p-3 text-slate-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-950">First Login</h3>
              <p className="text-sm text-slate-500">TOTP is optional until Wealthsimple asks for it.</p>
            </div>
          </div>
          <div className="mt-5 space-y-3">
            <input value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} placeholder="Email" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100" />
            <input value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} type="password" placeholder="Password" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100" />
            <input value={form.otp} onChange={(event) => setForm({ ...form, otp: event.target.value })} placeholder="TOTP code" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100" />
            <button onClick={() => void login()} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-800">
              <Lock className="h-4 w-4" />
              Save Session
            </button>
          </div>
          <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            Run `pip install ws-api` in WSL before login. Session tokens are sensitive and are stored in app data, not git.
          </div>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-6 py-5">
            <h3 className="text-lg font-semibold text-slate-950">Holdings</h3>
            <p className="mt-1 text-sm text-slate-500">Allocation targets are seeded from your main portfolio and shares update from Wealthsimple.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-6 py-4 font-medium">Ticker</th>
                  <th className="px-6 py-4 text-right font-medium">Shares</th>
                  <th className="px-6 py-4 text-right font-medium">Market Value</th>
                  <th className="px-6 py-4 text-right font-medium">Target</th>
                  <th className="px-6 py-4 font-medium">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(summary?.holdings || []).map((holding) => (
                  <tr key={holding.ticker} className="hover:bg-slate-50">
                    <td className="px-6 py-4 font-semibold text-slate-950">{holding.ticker}</td>
                    <td className="px-6 py-4 text-right">{holding.shares.toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
                    <td className="px-6 py-4 text-right">{holding.market_value ? money(holding.market_value, holding.currency) : '-'}</td>
                    <td className="px-6 py-4 text-right">{holding.allocation_target ? `${holding.allocation_target}%` : '-'}</td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${holding.source === 'wealthsimple' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                        {holding.source === 'wealthsimple' && <CheckCircle2 className="h-3 w-3" />}
                        {holding.source}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
