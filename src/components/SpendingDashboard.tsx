import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, Banknote, Coffee, CreditCard, FileText, FolderOpen,
  RefreshCw, ShoppingBag, TrendingDown, TrendingUp, X, PieChart as PieChartIcon,
  BarChart3, DollarSign, Tag, Store, Wallet
} from 'lucide-react';
import {
  CartesianGrid, Cell, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis, Legend,
} from 'recharts';
import InfoTip from './InfoTip';

// --- Types ---
interface CategoryAnalysis {
  category: string;
  emoji: string;
  amount: number;
  count: number;
  percentage: number;
  budget: number | null;
  budgetUsed: number | null;
  budgetStatus: 'none' | 'ok' | 'warning' | 'over';
  expenseKind: 'fixed' | 'discretionary';
  isEssential: number;
}

interface MonthlyTrend {
  month: string;
  total: number;
  previousYearTotal: number;
}

interface TopMerchant {
  merchant: string;
  amount: number;
  count: number;
  category: string | null;
}

interface SpendingAnalysis {
  totalSpending: number;
  byCategory: CategoryAnalysis[];
  monthlyTrend: MonthlyTrend[];
  topMerchants: TopMerchant[];
  vsPreviousMonth: { change: number; percentage: number } | null;
  yearOverYear: { lastYearMonth: string; current: number; previous: number; change: number; percentage: number } | null;
  fixedVsDiscretionary: Array<{ expenseKind: 'fixed' | 'discretionary'; amount: number; percentage: number }>;
  savingsSuggestions: Array<{ merchant: string; category: string | null; amount: number; count: number; reason: string }>;
}

interface CsvFileInfo {
  name: string;
  path: string;
  date: string;
  size: number;
}

interface SpendingCategory {
  id: string;
  category_name: string;
  emoji: string;
  keywords: string;
  monthly_budget: number | null;
  color: string;
  expense_kind: 'fixed' | 'discretionary';
  is_active: number;
}

const COLORS_PIE = ['#ea580c', '#2563eb', '#0891b2', '#7c3aed', '#059669', '#ca8a04', '#0f766e', '#dc2626', '#475569', '#9333ea', '#64748b'];

const money = (v: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
const monthLabel = (k: string) => {
  if (!k) return '';
  const [y, m] = k.split('-').map(Number);
  return y && m ? new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: 'short' }).format(new Date(y, m - 1, 1)) : k;
};
const monthSelectOptions = () => {
  const options: string[] = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    options.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return options;
};

export default function SpendingDashboard() {
  const [analysis, setAnalysis] = useState<SpendingAnalysis | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(new Date().toISOString().slice(0, 7));
  const [csvFiles, setCsvFiles] = useState<{ creditCard: CsvFileInfo[]; chequing: CsvFileInfo[] }>({ creditCard: [], chequing: [] });
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ imported: number; errors: string[] } | null>(null);
  const [categories, setCategories] = useState<SpendingCategory[]>([]);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<SpendingCategory | null>(null);

  // Fetch analysis data
  const fetchAnalysis = useCallback(async (month: string) => {
    setIsLoading(true);
    setLoadError('');
    try {
      const response = await fetch(`/api/spending/analysis?month=${encodeURIComponent(month)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to fetch analysis');
      setAnalysis(data);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Failed to load spending analysis');
      setAnalysis(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Fetch CSV files list
  const fetchCsvFiles = useCallback(async () => {
    try {
      const response = await fetch('/api/spending/csv-list');
      const data = await response.json();
      setCsvFiles(data);
    } catch {
      // silent
    }
  }, []);

  // Fetch categories
  const fetchCategories = useCallback(async () => {
    try {
      const response = await fetch('/api/spending/categories');
      const data = await response.json();
      setCategories(data.categories || []);
    } catch {
      // silent
    }
  }, []);

  // Initial load
  useEffect(() => {
    void fetchAnalysis(selectedMonth);
    void fetchCsvFiles();
    void fetchCategories();
  }, [fetchAnalysis, fetchCsvFiles, fetchCategories, selectedMonth]);

  // Import spending data
  const handleImport = async (accountType: string) => {
    setIsImporting(true);
    setImportResult(null);
    try {
      const response = await fetch('/api/spending/load', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountType }),
      });
      const data = await response.json();
      setImportResult(data);
      if (data.imported > 0) {
        void fetchAnalysis(selectedMonth);
        void fetchCsvFiles();
      }
    } catch (error) {
      setImportResult({ imported: 0, errors: [String(error)] });
    } finally {
      setIsImporting(false);
    }
  };

  // Monthly change indicator
  const changeIndicator = useMemo(() => {
    if (!analysis?.vsPreviousMonth) return null;
    const { change, percentage } = analysis.vsPreviousMonth;
    const isUp = change > 0;
    return (
      <div className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${isUp ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>
        {isUp ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
        <span>{money(change)} ({isUp ? '+' : ''}{percentage}%) vs last month</span>
      </div>
    );
  }, [analysis]);

  const budgetAlerts = useMemo(() => {
    return (analysis?.byCategory || []).filter((cat) => cat.budgetStatus === 'warning' || cat.budgetStatus === 'over');
  }, [analysis]);

  const fixedDiscretionaryLabels = useMemo(() => {
    const fixed = analysis?.fixedVsDiscretionary.find((item) => item.expenseKind === 'fixed');
    const discretionary = analysis?.fixedVsDiscretionary.find((item) => item.expenseKind === 'discretionary');
    return { fixed, discretionary };
  }, [analysis]);

  const saveCategory = async (category: SpendingCategory) => {
    await fetch('/api/spending/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(category),
    });
    await fetchCategories();
    await fetchAnalysis(selectedMonth);
  };

  const parseKeywords = (keywords: string) => {
    try {
      const parsed = JSON.parse(keywords);
      return Array.isArray(parsed) ? parsed.join(', ') : keywords;
    } catch {
      return keywords;
    }
  };

  if (loadError && !analysis) {
    return (
      <div className="rounded-3xl border border-rose-200 bg-rose-50 p-8 text-center">
        <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
        <p className="mt-4 text-sm font-semibold text-rose-800">{loadError}</p>
        <button onClick={() => void fetchAnalysis(selectedMonth)} className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700">Retry</button>
      </div>
    );
  }

  const hasData = analysis && analysis.totalSpending > 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-rose-100 p-3 text-rose-700">
            <Wallet className="h-6 w-6" />
          </div>
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.24em] text-rose-700">Spending Analysis</p>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-slate-900">支出分析</h2>
              <InfoTip content="交易分类和支出分析。转账和入金自动标记并排除在消费计算之外。点击分类可钻取到具体交易明细。" title="支出分析" />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none transition focus:border-rose-500 focus:ring-2 focus:ring-rose-200"
          >
            {monthSelectOptions().map((m) => (
              <option key={m} value={m}>{monthLabel(m)}</option>
            ))}
          </select>
          {changeIndicator}
        </div>
      </div>

      {/* Summary Cards */}
      {hasData && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-rose-100 p-3 text-rose-700"><DollarSign className="h-5 w-5" /></div>
              <div><p className="text-sm text-slate-500">Total Spending</p><p className="text-lg font-semibold text-slate-900">总支出</p></div>
            </div>
            <p className="mt-4 text-3xl font-bold text-slate-950">{money(analysis!.totalSpending)}</p>
            <p className="mt-1 text-sm text-slate-500">{monthLabel(selectedMonth)}</p>
          </div>
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-indigo-100 p-3 text-indigo-700"><Tag className="h-5 w-5" /></div>
              <div><p className="text-sm text-slate-500">Categories</p><p className="text-lg font-semibold text-slate-900">支出类别</p></div>
            </div>
            <p className="mt-4 text-3xl font-bold text-slate-950">{analysis!.byCategory.length}</p>
            <p className="mt-1 text-sm text-slate-500">Active categories this month</p>
          </div>
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-amber-100 p-3 text-amber-700"><Store className="h-5 w-5" /></div>
              <div><p className="text-sm text-slate-500">Top Merchant</p><p className="text-lg font-semibold text-slate-900">最大商户</p></div>
            </div>
            <p className="mt-4 text-xl font-bold text-slate-950 truncate">{analysis!.topMerchants[0]?.merchant || '-'}</p>
            <p className="mt-1 text-sm text-slate-500">{analysis!.topMerchants[0] ? money(analysis!.topMerchants[0].amount) : 'No data'}</p>
          </div>
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-teal-100 p-3 text-teal-700"><Banknote className="h-5 w-5" /></div>
              <div><p className="text-sm text-slate-500">Avg per Category</p><p className="text-lg font-semibold text-slate-900">平均每类</p></div>
            </div>
            <p className="mt-4 text-3xl font-bold text-slate-950">{analysis!.byCategory.length > 0 ? money(analysis!.totalSpending / analysis!.byCategory.length) : money(0)}</p>
            <p className="mt-1 text-sm text-slate-500">Average across all categories</p>
          </div>
        </section>
      )}

      {hasData && (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className={`rounded-3xl border p-6 shadow-sm ${budgetAlerts.length ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50'}`}>
            <div className="flex items-center gap-3">
              <AlertCircle className={`h-5 w-5 ${budgetAlerts.length ? 'text-amber-700' : 'text-emerald-700'}`} />
              <div>
                <p className="text-sm font-semibold text-slate-900">Budget Alerts</p>
                <p className="text-sm text-slate-600">80% threshold and over-budget categories</p>
              </div>
            </div>
            <p className="mt-4 text-2xl font-bold text-slate-950">{budgetAlerts.length}</p>
            <p className="mt-1 text-sm text-slate-600">{budgetAlerts[0] ? `${budgetAlerts[0].category} is at ${budgetAlerts[0].budgetUsed}%` : 'All configured budgets are under threshold'}</p>
          </div>
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <BarChart3 className="h-5 w-5 text-indigo-700" />
              <div>
                <p className="text-sm font-semibold text-slate-900">Year over Year</p>
                <p className="text-sm text-slate-600">Same month last year comparison</p>
              </div>
            </div>
            <p className="mt-4 text-2xl font-bold text-slate-950">{analysis!.yearOverYear ? `${analysis!.yearOverYear.percentage >= 0 ? '+' : ''}${analysis!.yearOverYear.percentage}%` : '-'}</p>
            <p className="mt-1 text-sm text-slate-600">{analysis!.yearOverYear ? `${money(analysis!.yearOverYear.current)} vs ${money(analysis!.yearOverYear.previous)} in ${monthLabel(analysis!.yearOverYear.lastYearMonth)}` : 'Import last year data for YoY'}</p>
          </div>
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <Coffee className="h-5 w-5 text-rose-700" />
              <div>
                <p className="text-sm font-semibold text-slate-900">Savings Opportunity</p>
                <p className="text-sm text-slate-600">Recurring discretionary spend</p>
              </div>
            </div>
            <p className="mt-4 text-2xl font-bold text-slate-950">{analysis!.savingsSuggestions[0] ? money(analysis!.savingsSuggestions[0].amount) : money(0)}</p>
            <p className="mt-1 text-sm text-slate-600">{analysis!.savingsSuggestions[0]?.merchant || 'No recurring discretionary pattern found'}</p>
          </div>
        </section>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.5fr_1fr]">
        {/* Left Column: Charts */}
        <div className="space-y-6">
          {/* Monthly Trend Chart */}
          {hasData && (
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-4">
                <h3 className="text-lg font-semibold text-slate-900">Monthly Spending Trend</h3>
                <p className="text-sm text-slate-500">支出月度趋势 — 最近 12 个月</p>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={analysis!.monthlyTrend} margin={{ top: 8, right: 24, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 11 }} tickFormatter={monthLabel} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: '#64748b' }} tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`} />
                    <Tooltip
                      formatter={(value: number, name: string) => [money(value), name === 'previousYearTotal' ? 'Same month last year' : 'Spending']}
                      contentStyle={{ borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 10px 30px rgba(15, 23, 42, 0.08)' }}
                    />
                    <Line type="monotone" dataKey="total" name="Spending" stroke="#e11d48" strokeWidth={3} dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="previousYearTotal" name="Same month last year" stroke="#64748b" strokeWidth={2} strokeDasharray="5 5" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Category Breakdown */}
          {hasData && (
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-6 flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-semibold text-slate-900">Category Breakdown</h3>
                  <p className="text-sm text-slate-500">支出类别分布</p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm text-slate-600">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="rounded-tl-2xl px-4 py-3 font-medium">Category</th>
                      <th className="px-4 py-3 text-right font-medium">Amount</th>
                      <th className="px-4 py-3 text-right font-medium">%</th>
                      <th className="px-4 py-3 text-right font-medium">Transactions</th>
	                      <th className="px-4 py-3 text-right font-medium">Budget</th>
	                      <th className="rounded-tr-2xl px-4 py-3 font-medium">Type</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analysis!.byCategory.map((cat, idx) => (
                      <tr key={cat.category} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-3 w-3 shrink-0 rounded-full"
                              style={{ backgroundColor: COLORS_PIE[idx % COLORS_PIE.length] }}
                            />
                            <span className="font-medium text-slate-900">{cat.emoji} {cat.category}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-slate-900">{money(cat.amount)}</td>
                        <td className="px-4 py-3 text-right">{cat.percentage}%</td>
                        <td className="px-4 py-3 text-right">{cat.count}</td>
	                        <td className={`px-4 py-3 text-right ${cat.budgetStatus === 'over' ? 'bg-rose-50' : cat.budgetStatus === 'warning' ? 'bg-amber-50' : ''}`}>
                          {cat.budget ? (
                            <div className="flex flex-col items-end gap-1">
                              <span className={`font-medium ${cat.budgetStatus === 'over' ? 'text-rose-600' : cat.budgetStatus === 'warning' ? 'text-amber-600' : 'text-emerald-600'}`}>
                                {money(cat.budget)}
                              </span>
                              <span className="text-xs text-slate-400">{cat.budgetUsed}% used · {cat.expenseKind}</span>
                            </div>
                          ) : (
                            <span className="text-slate-400">{cat.expenseKind}</span>
	                          )}
	                        </td>
	                        <td className="px-4 py-3">
	                          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cat.isEssential ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}>
	                            {cat.isEssential ? 'Fixed' : 'Optional'}
	                          </span>
	                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Top Merchants */}
          {hasData && analysis!.topMerchants.length > 0 && (
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-4">
                <h3 className="text-lg font-semibold text-slate-900">Top Merchants</h3>
                <p className="text-sm text-slate-500">商户支出排行</p>
              </div>
              <div className="space-y-3">
                {analysis!.topMerchants.slice(0, 10).map((merchant, idx) => (
                  <div key={merchant.merchant} className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rose-100 text-xs font-bold text-rose-700">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">{merchant.merchant}</p>
                        <p className="text-xs text-slate-500">{merchant.category || 'Uncategorized'} · {merchant.count} tx(s)</p>
                      </div>
                    </div>
                    <span className="shrink-0 text-sm font-medium text-slate-900">{money(merchant.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {hasData && analysis!.savingsSuggestions.length > 0 && (
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-4">
                <h3 className="text-lg font-semibold text-slate-900">Savings Suggestions</h3>
                <p className="text-sm text-slate-500">可节省的经常性支出</p>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {analysis!.savingsSuggestions.map((item) => (
                  <div key={item.merchant} className="rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="truncate text-sm font-semibold text-slate-900">{item.merchant}</p>
                      <span className="shrink-0 text-sm font-bold text-rose-700">{money(item.amount)}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{item.count} tx(s) · {item.category || 'Uncategorized'} · {item.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Import Panel + Category Pie */}
        <div className="space-y-6">
          {/* Import Panel */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-center gap-3">
              <div className="rounded-2xl bg-slate-100 p-3 text-slate-700"><FolderOpen className="h-5 w-5" /></div>
              <div>
                <h3 className="text-lg font-semibold text-slate-900">Import Spending Data</h3>
                <p className="text-sm text-slate-500">导入支出数据</p>
              </div>
            </div>

            <div className="space-y-3">
              <button
                onClick={() => void handleImport('credit_card')}
                disabled={isImporting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-rose-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-rose-800 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                {isImporting ? <><RefreshCw className="h-4 w-4 animate-spin" /> Importing...</> : <><CreditCard className="h-4 w-4" /> Import Credit Card ({csvFiles.creditCard.length} files)</>}
              </button>
              <button
                onClick={() => void handleImport('chequing')}
                disabled={isImporting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                {isImporting ? <><RefreshCw className="h-4 w-4 animate-spin" /> Importing...</> : <><Banknote className="h-4 w-4" /> Import Chequing ({csvFiles.chequing.length} files)</>}
              </button>
            </div>

            {importResult && (
              <div className={`mt-4 rounded-2xl border px-4 py-3 text-sm ${
                importResult.imported > 0
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}>
                <p className="font-semibold">{importResult.imported} transactions imported</p>
                {importResult.errors.length > 0 && (
                  <div className="mt-2 max-h-24 overflow-y-auto">
                    {importResult.errors.map((e, i) => (
                      <p key={i} className="text-xs text-rose-600">{e}</p>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* CSV file list */}
            {(csvFiles.creditCard.length > 0 || csvFiles.chequing.length > 0) && (
              <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Available CSV Files</p>
                <div className="max-h-40 space-y-1 overflow-y-auto">
                  {csvFiles.creditCard.map((f) => (
                    <div key={f.name} className="flex items-center gap-2 text-xs text-slate-600">
                      <CreditCard className="h-3 w-3 shrink-0 text-rose-500" />
                      <span className="truncate">{f.name}</span>
                      <span className="shrink-0 text-slate-400">{f.date}</span>
                    </div>
                  ))}
                  {csvFiles.chequing.map((f) => (
                    <div key={f.name} className="flex items-center gap-2 text-xs text-slate-600">
                      <Banknote className="h-3 w-3 shrink-0 text-teal-500" />
                      <span className="truncate">{f.name}</span>
                      <span className="shrink-0 text-slate-400">{f.date}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Clear data button */}
            {hasData && (
              <button
                onClick={async () => {
                  await fetch('/api/spending/clear', { method: 'POST' });
                  void fetchAnalysis(selectedMonth);
                }}
                className="mt-3 w-full rounded-xl border border-rose-200 px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
              >
                Clear all spending data
              </button>
            )}
          </div>

          {/* Category Pie Chart */}
          {hasData && (
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-4">
                <h3 className="text-lg font-semibold text-slate-900">Category Distribution</h3>
                <p className="text-sm text-slate-500">类别占比</p>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analysis!.byCategory}
                      dataKey="amount"
                      nameKey="category"
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={80}
                      paddingAngle={3}
                    >
                      {analysis!.byCategory.map((entry, idx) => (
                        <Cell key={entry.category} fill={COLORS_PIE[idx % COLORS_PIE.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value, _name, item) => {
                        const payload = item?.payload as CategoryAnalysis | undefined;
                        return [money(Number(value)), payload ? `${payload.emoji} ${payload.category}` : 'Category'];
                      }}
                      contentStyle={{ borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 10px 30px rgba(15, 23, 42, 0.08)' }}
                    />
                    <Legend
                      formatter={(value: string) => <span className="text-xs text-slate-600">{value}</span>}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 space-y-2">
                {analysis!.byCategory.slice(0, 5).map((cat, idx) => (
                  <div key={cat.category} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: COLORS_PIE[idx % COLORS_PIE.length] }} />
                      <span>{cat.emoji} {cat.category}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-400">{cat.percentage}%</span>
                      <span className="font-medium text-slate-900">{money(cat.amount)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {hasData && (
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <h3 className="text-lg font-semibold text-slate-900">Fixed vs Discretionary</h3>
              <p className="text-sm text-slate-500">必要支出 vs 可选消费</p>
              <div className="mt-5 space-y-4">
                {(['fixed', 'discretionary'] as const).map((kind) => {
                  const item = kind === 'fixed' ? fixedDiscretionaryLabels.fixed : fixedDiscretionaryLabels.discretionary;
                  const amount = item?.amount || 0;
                  const pct = item?.percentage || 0;
                  return (
                    <div key={kind}>
                      <div className="mb-2 flex items-center justify-between text-sm">
                        <span className="font-semibold capitalize text-slate-900">{kind}</span>
                        <span className="text-slate-600">{money(amount)} · {pct}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className={`h-full rounded-full ${kind === 'fixed' ? 'bg-slate-700' : 'bg-rose-600'}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Category Management */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <button
              onClick={() => setShowCategoryModal(true)}
              className="flex w-full items-center justify-between"
            >
              <div className="flex items-center gap-3">
                <div className="rounded-2xl bg-indigo-100 p-3 text-indigo-700"><PieChartIcon className="h-5 w-5" /></div>
                <div className="text-left">
                  <h3 className="text-lg font-semibold text-slate-900">Manage Categories</h3>
                  <p className="text-sm text-slate-500">管理支出分类</p>
                </div>
              </div>
              <span className="text-sm font-medium text-indigo-600">Edit →</span>
            </button>
            <p className="mt-3 text-xs text-slate-400">{categories.length} categories configured</p>
          </div>
        </div>
      </div>

      {showCategoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="max-h-[86vh] w-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-950">Category Budgets</h3>
                <p className="text-sm text-slate-500">Set monthly limits and mark each category as fixed or discretionary.</p>
              </div>
              <button onClick={() => { setShowCategoryModal(false); setEditingCategory(null); }} className="rounded-xl p-2 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-y-auto p-6">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {categories.map((category) => {
                  const editing = editingCategory?.id === category.id ? editingCategory : category;
                  return (
                    <div key={category.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-slate-950">{category.emoji} {category.category_name}</p>
                          <p className="mt-1 truncate text-xs text-slate-500">{parseKeywords(category.keywords)}</p>
                        </div>
                        <button onClick={() => setEditingCategory(editingCategory?.id === category.id ? null : category)} className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                          {editingCategory?.id === category.id ? 'Close' : 'Edit'}
                        </button>
                      </div>
                      {editingCategory?.id === category.id && (
                        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <label className="text-xs font-medium text-slate-600">
                            Monthly budget
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={editing.monthly_budget ?? ''}
                              onChange={(event) => setEditingCategory({ ...editing, monthly_budget: event.target.value ? Number(event.target.value) : null })}
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                            />
                          </label>
                          <label className="text-xs font-medium text-slate-600">
                            Expense type
                            <select
                              value={editing.expense_kind}
                              onChange={(event) => setEditingCategory({ ...editing, expense_kind: event.target.value as 'fixed' | 'discretionary' })}
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                            >
                              <option value="fixed">Fixed</option>
                              <option value="discretionary">Discretionary</option>
                            </select>
                          </label>
                          <button
                            onClick={async () => {
                              if (!editingCategory) return;
                              await saveCategory(editingCategory);
                              setEditingCategory(null);
                            }}
                            className="sm:col-span-2 rounded-xl bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                          >
                            Save Category
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
