import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, BarChart3, CheckCircle2, DollarSign, RefreshCw, SearchCheck, Sparkles, TrendingUp, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const MONTHLY_TARGET = 8100;
const COLORS = ['#38bdf8', '#22c55e', '#f59e0b', '#f43f5e', '#a78bfa', '#14b8a6', '#eab308', '#fb7185'];
const SCOPES = [{ key: 'family', label: 'Family total' }, { key: 'me', label: 'Shino' }, { key: 'spouse', label: 'Ada' }] as const;
type ScopeKey = typeof SCOPES[number]['key'];

interface PortfolioSummary { totalMarketValue?: number; monthlyDividendEstimate?: number; dividendProjection?: { source?: string; statementBacked?: number; yahooBacked?: number }; holdings?: unknown[]; accounts?: unknown[] }
interface PortfolioLayer { layer: number; label: string; total_value: number; count: number; pct_of_portfolio: number }
interface MonthlyDividend { month: string; cadTotal: number; usdTotal: number; totalCad: number; count: number }
interface TickerSource { ticker: string; totalCad: number; count?: number }
interface MonthlyTickerSources { month: string; tickers: TickerSource[] }
interface DividendTickerChange { ticker: string; currentCad: number; previousCad: number; changeCad: number }
interface FrequencySignal { ticker: string; currentCount: number; previousCount: number }
interface DataQualityMonth { month: string; dividendRows: number; unknownOwnerRows: number; unknownTickerRows: number; usdRows: number; usdMissingFxRows: number; fxEstimatedRows: number; ownerCoverageComplete: boolean; missingOwners: string[]; owners: Record<string, { rows: number; totalCad: number }>; accounts: Record<string, { owner: string; rows: number; totalCad: number }> }
interface DividendInsight { latestMonth: string | null; previousMonth: string | null; latestTotalCad: number; previousTotalCad: number; changeCad: number; changePct: number | null; status: 'insufficient_history' | 'healthy' | 'watch' | 'large_move'; topIncreases: DividendTickerChange[]; topDecreases: DividendTickerChange[]; frequencySignals?: FrequencySignal[]; anomalies: string[] }
interface DividendPayload { defaultScope?: ScopeKey; needsSync?: boolean; statementImport?: { scannedFiles: number; dividendRows: number; duplicateRows?: number; duplicateGroups?: number; unknownOwnerRows?: number; unknownTickerRows?: number; usdRows?: number; usdMissingFxRows?: number; fxEstimatedRows?: number }; monthly: MonthlyDividend[]; monthlyByScope?: Record<string, MonthlyDividend[]>; monthlyByTicker?: MonthlyTickerSources[]; monthlyByTickerByScope?: Record<string, MonthlyTickerSources[]>; insight?: DividendInsight; insightsByScope?: Record<string, DividendInsight>; dataQualityByMonth?: DataQualityMonth[] }
interface GeminiInsight { headline?: string; summary?: string; increaseDrivers?: string[]; decreaseDrivers?: string[]; watchlist?: string[] }

const money = (value: number, currency = 'CAD', digits = 0) => new Intl.NumberFormat('en-CA', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(value || 0));
const roundMoney = (value: number) => Math.round((Number(value) || 0) * 100) / 100;
const monthLabel = (value: string, short = false) => {
  const [year, month] = value.split('-').map(Number);
  if (!year || !month) return value || 'No month';
  return new Intl.DateTimeFormat('en-CA', { month: short ? 'short' : 'long', year: short ? '2-digit' : 'numeric' }).format(new Date(year, month - 1, 1));
};
const layerName = (layer: PortfolioLayer) => ({ 1: 'ETF / Self-directed core', 2: 'Direct indexing', 3: 'Managed / private credit', 4: 'Crypto' }[layer.layer] || layer.label);
const changeLabel = (item?: DividendTickerChange) => item ? `${item.ticker} ${item.changeCad >= 0 ? '+' : ''}${money(item.changeCad, 'CAD', 2)}` : 'No material change';
const frequencyLabel = (item?: FrequencySignal) => item ? `${item.ticker}: ${item.previousCount} -> ${item.currentCount} payments` : 'No obvious payment-count shift';

function buildMonthInsight(month: string, monthly: MonthlyDividend[], monthlyByTicker: MonthlyTickerSources[], quality?: DataQualityMonth): DividendInsight | null {
  const index = monthly.findIndex((item) => item.month === month);
  if (index < 0) return null;
  const current = monthly[index];
  const previous = index > 0 ? monthly[index - 1] : null;
  const currentSources = monthlyByTicker.find((item) => item.month === month)?.tickers || [];
  const previousSources = previous ? monthlyByTicker.find((item) => item.month === previous.month)?.tickers || [] : [];
  const currentByTicker = new Map(currentSources.map((item) => [item.ticker, item]));
  const previousByTicker = new Map(previousSources.map((item) => [item.ticker, item]));
  const tickers = Array.from(new Set([...currentByTicker.keys(), ...previousByTicker.keys()]));
  const changes = tickers.map((ticker) => {
    const currentCad = currentByTicker.get(ticker)?.totalCad || 0;
    const previousCad = previousByTicker.get(ticker)?.totalCad || 0;
    return { ticker, currentCad, previousCad, changeCad: roundMoney(currentCad - previousCad) };
  });
  const frequencySignals = tickers
    .map((ticker) => ({ ticker, currentCount: currentByTicker.get(ticker)?.count || 0, previousCount: previousByTicker.get(ticker)?.count || 0 }))
    .filter((item) => item.currentCount !== item.previousCount)
    .sort((a, b) => Math.abs(b.currentCount - b.previousCount) - Math.abs(a.currentCount - a.previousCount))
    .slice(0, 5);
  const previousTotal = previous?.totalCad || 0;
  const changeCad = roundMoney(current.totalCad - previousTotal);
  const changePct = previousTotal > 0 ? Math.round((changeCad / previousTotal) * 1000) / 10 : null;
  const absPct = Math.abs(changePct || 0);
  return {
    latestMonth: current.month,
    previousMonth: previous?.month || null,
    latestTotalCad: current.totalCad,
    previousTotalCad: previousTotal,
    changeCad,
    changePct,
    status: !previous ? 'insufficient_history' : absPct <= 20 ? 'healthy' : absPct <= 40 ? 'watch' : 'large_move',
    topIncreases: changes.filter((item) => item.changeCad > 0).sort((a, b) => b.changeCad - a.changeCad).slice(0, 5),
    topDecreases: changes.filter((item) => item.changeCad < 0).sort((a, b) => a.changeCad - b.changeCad).slice(0, 5),
    frequencySignals,
    anomalies: [
      ...(quality?.ownerCoverageComplete === false ? [`Missing owner data: ${quality.missingOwners.join(', ')}`] : []),
      ...(quality?.unknownOwnerRows ? [`${quality.unknownOwnerRows} rows have unknown owner.`] : []),
      ...(quality?.unknownTickerRows ? [`${quality.unknownTickerRows} rows have unknown ticker.`] : []),
      ...(quality?.fxEstimatedRows ? [`${quality.fxEstimatedRows} USD rows use estimated FX.`] : []),
      ...frequencySignals.slice(0, 2).map((item) => `${item.ticker} payment count changed from ${item.previousCount} to ${item.currentCount}.`),
    ],
  };
}

export default function HomeDashboard({ exchangeRate }: { exchangeRate: number }) {
  const [summary, setSummary] = useState<PortfolioSummary | null>(null);
  const [layers, setLayers] = useState<PortfolioLayer[]>([]);
  const [payload, setPayload] = useState<DividendPayload | null>(null);
  const [scope, setScope] = useState<ScopeKey>('family');
  const [month, setMonth] = useState('latest');
  const [gemini, setGemini] = useState<GeminiInsight | null>(null);
  const [geminiError, setGeminiError] = useState('');
  const [isGeminiLoading, setIsGeminiLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const run = async () => {
      setLoading(true);
      setError('');
      try {
        const [summaryResponse, layersResponse, monthlyResponse] = await Promise.all([fetch('/api/portfolio/summary'), fetch('/api/portfolio/layers'), fetch('/api/dividend/monthly')]);
        const [summaryData, layersData, monthlyData] = await Promise.all([summaryResponse.json(), layersResponse.json(), monthlyResponse.json()]);
        if (!summaryResponse.ok) throw new Error(summaryData.error || 'Failed to fetch portfolio summary.');
        if (!layersResponse.ok) throw new Error(layersData.error || 'Failed to fetch portfolio layers.');
        if (!monthlyResponse.ok) throw new Error(monthlyData.error || 'Failed to fetch monthly dividends.');
        setSummary(summaryData);
        setLayers(Array.isArray(layersData.layers) ? layersData.layers : []);
        setPayload(monthlyData);
        setScope((monthlyData.defaultScope as ScopeKey) || 'family');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load home dashboard.');
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, []);

  const monthly = useMemo(() => payload?.monthlyByScope?.[scope] || payload?.monthly || [], [payload, scope]);
  const monthlyByTicker = useMemo(() => payload?.monthlyByTickerByScope?.[scope] || payload?.monthlyByTicker || [], [payload, scope]);
  const monthOptions = monthly.map((item) => item.month);
  const activeMonth = month === 'latest' ? monthOptions.at(-1) || '' : month;
  const selectedMonthly = monthly.find((item) => item.month === activeMonth) || monthly.at(-1) || null;
  const selectedQuality = payload?.dataQualityByMonth?.find((item) => item.month === activeMonth);
  const selectedSources = monthlyByTicker.find((item) => item.month === activeMonth)?.tickers || [];
  const insight = useMemo(() => activeMonth ? buildMonthInsight(activeMonth, monthly, monthlyByTicker, selectedQuality) : null, [activeMonth, monthly, monthlyByTicker, selectedQuality]);
  const latestMonthly = monthly.at(-1)?.totalCad || 0;
  const projectedMonthly = Number(summary?.monthlyDividendEstimate || 0);
  const projectionDetail = summary?.dividendProjection?.source === 'statement_recent_actual+yahoo_current_holdings'
    ? `${summary.dividendProjection.statementBacked || 0} statement-backed + ${summary.dividendProjection.yahooBacked || 0} Yahoo fallback`
    : 'Statements first, Yahoo fallback';
  const previousYearMonth = monthly.length > 12 ? monthly[monthly.length - 13]?.totalCad || 0 : 0;
  const yoyChange = latestMonthly - previousYearMonth;
  const targetProgress = Math.min(100, Math.max(0, (latestMonthly / MONTHLY_TARGET) * 100));
  const trendData = monthly.slice(-12).map((item) => ({ ...item, label: monthLabel(item.month, true) }));
  const layerChartData = useMemo(() => layers.map((layer) => ({ name: `L${layer.layer}`, label: layerName(layer), value: layer.total_value, pct: layer.pct_of_portfolio, count: layer.count })), [layers]);

  useEffect(() => {
    if (month !== 'latest' && monthOptions.length && !monthOptions.includes(month)) setMonth('latest');
  }, [month, monthOptions]);

  useEffect(() => {
    const run = async () => {
      if (!insight?.latestMonth || !insight.previousMonth) {
        setGemini(null);
        setGeminiError('');
        return;
      }
      setIsGeminiLoading(true);
      setGeminiError('');
      try {
        const response = await fetch('/api/insights', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            selectedMonth: insight.latestMonth,
            previousMonth: insight.previousMonth,
            currentSummary: { scope, totalCad: insight.latestTotalCad, monthly: selectedMonthly, ownerBreakdown: selectedQuality?.owners || {}, accountBreakdown: selectedQuality?.accounts || {}, dataQuality: selectedQuality || null },
            previousSummary: { totalCad: insight.previousTotalCad },
            topPositiveChanges: insight.topIncreases,
            topNegativeChanges: insight.topDecreases,
            frequencySignals: insight.frequencySignals || [],
            dataQuality: selectedQuality || null,
          }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to generate insights.');
        setGemini(data.insights || null);
      } catch (err) {
        setGemini(null);
        setGeminiError(err instanceof Error ? err.message : 'Failed to generate Gemini notes.');
      } finally {
        setIsGeminiLoading(false);
      }
    };
    void run();
  }, [scope, insight, selectedMonthly, selectedQuality]);

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} />;

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-3 rounded-lg border border-slate-700 bg-slate-800 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-300">Dividend scope</p>
          <h2 className="mt-1 text-xl font-bold text-slate-50">{SCOPES.find((item) => item.key === scope)?.label} analysis</h2>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex rounded-lg border border-slate-600 bg-slate-900 p-1">
            {SCOPES.map((option) => <button key={option.key} onClick={() => setScope(option.key)} className={`rounded-md px-3 py-2 text-sm font-semibold transition ${scope === option.key ? 'bg-sky-400 text-slate-950' : 'text-slate-300 hover:bg-slate-800'}`}>{option.label}</button>)}
          </div>
          <select value={month} onChange={(event) => setMonth(event.target.value)} className="rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-100 outline-none focus:border-sky-400">
            <option value="latest">Latest month</option>
            {monthOptions.slice().reverse().map((item) => <option key={item} value={item}>{monthLabel(item)}</option>)}
          </select>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={Wallet} label="Net Worth" value={money(summary?.totalMarketValue || 0)} detail={`${summary?.accounts?.length || 0} accounts / ${summary?.holdings?.length || 0} holdings`} />
        <MetricCard icon={DollarSign} label="Projected Monthly Dividend" value={money(projectedMonthly)} detail={projectionDetail} />
        <MetricCard icon={TrendingUp} label="YoY $ Change" value={`${yoyChange >= 0 ? '+' : ''}${money(yoyChange)}`} detail={previousYearMonth ? 'Compared with same month last year' : 'Needs 13 months of dividend history'} tone={yoyChange >= 0 ? 'positive' : 'negative'} />
        <MetricCard icon={BarChart3} label="Actual Dividend / Target" value={`${money(latestMonthly)} / ${money(MONTHLY_TARGET)}`} detail={`${Math.round(targetProgress)}% achieved from latest actual month ${monthly.at(-1)?.month || 'none'}`} />
      </section>

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(340px,0.8fr)]">
        <Panel title="Monthly Dividend Trend" subtitle={`Totals shown in CAD using USD/CAD ${exchangeRate.toFixed(4)}`}>
          <div className="h-80">{trendData.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={trendData} margin={{ top: 8, right: 20, left: 0, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8' }} /><YAxis axisLine={false} tickLine={false} tick={{ fill: '#94a3b8' }} /><Tooltip formatter={(value: number) => money(value)} cursor={{ fill: '#1e293b' }} contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, color: '#e2e8f0' }} /><Bar dataKey="totalCad" name="Actual received CAD" fill="#38bdf8" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer> : <EmptyState text="No actual received dividend history yet." />}</div>
        </Panel>
        <TopSources month={activeMonth} scope={scope} sources={selectedSources} />
      </section>

      <Insights month={activeMonth} monthly={selectedMonthly} quality={selectedQuality} insight={insight} gemini={gemini} geminiError={geminiError} isLoading={isGeminiLoading} />

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <DataSanity month={activeMonth} quality={selectedQuality} statementImport={payload?.statementImport} />
        <PortfolioLayers layers={layerChartData} />
      </section>

      {!monthly.length && payload?.needsSync && <div className="rounded-lg border border-amber-400/40 bg-amber-950/30 p-4 text-sm text-amber-100">No actual dividend history yet. Import investment statements or sync Wealthsimple.</div>}
    </div>
  );
}

function TopSources({ month, scope, sources }: { month: string; scope: ScopeKey; sources: TickerSource[] }) {
  return (
    <Panel title="Top Dividend Sources" subtitle={`${monthLabel(month)} / ${SCOPES.find((item) => item.key === scope)?.label}`}>
      {sources.length ? <div className="grid grid-cols-1 gap-4"><div className="h-56"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={sources.slice(0, 8)} dataKey="totalCad" nameKey="ticker" cx="50%" cy="50%" innerRadius={54} outerRadius={82} paddingAngle={3}>{sources.slice(0, 8).map((entry, index) => <Cell key={entry.ticker} fill={COLORS[index % COLORS.length]} />)}</Pie><Tooltip formatter={(value: number) => money(value, 'CAD', 2)} contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, color: '#e2e8f0' }} /></PieChart></ResponsiveContainer></div><div className="space-y-2">{sources.slice(0, 10).map((source, index) => <div key={source.ticker} className="flex items-center justify-between gap-3 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"><div className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: COLORS[index % COLORS.length] }} /><span className="truncate text-sm font-bold text-slate-100">{source.ticker}</span></div><span className="text-sm text-slate-300">{money(source.totalCad, 'CAD', 2)}</span></div>)}</div></div> : <EmptyState text="No dividend sources for this filter." />}
    </Panel>
  );
}

function Insights({ month, monthly, quality, insight, gemini, geminiError, isLoading }: { month: string; monthly: MonthlyDividend | null; quality?: DataQualityMonth; insight: DividendInsight | null; gemini: GeminiInsight | null; geminiError: string; isLoading: boolean }) {
  const hasWarning = quality?.ownerCoverageComplete === false || Boolean(quality?.unknownOwnerRows) || Boolean(quality?.unknownTickerRows) || Boolean(quality?.fxEstimatedRows);
  return (
    <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
      <div className="mb-4 flex items-center gap-3"><div className="rounded-lg bg-sky-400/10 p-2 text-sky-300"><Sparkles className="h-5 w-5" /></div><div><h2 className="text-lg font-bold text-slate-50">Investment Notes</h2><p className="text-sm text-slate-400">{month ? `${monthLabel(month)} compared with previous month` : 'Import statements to generate notes'}</p></div></div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4"><Insight title="This month" body={monthly ? `${money(monthly.totalCad, 'CAD', 2)} across ${monthly.count} dividend rows` : 'No selected month'} /><Insight title="Biggest increase" body={changeLabel(insight?.topIncreases[0])} tone="positive" /><Insight title="Biggest decrease" body={changeLabel(insight?.topDecreases[0])} tone="negative" /><Insight title="Payout frequency" body={frequencyLabel(insight?.frequencySignals?.[0])} /></div>
      {hasWarning && <div className="mt-4 rounded-lg border border-amber-400/40 bg-amber-950/30 p-4 text-sm leading-6 text-amber-100">This month may be distorted by incomplete owner/account/ticker/FX data. Check Data Sanity before trusting the narrative.</div>}
      <div className="mt-4 rounded-lg border border-slate-700 bg-slate-900 p-4">{isLoading ? <div className="flex items-center gap-2 text-sm text-slate-300"><RefreshCw className="h-4 w-4 animate-spin" />Generating Gemini notes...</div> : geminiError ? <div className="flex items-center gap-2 text-sm text-rose-300"><AlertCircle className="h-4 w-4" />{geminiError}</div> : gemini ? <div className="space-y-3"><p className="text-sm font-bold text-slate-100">{gemini.headline || 'Gemini notes'}</p><p className="text-sm leading-6 text-slate-400">{gemini.summary}</p><div className="grid grid-cols-1 gap-3 md:grid-cols-3"><GeminiList title="Why it increased" items={gemini.increaseDrivers || []} /><GeminiList title="Why it decreased" items={gemini.decreaseDrivers || []} /><GeminiList title="Needs review" items={gemini.watchlist || []} /></div></div> : <p className="text-sm text-slate-400">Need at least two months of dividend history for Gemini notes.</p>}</div>
    </section>
  );
}

function DataSanity({ month, quality, statementImport }: { month: string; quality?: DataQualityMonth; statementImport?: DividendPayload['statementImport'] }) {
  return (
    <Panel title="Data Sanity" subtitle={`${monthLabel(month)} statement coverage`}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3"><SanityStat label="Scanned files" value={statementImport?.scannedFiles || 0} /><SanityStat label="Dividend rows" value={quality?.dividendRows || 0} /><SanityStat label="Duplicate rows" value={statementImport?.duplicateRows || 0} /><SanityStat label="Unknown owner" value={quality?.unknownOwnerRows || 0} tone={(quality?.unknownOwnerRows || 0) > 0 ? 'bad' : 'good'} /><SanityStat label="Unknown ticker" value={quality?.unknownTickerRows || 0} tone={(quality?.unknownTickerRows || 0) > 0 ? 'bad' : 'good'} /><SanityStat label="FX estimated" value={quality?.fxEstimatedRows || 0} tone={(quality?.fxEstimatedRows || 0) > 0 ? 'warn' : 'good'} /></div>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">{(['me', 'spouse'] as const).map((owner) => <div key={owner} className="rounded-lg border border-slate-700 bg-slate-900 p-3"><div className="flex items-center justify-between gap-3"><span className="text-sm font-bold text-slate-100">{owner === 'me' ? 'Shino' : 'Ada'}</span>{quality?.owners?.[owner]?.rows ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <AlertCircle className="h-4 w-4 text-amber-300" />}</div><p className="mt-2 text-sm text-slate-400">{quality?.owners?.[owner]?.rows || 0} rows / {money(quality?.owners?.[owner]?.totalCad || 0, 'CAD', 2)}</p></div>)}</div>
    </Panel>
  );
}

function PortfolioLayers({ layers }: { layers: Array<{ name: string; label: string; value: number; pct: number; count: number }> }) {
  return <Panel title="Portfolio Layers" subtitle="L1 ETF / L2 Direct Indexing / L3 Managed / L4 Crypto breakdown"><div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_220px]"><div className="h-72"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={layers} dataKey="value" nameKey="label" cx="50%" cy="50%" innerRadius={64} outerRadius={104} paddingAngle={3}>{layers.map((entry, index) => <Cell key={entry.name} fill={COLORS[index % COLORS.length]} />)}</Pie><Tooltip formatter={(value: number) => money(value)} contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, color: '#e2e8f0' }} /></PieChart></ResponsiveContainer></div><div className="space-y-2">{layers.map((layer, index) => <div key={layer.name} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"><div className="flex items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: COLORS[index % COLORS.length] }} /><span className="truncate text-sm font-semibold text-slate-100">{layer.name}</span></div><span className="text-sm text-slate-300">{layer.pct}%</span></div><p className="mt-1 truncate text-xs text-slate-500">{layer.label}</p></div>)}</div></div></Panel>;
}

function Panel({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return <div className="rounded-lg border border-slate-700 bg-slate-800 p-5"><div className="mb-4"><h2 className="text-lg font-bold text-slate-50">{title}</h2><p className="text-sm text-slate-400">{subtitle}</p></div>{children}</div>;
}

function MetricCard({ icon: Icon, label, value, detail, tone = 'neutral' }: { icon: LucideIcon; label: string; value: string; detail: string; tone?: 'neutral' | 'positive' | 'negative' }) {
  const toneClass = tone === 'positive' ? 'text-emerald-300' : tone === 'negative' ? 'text-rose-300' : 'text-slate-50';
  return <div className="rounded-lg border border-slate-700 bg-slate-800 p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-sm text-slate-400">{label}</p><p className={`mt-2 text-2xl font-bold ${toneClass}`}>{value}</p></div><div className="rounded-lg bg-sky-400/10 p-2 text-sky-300"><Icon className="h-5 w-5" /></div></div><p className="mt-3 text-sm text-slate-400">{detail}</p></div>;
}

function Insight({ title, body, tone = 'neutral' }: { title: string; body: string; tone?: 'neutral' | 'positive' | 'negative' }) {
  const color = tone === 'positive' ? 'text-emerald-300' : tone === 'negative' ? 'text-rose-300' : 'text-slate-100';
  return <div className="rounded-lg border border-slate-700 bg-slate-900 p-4"><p className="text-sm font-bold text-slate-400">{title}</p><p className={`mt-2 text-sm font-semibold leading-6 ${color}`}>{body}</p></div>;
}

function GeminiList({ title, items }: { title: string; items: string[] }) {
  return <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">{title}</p><ul className="mt-2 space-y-1 text-sm leading-6 text-slate-400">{items.length ? items.slice(0, 4).map((item, index) => <li key={`${title}-${index}`}>{item}</li>) : <li>No note.</li>}</ul></div>;
}

function SanityStat({ label, value, tone = 'neutral' }: { label: string; value: number; tone?: 'neutral' | 'good' | 'warn' | 'bad' }) {
  const color = tone === 'good' ? 'text-emerald-300' : tone === 'warn' ? 'text-amber-300' : tone === 'bad' ? 'text-rose-300' : 'text-slate-50';
  return <div className="rounded-lg border border-slate-700 bg-slate-900 p-3"><p className="text-xs text-slate-500">{label}</p><p className={`mt-1 text-xl font-bold ${color}`}>{value.toLocaleString()}</p></div>;
}

function EmptyState({ text }: { text: string }) {
  return <div className="flex h-full min-h-48 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 p-6 text-center text-sm leading-6 text-slate-400"><div><SearchCheck className="mx-auto mb-2 h-5 w-5 text-slate-500" />{text}</div></div>;
}

function Loading() {
  return <div className="flex min-h-[420px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800"><div className="flex items-center gap-3 text-slate-300"><RefreshCw className="h-5 w-5 animate-spin" />Loading portfolio overview...</div></div>;
}

function ErrorBox({ message }: { message: string }) {
  return <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-4 text-rose-100"><div className="flex items-center gap-2 font-semibold"><AlertCircle className="h-5 w-5" />{message}</div></div>;
}
