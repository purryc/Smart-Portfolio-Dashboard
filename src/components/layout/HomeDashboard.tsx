import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, DollarSign, RefreshCw, Sparkles, TrendingUp, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const MONTHLY_TARGET = 8100;
const COLORS = ['#38bdf8', '#22c55e', '#a78bfa', '#f59e0b'];

interface PortfolioSummary {
  totalMarketValue?: number;
  monthlyDividendEstimate?: number;
  targetProgress?: number;
  dividendProjection?: {
    source?: string;
    holdingsCount?: number;
    dividendPayers?: number;
    monthlyCad?: number;
  };
  holdings?: unknown[];
  accounts?: unknown[];
  netWorth?: Array<{ snapshot_date: string; net_liquidation_value: number | null; net_deposits?: number | null }>;
  syncState?: { message?: string | null; last_synced_at?: number | null } | null;
}

interface PortfolioLayer {
  layer: number;
  label: string;
  total_value: number;
  count: number;
  pct_of_portfolio: number;
}

interface MonthlyDividend {
  month: string;
  cadTotal: number;
  usdTotal: number;
  totalCad: number;
  count: number;
}

interface HomeDashboardProps {
  exchangeRate: number;
}

const money = (value: number, currency = 'CAD') => new Intl.NumberFormat('en-CA', {
  style: 'currency',
  currency,
  maximumFractionDigits: 0,
}).format(Number(value || 0));

const monthShort = (value: string) => {
  const [year, month] = value.split('-').map(Number);
  if (!year || !month) return value;
  return new Intl.DateTimeFormat('en-CA', { month: 'short', year: '2-digit' }).format(new Date(year, month - 1, 1));
};

const layerLabel = (layer: PortfolioLayer) => {
  const labels: Record<number, string> = {
    1: 'ETF / Self-directed core',
    2: 'Direct indexing',
    3: 'Managed / private credit',
    4: 'Crypto',
  };
  return labels[layer.layer] || layer.label;
};

export default function HomeDashboard({ exchangeRate }: HomeDashboardProps) {
  const [summary, setSummary] = useState<PortfolioSummary | null>(null);
  const [layers, setLayers] = useState<PortfolioLayer[]>([]);
  const [monthly, setMonthly] = useState<MonthlyDividend[]>([]);
  const [dividendNeedsSync, setDividendNeedsSync] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const run = async () => {
      setLoading(true);
      setError('');
      try {
        const [summaryResponse, layersResponse, monthlyResponse] = await Promise.all([
          fetch('/api/portfolio/summary'),
          fetch('/api/portfolio/layers'),
          fetch('/api/dividend/monthly'),
        ]);
        const [summaryData, layersData, monthlyData] = await Promise.all([
          summaryResponse.json(),
          layersResponse.json(),
          monthlyResponse.json(),
        ]);
        if (!summaryResponse.ok) throw new Error(summaryData.error || 'Failed to fetch portfolio summary.');
        if (!layersResponse.ok) throw new Error(layersData.error || 'Failed to fetch portfolio layers.');
        if (!monthlyResponse.ok) throw new Error(monthlyData.error || 'Failed to fetch monthly dividends.');
        setSummary(summaryData);
        setLayers(Array.isArray(layersData.layers) ? layersData.layers : []);
        setMonthly(Array.isArray(monthlyData.monthly) ? monthlyData.monthly : []);
        setDividendNeedsSync(Boolean(monthlyData.needsSync));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load home dashboard.');
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, []);

  const actualLatestMonthly = monthly[monthly.length - 1]?.totalCad || 0;
  const projectedMonthly = Number(summary?.monthlyDividendEstimate || 0);
  const projectionDetail = summary?.dividendProjection?.source === 'yahoo+current_holdings'
    ? `Yahoo Finance x ${summary.dividendProjection.dividendPayers || 0}/${summary.dividendProjection.holdingsCount || 0} current holdings`
    : 'Yahoo Finance x current holdings';
  const hasDividendHistory = monthly.length > 0;
  const previousYearMonth = monthly.length > 12 ? monthly[monthly.length - 13]?.totalCad || 0 : 0;
  const yoyChange = actualLatestMonthly - previousYearMonth;
  const targetProgress = Math.min(100, Math.max(0, (projectedMonthly / MONTHLY_TARGET) * 100));
  const trendData = monthly.slice(-12).map((item) => ({ ...item, label: monthShort(item.month) }));
  const layerChartData = useMemo(
    () => layers.map((layer) => ({ name: `L${layer.layer}`, label: layerLabel(layer), value: layer.total_value, pct: layer.pct_of_portfolio, count: layer.count })),
    [layers],
  );

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800">
        <div className="flex items-center gap-3 text-slate-300">
          <RefreshCw className="h-5 w-5 animate-spin" />
          Loading portfolio overview...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-4 text-rose-100">
        <div className="flex items-center gap-2 font-semibold"><AlertCircle className="h-5 w-5" />{error}</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={Wallet} label="Net Worth" value={money(summary?.totalMarketValue || 0)} detail={`${summary?.accounts?.length || 0} accounts · ${summary?.holdings?.length || 0} holdings`} />
        <MetricCard icon={DollarSign} label="Projected Monthly Dividend" value={money(projectedMonthly)} detail={projectionDetail} />
        <MetricCard icon={TrendingUp} label="YoY $ Change" value={`${yoyChange >= 0 ? '+' : ''}${money(yoyChange)}`} detail={previousYearMonth ? 'Compared with same month last year' : 'Needs 13 months of dividend history'} tone={yoyChange >= 0 ? 'positive' : 'negative'} />
        <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-slate-400">Monthly Target</p>
              <p className="mt-2 text-2xl font-bold text-slate-50">{Math.round(targetProgress)}%</p>
            </div>
            <div className="rounded-lg bg-sky-400/10 p-2 text-sky-300"><DollarSign className="h-5 w-5" /></div>
          </div>
          <div className="mt-5 h-2 overflow-hidden rounded-full bg-slate-700">
            <div className="h-full rounded-full bg-sky-400" style={{ width: `${targetProgress}%` }} />
          </div>
          <p className="mt-3 text-sm text-slate-400">Toward {money(MONTHLY_TARGET)}/month</p>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
          <div className="mb-4">
            <h2 className="text-lg font-bold text-slate-50">Portfolio Layers</h2>
            <p className="text-sm text-slate-400">L1 ETF / L2 Direct Indexing / L3 Managed / L4 Crypto breakdown</p>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={layerChartData} dataKey="value" nameKey="label" cx="50%" cy="50%" innerRadius={72} outerRadius={118} paddingAngle={3}>
                    {layerChartData.map((entry, index) => <Cell key={entry.name} fill={COLORS[index % COLORS.length]} />)}
                  </Pie>
                  <Tooltip formatter={(value: number) => money(value)} contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, color: '#e2e8f0' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-2">
              {layerChartData.map((layer, index) => (
                <div key={layer.name} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: COLORS[index % COLORS.length] }} />
                      <span className="truncate text-sm font-semibold text-slate-100">{layer.name}</span>
                    </div>
                    <span className="text-sm text-slate-300">{layer.pct}%</span>
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-500">{layer.label}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
          <div className="mb-4">
            <h2 className="text-lg font-bold text-slate-50">Monthly Dividend Trend</h2>
            <p className="text-sm text-slate-400">Totals shown in CAD using USD/CAD {exchangeRate.toFixed(4)}</p>
          </div>
          <div className="h-80">
            {trendData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendData} margin={{ top: 8, right: 20, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8' }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94a3b8' }} />
                  <Tooltip formatter={(value: number) => money(value)} cursor={{ fill: '#1e293b' }} contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, color: '#e2e8f0' }} />
                  <Bar dataKey="totalCad" name="Actual received CAD" fill="#38bdf8" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center rounded-lg border border-slate-700 bg-slate-900 p-6 text-center text-sm leading-6 text-slate-400">
                No actual received dividend history yet. Import local investment statements or sync Wealthsimple; Dividend Windows forecasts are not counted here.
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
        <div className="mb-4 flex items-center gap-3">
          <div className="rounded-lg bg-sky-400/10 p-2 text-sky-300"><Sparkles className="h-5 w-5" /></div>
          <div>
            <h2 className="text-lg font-bold text-slate-50">Latest Insights</h2>
            <p className="text-sm text-slate-400">Portfolio and income signals from the current data set</p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Insight title="Dividend Target" body={`${money(projectedMonthly)} projected monthly dividend income is ${Math.round(targetProgress)}% of the ${money(MONTHLY_TARGET)} target. Actual received dividend history is ${hasDividendHistory ? `${money(actualLatestMonthly)} latest month` : dividendNeedsSync ? 'waiting for local statements or Wealthsimple sync' : 'empty'}.`} />
          <Insight title="Portfolio Shape" body={layers.length ? `${layers[0]?.pct_of_portfolio || 0}% of capital is in ${layers[0]?.label || 'Layer 1'}.` : 'Sync holdings to populate layer analysis.'} />
          <Insight title="Sync State" body={summary?.syncState?.message || 'Connect Wealthsimple and import dividend data to expand the overview.'} />
        </div>
      </section>
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, detail, tone = 'neutral' }: { icon: LucideIcon; label: string; value: string; detail: string; tone?: 'neutral' | 'positive' | 'negative' }) {
  const toneClass = tone === 'positive' ? 'text-emerald-300' : tone === 'negative' ? 'text-rose-300' : 'text-slate-50';
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-400">{label}</p>
          <p className={`mt-2 text-2xl font-bold ${toneClass}`}>{value}</p>
        </div>
        <div className="rounded-lg bg-sky-400/10 p-2 text-sky-300"><Icon className="h-5 w-5" /></div>
      </div>
      <p className="mt-3 text-sm text-slate-400">{detail}</p>
    </div>
  );
}

function Insight({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-900 p-4">
      <p className="text-sm font-bold text-slate-100">{title}</p>
      <p className="mt-2 text-sm leading-6 text-slate-400">{body}</p>
    </div>
  );
}
