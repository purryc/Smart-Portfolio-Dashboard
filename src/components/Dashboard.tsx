import React, { useEffect, useMemo, useState } from 'react';
import { CalendarRange, CheckCircle2, CreditCard, DollarSign, FileText, FolderOpen, HardDrive, RefreshCw, Sparkles, TrendingDown, TrendingUp, Calendar, Clock, Settings, Wallet, Signal, Target } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { parseCsvContents, Transaction } from '../utils/parseCsv';
import DividendCalendar from './DividendCalendar';
import TradeScheduleManager from './TradeScheduleManager';
import FileWatcherConfig from './FileWatcherConfig';
import SpendingDashboard from './SpendingDashboard';
import WealthsimplePanel from './WealthsimplePanel';
import ButterflyAnalysisPanel from './ButterflyAnalysisPanel';
import BfiPanel from './BfiPanel';
import MacroPanel from './MacroPanel';
import DividendWindowPanel from './DividendWindowPanel';
import AllocationPanel from './AllocationPanel';
import CoveredCallNavPanel from './CoveredCallNavPanel';

type ImportedFile = { id: string; name: string; size?: string; fullPath?: string };
type ChartMode = 'cad' | 'usd' | 'totalCad';
type ViewMode = 'dashboard' | 'dividends' | 'schedules' | 'watcher' | 'spending' | 'wealthsimple' | 'analysis' | 'bfi' | 'macro' | 'windows' | 'allocation' | 'cc-nav';
type InsightBlock = { headline?: string; summary?: string; increaseDrivers?: string[]; decreaseDrivers?: string[]; watchlist?: string[] };
type MonthSummary = { count: number; cadTotal: number; usdTotal: number; totalInCad: number; topTickers: Array<{ ticker: string; amountInCad: number }> };
type TickerDelta = { ticker: string; deltaInCad: number };
type FrequencySignal = { ticker: string; currentCount: number; previousCount: number };

const DEFAULT_LOCAL_FOLDER_PATH = 'F:\\MyFinanceTool\\FinanceData';
const COLORS = ['#0f766e', '#2563eb', '#ea580c', '#9333ea', '#ca8a04', '#dc2626', '#0891b2', '#7c3aed', '#059669', '#475569'];
const CHART_TABS: Array<{ key: ChartMode; label: string; description: string }> = [
  { key: 'cad', label: 'CAD Only', description: 'Monthly dividends received directly in CAD' },
  { key: 'usd', label: 'USD Only', description: 'Monthly dividends received directly in USD' },
  { key: 'totalCad', label: 'Total in CAD', description: 'Monthly total after converting USD to CAD' },
];

const money = (v: number, c: 'CAD' | 'USD') => new Intl.NumberFormat(c === 'CAD' ? 'en-CA' : 'en-US', { style: 'currency', currency: c, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
const monthLabel = (k: string) => { const [y, m] = k.split('-').map(Number); return y && m ? new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: 'long' }).format(new Date(y, m - 1, 1)) : k; };
const prevMonth = (k: string) => { const [y, m] = k.split('-').map(Number); if (!y || !m) return ''; const d = new Date(y, m - 1, 1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const txKey = (t: Transaction) => [t.date, t.transaction, t.description, t.amount.toFixed(4), t.balance.toFixed(4), t.currency, t.ticker || ''].join('|');
const dedupe = (items: Transaction[]) => { const seen = new Set<string>(); return items.filter((t) => { const k = txKey(t); if (seen.has(k)) return false; seen.add(k); return true; }); };
const cadValue = (t: Transaction, rate: number) => t.currency === 'USD' ? t.amount * rate : t.amount;
const summarizeMonth = (items: Transaction[], rate: number): MonthSummary => { let cadTotal = 0, usdTotal = 0; const byTicker: Record<string, number> = {}; for (const t of items) { if (t.currency === 'CAD') cadTotal += t.amount; if (t.currency === 'USD') usdTotal += t.amount; const ticker = t.ticker || 'Unknown'; byTicker[ticker] = (byTicker[ticker] || 0) + cadValue(t, rate); } return { count: items.length, cadTotal, usdTotal, totalInCad: cadTotal + usdTotal * rate, topTickers: Object.entries(byTicker).map(([ticker, amountInCad]) => ({ ticker, amountInCad: Number(amountInCad.toFixed(2)) })).sort((a, b) => b.amountInCad - a.amountInCad).slice(0, 5) }; };
const tickerChanges = (currItems: Transaction[], prevItems: Transaction[], rate: number) => { const curr: Record<string, number> = {}, prev: Record<string, number> = {}, tickers = new Set<string>(); for (const t of currItems) { const k = t.ticker || 'Unknown'; curr[k] = (curr[k] || 0) + cadValue(t, rate); tickers.add(k); } for (const t of prevItems) { const k = t.ticker || 'Unknown'; prev[k] = (prev[k] || 0) + cadValue(t, rate); tickers.add(k); } const changes = Array.from(tickers).map((ticker) => ({ ticker, deltaInCad: Number(((curr[ticker] || 0) - (prev[ticker] || 0)).toFixed(2)) })); return { positive: changes.filter((x) => x.deltaInCad > 0).sort((a, b) => b.deltaInCad - a.deltaInCad).slice(0, 5), negative: changes.filter((x) => x.deltaInCad < 0).sort((a, b) => a.deltaInCad - b.deltaInCad).slice(0, 5) }; };
const frequencySignals = (currItems: Transaction[], prevItems: Transaction[]) => { const curr: Record<string, number> = {}, prev: Record<string, number> = {}, tickers = new Set<string>(); for (const t of currItems) { const k = t.ticker || 'Unknown'; curr[k] = (curr[k] || 0) + 1; tickers.add(k); } for (const t of prevItems) { const k = t.ticker || 'Unknown'; prev[k] = (prev[k] || 0) + 1; tickers.add(k); } return Array.from(tickers).map((ticker) => ({ ticker, currentCount: curr[ticker] || 0, previousCount: prev[ticker] || 0 })).filter((x) => x.currentCount !== x.previousCount).sort((a, b) => Math.abs(b.currentCount - b.previousCount) - Math.abs(a.currentCount - a.previousCount)).slice(0, 5); };
const deltaLabel = (d?: TickerDelta) => !d ? 'No major change' : `${d.ticker} ${d.deltaInCad >= 0 ? '+' : ''}${money(d.deltaInCad, 'CAD')}`;
const freqLabel = (s: FrequencySignal | undefined, current: string, previous: string) => !s ? 'No obvious payout frequency shift' : s.currentCount > s.previousCount ? `${s.ticker} posted ${s.currentCount} dividend entries in ${current}, up from ${s.previousCount} in ${previous}` : `${s.ticker} posted ${s.currentCount} dividend entries in ${current}, down from ${s.previousCount} in ${previous}`;

export default function Dashboard() {
  const [localFolderPath, setLocalFolderPath] = useState(DEFAULT_LOCAL_FOLDER_PATH);
  const [localFolderFiles, setLocalFolderFiles] = useState<ImportedFile[]>([]);
  const [localFolderTransactions, setLocalFolderTransactions] = useState<Transaction[]>([]);
  const [isFetchingLocalFolder, setIsFetchingLocalFolder] = useState(false);
  const [localFolderError, setLocalFolderError] = useState('');
  const [exchangeRate, setExchangeRate] = useState(1.35);
  const [isFetchingRate, setIsFetchingRate] = useState(false);
  const [chartMode, setChartMode] = useState<ChartMode>('totalCad');
  const [selectedMonthFilter, setSelectedMonthFilter] = useState('all');
  const [insights, setInsights] = useState<InsightBlock | null>(null);
  const [isFetchingInsights, setIsFetchingInsights] = useState(false);
  const [insightsError, setInsightsError] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('dashboard');
  const [isCalendarAuthed, setIsCalendarAuthed] = useState(false);
  const [v2Preview, setV2Preview] = useState(false);

  useEffect(() => {
    const fetchRate = async () => {
      setIsFetchingRate(true);
      try {
        const response = await fetch('https://open.er-api.com/v6/latest/USD');
        const data = await response.json();
        if (data?.rates?.CAD) setExchangeRate(Number(data.rates.CAD));
      } catch (error) {
        console.error('Failed to fetch exchange rate:', error);
      } finally {
        setIsFetchingRate(false);
      }
    };
    void fetchRate();
  }, []);

  // 检查日历认证状态
  useEffect(() => {
    const checkAuthStatus = async () => {
      try {
        const response = await fetch('/api/auth/status');
        const data = await response.json();
        setIsCalendarAuthed(data.isAuthenticated && data.isConfigured);
      } catch (error) {
        console.error('Failed to check auth status:', error);
        setIsCalendarAuthed(false);
      }
    };
    void checkAuthStatus();
  }, []);

  const importLocalFolder = async () => {
    setIsFetchingLocalFolder(true);
    setLocalFolderError('');
    try {
      const response = await fetch('/api/local-folder/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folderPath: localFolderPath.trim() }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to import the local folder.');
      const files = (data.files || []) as ImportedFile[];
      setLocalFolderFiles(files);
      if (!files.length) { setLocalFolderTransactions([]); setLocalFolderError('No CSV files were found in that local folder.'); return; }
      setLocalFolderTransactions(dedupe(parseCsvContents((data.contents || []) as string[])));
    } catch (error) {
      console.error('Local folder import error:', error);
      setLocalFolderFiles([]); setLocalFolderTransactions([]); setLocalFolderError(error instanceof Error ? error.message : 'Failed to import the local folder.');
    } finally {
      setIsFetchingLocalFolder(false);
    }
  };

  const dividends = useMemo(() => localFolderTransactions.filter((t) => t.transaction.toUpperCase().startsWith('DIV')), [localFolderTransactions]);
  const availableMonths = useMemo(() => Array.from(new Set<string>(dividends.map((t) => t.date.slice(0, 7)))).filter(Boolean).sort((a, b) => b.localeCompare(a)), [dividends]);
  useEffect(() => { if (!availableMonths.length) { if (selectedMonthFilter !== 'all') setSelectedMonthFilter('all'); return; } if (selectedMonthFilter !== 'all' && !availableMonths.includes(selectedMonthFilter)) setSelectedMonthFilter(availableMonths[0]); }, [availableMonths, selectedMonthFilter]);
  const filteredDividends = useMemo(() => selectedMonthFilter === 'all' ? dividends : dividends.filter((t) => t.date.startsWith(selectedMonthFilter)), [dividends, selectedMonthFilter]);
  const stats = useMemo(() => { let cadTotal = 0, usdTotal = 0; for (const t of dividends) { if (t.currency === 'CAD') cadTotal += t.amount; if (t.currency === 'USD') usdTotal += t.amount; } return { dividendCount: dividends.length, cadTotal, usdTotal, totalInCad: cadTotal + usdTotal * exchangeRate }; }, [dividends, exchangeRate]);
  const monthlyChartData = useMemo(() => { const byMonth: Record<string, { month: string; cad: number; usd: number; totalCad: number }> = {}; for (const t of dividends) { const month = t.date.slice(0, 7); if (!byMonth[month]) byMonth[month] = { month, cad: 0, usd: 0, totalCad: 0 }; if (t.currency === 'CAD') { byMonth[month].cad += t.amount; byMonth[month].totalCad += t.amount; } if (t.currency === 'USD') { byMonth[month].usd += t.amount; byMonth[month].totalCad += t.amount * exchangeRate; } } return Object.values(byMonth).sort((a, b) => a.month.localeCompare(b.month)); }, [dividends, exchangeRate]);
  const filteredSources = useMemo(() => { const byTicker: Record<string, { ticker: string; amount: number }> = {}; for (const t of filteredDividends) { const ticker = t.ticker || 'Unknown'; if (!byTicker[ticker]) byTicker[ticker] = { ticker, amount: 0 }; byTicker[ticker].amount += cadValue(t, exchangeRate); } return Object.values(byTicker).map((item) => ({ ...item, amount: Number(item.amount.toFixed(2)) })).sort((a, b) => b.amount - a.amount).slice(0, 10); }, [filteredDividends, exchangeRate]);
  const chartConfig = chartMode === 'cad' ? { dataKey: 'cad', name: 'CAD Dividends', color: '#2563eb', formatter: (v: number) => money(v, 'CAD') } : chartMode === 'usd' ? { dataKey: 'usd', name: 'USD Dividends', color: '#7c3aed', formatter: (v: number) => money(v, 'USD') } : { dataKey: 'totalCad', name: 'Total in CAD', color: '#0f766e', formatter: (v: number) => money(v, 'CAD') };
  const analysisMonth = selectedMonthFilter === 'all' ? (availableMonths[0] || '') : selectedMonthFilter;
  const previousAnalysisMonth = analysisMonth ? prevMonth(analysisMonth) : '';
  const currentMonthTransactions = useMemo(() => analysisMonth ? dividends.filter((t) => t.date.startsWith(analysisMonth)) : [], [analysisMonth, dividends]);
  const previousMonthTransactions = useMemo(() => previousAnalysisMonth ? dividends.filter((t) => t.date.startsWith(previousAnalysisMonth)) : [], [dividends, previousAnalysisMonth]);
  const currentMonthSummary = useMemo(() => summarizeMonth(currentMonthTransactions, exchangeRate), [currentMonthTransactions, exchangeRate]);
  const previousMonthSummary = useMemo(() => summarizeMonth(previousMonthTransactions, exchangeRate), [previousMonthTransactions, exchangeRate]);
  const changes = useMemo(() => tickerChanges(currentMonthTransactions, previousMonthTransactions, exchangeRate), [currentMonthTransactions, previousMonthTransactions, exchangeRate]);
  const payoutSignals = useMemo(() => frequencySignals(currentMonthTransactions, previousMonthTransactions), [currentMonthTransactions, previousMonthTransactions]);
  const analysisMonthLabel = analysisMonth ? monthLabel(analysisMonth) : '';
  const previousAnalysisMonthLabel = previousAnalysisMonth ? monthLabel(previousAnalysisMonth) : '';

  useEffect(() => {
    const run = async () => {
      if (!analysisMonth) { setInsights(null); setInsightsError(''); return; }
      if (!previousMonthTransactions.length) { setInsights({ headline: `No previous month to compare for ${analysisMonthLabel}`, summary: 'Import at least one earlier month if you want month-over-month dividend insights.', increaseDrivers: [], decreaseDrivers: [], watchlist: [] }); setInsightsError(''); return; }
      setIsFetchingInsights(true); setInsightsError('');
      try {
        const response = await fetch('/api/insights', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ selectedMonth: analysisMonth, previousMonth: previousAnalysisMonth, currentSummary: currentMonthSummary, previousSummary: previousMonthSummary, topPositiveChanges: changes.positive, topNegativeChanges: changes.negative, frequencySignals: payoutSignals }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to generate insights.');
        setInsights((data.insights || null) as InsightBlock | null);
      } catch (error) {
        console.error('Insights fetch error:', error);
        setInsights(null);
        setInsightsError(error instanceof Error ? error.message : 'Failed to generate insights.');
      } finally {
        setIsFetchingInsights(false);
      }
    };
    void run();
  }, [analysisMonth, previousAnalysisMonth, analysisMonthLabel, currentMonthSummary, previousMonthSummary, previousMonthTransactions.length, changes, payoutSignals]);

  const hasData = dividends.length > 0;
  const filterLabel = selectedMonthFilter === 'all' ? 'All months' : monthLabel(selectedMonthFilter);
  const insightsPanel = hasData ? (
    <>
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3"><div className="rounded-2xl bg-amber-100 p-3 text-amber-700"><Sparkles className="h-5 w-5" /></div><div><h3 className="text-lg font-semibold text-slate-900">Insights</h3><p className="text-sm text-slate-500">{analysisMonth ? `${analysisMonthLabel} vs ${previousAnalysisMonthLabel || 'previous month'}` : 'Import data to generate insights'}</p></div></div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4"><div className="flex items-center gap-2 text-sm font-semibold text-emerald-900"><TrendingUp className="h-4 w-4" />Biggest Increase</div><p className="mt-3 text-sm leading-6 text-emerald-900">{deltaLabel(changes.positive[0])}</p></div>
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-4"><div className="flex items-center gap-2 text-sm font-semibold text-rose-900"><TrendingDown className="h-4 w-4" />Biggest Decrease</div><p className="mt-3 text-sm leading-6 text-rose-900">{deltaLabel(changes.negative[0])}</p></div>
          <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-4"><div className="flex items-center gap-2 text-sm font-semibold text-sky-900"><CalendarRange className="h-4 w-4" />Payout Frequency</div><p className="mt-3 text-sm leading-6 text-sky-900">{freqLabel(payoutSignals[0], analysisMonthLabel, previousAnalysisMonthLabel)}</p></div>
        </div>
        <div className="mt-5">{isFetchingInsights ? <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-600"><RefreshCw className="h-4 w-4 animate-spin" />Generating Gemini notes for the selected month...</div> : insightsError ? <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-4 text-sm text-rose-800">{insightsError}</div> : insights ? <div className="space-y-4"><div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4"><p className="text-sm font-semibold text-slate-900">{insights.headline || 'Dividend month-over-month notes'}</p><p className="mt-2 text-sm leading-6 text-slate-600">{insights.summary || 'No summary returned.'}</p></div><div className="grid grid-cols-1 gap-4 md:grid-cols-3"><div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4"><p className="text-sm font-semibold text-emerald-900">Why It Increased</p><ul className="mt-3 space-y-2 text-sm text-emerald-900">{(insights.increaseDrivers || []).length ? insights.increaseDrivers?.map((item, index) => <li key={`increase-${index}`}>{item}</li>) : <li>No positive drivers highlighted.</li>}</ul></div><div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4"><p className="text-sm font-semibold text-amber-900">Why It Decreased</p><ul className="mt-3 space-y-2 text-sm text-amber-900">{(insights.decreaseDrivers || []).length ? insights.decreaseDrivers?.map((item, index) => <li key={`decrease-${index}`}>{item}</li>) : <li>No negative drivers highlighted.</li>}</ul></div><div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-4"><p className="text-sm font-semibold text-sky-900">Investment Notes</p><ul className="mt-3 space-y-2 text-sm text-sky-900">{(insights.watchlist || []).length ? insights.watchlist?.map((item, index) => <li key={`note-${index}`}>{item}</li>) : <li>No follow-up notes returned.</li>}</ul></div></div></div> : <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600">Import dividend data to generate month-over-month insights.</div>}</div>
      </div>
      <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-5 md:flex-row md:items-center md:justify-between"><div><h3 className="text-lg font-semibold text-slate-900">Dividend Transactions</h3><p className="mt-1 text-sm text-slate-500">Parsed dividend activity only. Current filter: {filterLabel}</p></div><div className="min-w-[220px]"><label className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700"><CalendarRange className="h-4 w-4" />Month filter</label><select value={selectedMonthFilter} onChange={(e) => setSelectedMonthFilter(e.target.value)} className="w-full rounded-2xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200"><option value="all">All months</option>{availableMonths.map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}</select></div></div>
        <div className="overflow-x-auto"><table className="min-w-full text-left text-sm text-slate-600"><thead className="bg-slate-50 text-slate-500"><tr><th className="px-6 py-4 font-medium">Date</th><th className="px-6 py-4 font-medium">Ticker</th><th className="px-6 py-4 font-medium">Description</th><th className="px-6 py-4 text-right font-medium">Amount</th><th className="px-6 py-4 font-medium">Currency</th></tr></thead><tbody className="divide-y divide-slate-100">{filteredDividends.slice().reverse().map((t, index) => <tr key={`${txKey(t)}-${index}`} className="hover:bg-slate-50"><td className="whitespace-nowrap px-6 py-4">{t.date}</td><td className="px-6 py-4 font-medium text-slate-900">{t.ticker || '-'}</td><td className="max-w-xs truncate px-6 py-4" title={t.description}>{t.description || '-'}</td><td className="px-6 py-4 text-right font-medium text-slate-900">{t.currency === 'USD' ? money(t.amount, 'USD') : money(t.amount, 'CAD')}</td><td className="px-6 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${t.currency === 'USD' ? 'bg-indigo-100 text-indigo-700' : 'bg-blue-100 text-blue-700'}`}>{t.currency}</span></td></tr>)}</tbody></table></div>
      </div>
    </>
  ) : null;
  const rightPanel = (
    <aside className="space-y-6">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3"><div className="rounded-2xl bg-slate-100 p-3 text-slate-700"><HardDrive className="h-5 w-5" /></div><div><h3 className="text-lg font-semibold text-slate-900">Local CSV Import</h3><p className="text-sm text-slate-500">Load all CSV statements from a local folder</p></div></div>
        <div className="mt-5"><label className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700"><FolderOpen className="h-4 w-4" />Local folder path</label><textarea value={localFolderPath} onChange={(e) => setLocalFolderPath(e.target.value)} rows={3} className="w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-200" placeholder="Paste a local Windows folder path" /><button onClick={importLocalFolder} disabled={isFetchingLocalFolder} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-400">{isFetchingLocalFolder ? <><RefreshCw className="h-4 w-4 animate-spin" />Loading folder...</> : <><FolderOpen className="h-4 w-4" />Load Local Folder</>}</button><p className="mt-2 text-xs text-slate-500">The app will scan this folder and all subfolders for CSV statements.</p></div>
        {localFolderError && <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{localFolderError}</div>}
        {localFolderFiles.length > 0 && <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4"><p className="text-sm font-semibold text-slate-900">Folder loaded</p><p className="mt-2 text-sm text-slate-600">{localFolderFiles.length} CSV file(s) imported from the selected folder.</p></div>}
      </div>
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div><h3 className="text-lg font-semibold text-slate-900">Top Dividend Sources</h3><p className="mt-1 text-sm text-slate-500">Shown in CAD after FX conversion. Current filter: {filterLabel}</p></div>
        {filteredSources.length > 0 ? <div className="mt-5 space-y-5"><div className="h-72"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={filteredSources} dataKey="amount" nameKey="ticker" cx="50%" cy="50%" innerRadius={62} outerRadius={90} paddingAngle={4}>{filteredSources.map((entry, index) => <Cell key={`${entry.ticker}-${index}`} fill={COLORS[index % COLORS.length]} />)}</Pie><Tooltip formatter={(value: number) => money(value, 'CAD')} contentStyle={{ borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 10px 30px rgba(15, 23, 42, 0.08)' }} /></PieChart></ResponsiveContainer></div><div className="space-y-2">{filteredSources.map((source, index) => <div key={source.ticker} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3"><div className="flex min-w-0 items-center gap-3"><span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: COLORS[index % COLORS.length] }} /><span className="truncate text-sm font-semibold text-slate-900">{source.ticker}</span></div><span className="text-sm text-slate-600">{money(source.amount, 'CAD')}</span></div>)}</div></div> : <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600">Load a folder to see the top dividend sources for the selected month filter.</div>}
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_#eff6ff_0%,_#f8fafc_42%,_#f1f5f9_100%)] p-6 text-slate-900">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <header className="flex flex-col gap-4 rounded-[28px] border border-slate-200/80 bg-white/90 p-6 shadow-sm backdrop-blur md:flex-row md:items-center md:justify-between">
          <div><p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-700">Investment Income</p><h1 className="mt-2 text-3xl font-bold text-slate-950">Dividend Dashboard</h1><p className="mt-2 text-sm text-slate-600">Point the app at your local finance folder to analyze dividend income across all CSV statements.</p></div>
          <div className="flex flex-col gap-3 md:items-end">
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3"><div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">USD to CAD</p><div className="mt-1 flex items-center gap-2"><input type="number" step="0.0001" min="0" value={exchangeRate} onChange={(e) => setExchangeRate(Number(e.target.value) || 0)} className="w-28 border-none bg-transparent text-lg font-semibold text-slate-900 outline-none" /><span className="text-xs text-slate-500">Live rate</span></div></div>{isFetchingRate ? <RefreshCw className="h-4 w-4 animate-spin text-slate-400" /> : <div className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"><CheckCircle2 className="h-4 w-4" /></div>}</div>
            <button onClick={() => setV2Preview((value) => !value)} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${v2Preview ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
              <Signal className="h-4 w-4" />
              Preview Engine V2: {v2Preview ? 'On' : 'Off'}
            </button>
          </div>
        </header>

        {/* Tab Navigation */}
        <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
          <button
            onClick={() => setViewMode('dashboard')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'dashboard'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <FileText className="h-4 w-4" />
            Dashboard
          </button>
          <button
            onClick={() => setViewMode('dividends')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'dividends'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Calendar className="h-4 w-4" />
            Strategy
          </button>
          <button
            onClick={() => setViewMode('schedules')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'schedules'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Clock className="h-4 w-4" />
            Trade Plans
          </button>
          <button
            onClick={() => setViewMode('watcher')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'watcher'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Settings className="h-4 w-4" />
            Auto Import
          </button>
          <button
            onClick={() => setViewMode('spending')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'spending'
                ? 'bg-rose-700 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <CreditCard className="h-4 w-4" />
            Spending
          </button>
          <button
            onClick={() => setViewMode('wealthsimple')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'wealthsimple'
                ? 'bg-emerald-700 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Wallet className="h-4 w-4" />
            Portfolio
          </button>
          <button
            onClick={() => setViewMode('analysis')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'analysis'
                ? 'bg-indigo-700 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Signal className="h-4 w-4" />
            Butterfly
          </button>
          <button
            onClick={() => setViewMode('bfi')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'bfi'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Signal className="h-4 w-4" />
            BFI Scores
          </button>
          <button
            onClick={() => setViewMode('macro')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'macro'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <TrendingUp className="h-4 w-4" />
            Macro
          </button>
          <button
            onClick={() => setViewMode('windows')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'windows'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Calendar className="h-4 w-4" />
            Windows
          </button>
          <button
            onClick={() => setViewMode('allocation')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'allocation'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Target className="h-4 w-4" />
            Allocation
          </button>
          <button
            onClick={() => setViewMode('cc-nav')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              viewMode === 'cc-nav'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <TrendingDown className="h-4 w-4" />
            CC NAV
          </button>
        </div>
        
        {viewMode === 'dashboard' && (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"><div className="mb-4 flex items-center gap-3"><div className="rounded-2xl bg-slate-900 p-3 text-white"><FileText className="h-5 w-5" /></div><div><p className="text-sm font-medium text-slate-500">Dividend Transactions</p><h3 className="text-lg font-semibold text-slate-800">Total Count</h3></div></div><p className="text-4xl font-bold text-slate-950">{stats.dividendCount}</p><p className="mt-2 text-sm text-slate-500">Loaded from your local CSV folder</p></div>
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"><div className="mb-4 flex items-center gap-3"><div className="rounded-2xl bg-emerald-100 p-3 text-emerald-700"><DollarSign className="h-5 w-5" /></div><div><p className="text-sm font-medium text-slate-500">Total Dividends</p><h3 className="text-lg font-semibold text-slate-800">Converted to CAD</h3></div></div><p className="text-3xl font-bold text-slate-950">{money(stats.totalInCad, 'CAD')}</p><p className="mt-2 text-sm text-slate-500">Calculated using the current USD/CAD rate</p></div>
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"><div className="mb-4 flex items-center gap-3"><div className="rounded-2xl bg-blue-100 p-3 text-blue-700"><DollarSign className="h-5 w-5" /></div><div><p className="text-sm font-medium text-slate-500">CAD Dividends</p><h3 className="text-lg font-semibold text-slate-800">Native CAD Total</h3></div></div><p className="text-3xl font-bold text-slate-950">{money(stats.cadTotal, 'CAD')}</p><p className="mt-2 text-sm text-slate-500">Cash dividends received directly in CAD</p></div>
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"><div className="mb-4 flex items-center gap-3"><div className="rounded-2xl bg-indigo-100 p-3 text-indigo-700"><DollarSign className="h-5 w-5" /></div><div><p className="text-sm font-medium text-slate-500">USD Dividends</p><h3 className="text-lg font-semibold text-slate-800">Native USD Total</h3></div></div><p className="text-3xl font-bold text-slate-950">{money(stats.usdTotal, 'USD')}</p><p className="mt-2 text-sm text-slate-500">Still shown separately before FX conversion</p></div>
        </section>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.9fr)_minmax(360px,1fr)]">
          {viewMode === 'dashboard' && (
            <div className="space-y-6">
              {hasData ? <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"><div className="mb-6 flex flex-col gap-4"><div><h3 className="text-lg font-semibold text-slate-900">Monthly Dividend Trend</h3><p className="text-sm text-slate-500">{CHART_TABS.find((t) => t.key === chartMode)?.description}</p></div><div className="flex flex-wrap gap-2">{CHART_TABS.map((tab) => <button key={tab.key} onClick={() => setChartMode(tab.key)} className={`rounded-full px-4 py-2 text-sm font-semibold transition ${chartMode === tab.key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{tab.label}</button>)}</div></div><div className="h-80"><ResponsiveContainer width="100%" height="100%"><BarChart data={monthlyChartData} margin={{ top: 8, right: 24, left: 0, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" /><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: '#64748b' }} /><YAxis axisLine={false} tickLine={false} tick={{ fill: '#64748b' }} /><Tooltip cursor={{ fill: '#f8fafc' }} formatter={chartConfig.formatter} contentStyle={{ borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 10px 30px rgba(15, 23, 42, 0.08)' }} /><Bar dataKey={chartConfig.dataKey} name={chartConfig.name} fill={chartConfig.color} radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div></div> : <div className="rounded-3xl border border-dashed border-slate-300 bg-white/70 p-10 text-center shadow-sm"><h3 className="text-xl font-semibold text-slate-900">Load your statement folder to start</h3><p className="mt-3 text-sm text-slate-500">Paste your local finance folder path on the right and the app will scan all CSV files inside it.</p></div>}
              {insightsPanel}
            </div>
          )}
          
          {viewMode === 'dividends' && (
            <div className="col-span-full">
              <DividendCalendar onRefresh={() => console.log('Refreshing dividends')} />
            </div>
          )}
          
          {viewMode === 'schedules' && (
            <div className="col-span-full">
              <TradeScheduleManager isCalendarAuthed={isCalendarAuthed} />
            </div>
          )}
          
          {viewMode === 'watcher' && (
            <div className="col-span-full">
              <FileWatcherConfig />
            </div>
          )}
          
          {viewMode === 'spending' && (
            <div className="col-span-full">
              <SpendingDashboard />
            </div>
          )}

          {viewMode === 'wealthsimple' && (
            <div className="col-span-full">
              <WealthsimplePanel />
            </div>
          )}

          {viewMode === 'analysis' && (
            <div className="col-span-full">
              <ButterflyAnalysisPanel />
            </div>
          )}

          {viewMode === 'bfi' && (
            <div className="col-span-full">
              <BfiPanel useV2={v2Preview} />
            </div>
          )}

          {viewMode === 'macro' && (
            <div className="col-span-full">
              <MacroPanel />
            </div>
          )}

          {viewMode === 'windows' && (
            <div className="col-span-full">
              <DividendWindowPanel />
            </div>
          )}

          {viewMode === 'allocation' && (
            <div className="col-span-full">
              <AllocationPanel useV2={v2Preview} />
            </div>
          )}

          {viewMode === 'cc-nav' && (
            <div className="col-span-full">
              <CoveredCallNavPanel />
            </div>
          )}

          {viewMode === 'dashboard' && rightPanel}
        </div>
      </div>
    </div>
  );
}
