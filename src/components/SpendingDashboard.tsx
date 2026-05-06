import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  BarChart3,
  Coffee,
  DollarSign,
  PieChart as PieChartIcon,
  Store,
  Tag,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import InfoTip from './InfoTip';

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
  tdVisa: number;
  wealthsimpleCreditCard: number;
  wealthsimpleChequing: number;
  tdChequing: number;
  otherAccounts: number;
  accountBreakdown: Array<{ accountSource: string; label: string; amount: number }>;
  previousYearTotal: number;
}

interface TopMerchant {
  merchant: string;
  amount: number;
  count: number;
  category: string | null;
}

interface SpendingAnalysis {
  selectedMonth: string;
  availableMonths: string[];
  latestMonthWithData: string | null;
  totalSpending: number;
  byCategory: CategoryAnalysis[];
  monthlyTrend: MonthlyTrend[];
  accountTotals: Array<{ accountSource: string; label: string; amount: number; percentage: number }>;
  topMerchants: TopMerchant[];
  vsPreviousMonth: { change: number; percentage: number } | null;
  yearOverYear: { lastYearMonth: string; current: number; previous: number; change: number; percentage: number } | null;
  fixedVsDiscretionary: Array<{ expenseKind: 'fixed' | 'discretionary'; amount: number; percentage: number }>;
  savingsSuggestions: Array<{ merchant: string; category: string | null; amount: number; count: number; reason: string }>;
}

interface IncomeRow {
  id: string;
  date: string;
  source: string;
  accountSource: string;
  accountLabel: string;
  sourceFile: string | null;
  type: string;
  category: string;
  amount: number;
  currency: string;
  included: boolean;
}

interface IncomeAnalysis {
  month: string;
  includeDividends: boolean;
  totalIncome: number;
  dividendTotal: number;
  rows: IncomeRow[];
  byCategory: Array<{ category: string; amount: number; count: number }>;
  byChannel: Array<{ channel: string; amount: number; count: number }>;
  byAccount: Array<{ accountSource: string; label: string; amount: number; count: number }>;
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

const COLORS_PIE = ['#38bdf8', '#22c55e', '#f97316', '#a78bfa', '#f43f5e', '#14b8a6', '#eab308', '#64748b'];
const ACCOUNT_COLORS = {
  tdVisa: '#38bdf8',
  wealthsimpleCreditCard: '#e11d48',
  wealthsimpleChequing: '#22c55e',
  tdChequing: '#f59e0b',
  otherAccounts: '#a78bfa',
};

const money = (value: number) => new Intl.NumberFormat('en-CA', {
  style: 'currency',
  currency: 'CAD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(value || 0);

const monthLabel = (key: string) => {
  const [year, month] = key.split('-').map(Number);
  if (!year || !month) return key;
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'short' }).format(new Date(year, month - 1, 1));
};

const parseKeywords = (keywords: string) => {
  try {
    const parsed = JSON.parse(keywords);
    return Array.isArray(parsed) ? parsed.join(', ') : keywords;
  } catch {
    return keywords;
  }
};

export default function SpendingDashboard() {
  const [analysis, setAnalysis] = useState<SpendingAnalysis | null>(null);
  const [income, setIncome] = useState<IncomeAnalysis | null>(null);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [includeDividends, setIncludeDividends] = useState(false);
  const [categories, setCategories] = useState<SpendingCategory[]>([]);
  const [editingCategory, setEditingCategory] = useState<SpendingCategory | null>(null);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const fetchCategories = useCallback(async () => {
    const response = await fetch('/api/spending/categories');
    const data = await response.json();
    setCategories(Array.isArray(data.categories) ? data.categories : []);
  }, []);

  const fetchAll = useCallback(async (month: string, withDividends: boolean) => {
    setIsLoading(true);
    setLoadError('');
    try {
      const spendingUrl = month ? `/api/spending/analysis?month=${encodeURIComponent(month)}` : '/api/spending/analysis';
      const spendingResponse = await fetch(spendingUrl);
      const spendingData = await spendingResponse.json();
      if (!spendingResponse.ok) throw new Error(spendingData.error || 'Failed to load spending analysis.');

      const resolvedMonth = spendingData.selectedMonth || month;
      const incomeResponse = await fetch(`/api/income/analysis?month=${encodeURIComponent(resolvedMonth)}&includeDividends=${withDividends ? 'true' : 'false'}`);
      const incomeData = await incomeResponse.json();
      if (!incomeResponse.ok) throw new Error(incomeData.error || 'Failed to load income analysis.');

      setAnalysis(spendingData);
      setIncome(incomeData);
      if (!month && resolvedMonth) setSelectedMonth(resolvedMonth);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Failed to load income and spending dashboard.');
      setAnalysis(null);
      setIncome(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAll(selectedMonth, includeDividends);
  }, [fetchAll, selectedMonth, includeDividends]);

  useEffect(() => {
    void fetchCategories();
  }, [fetchCategories]);

  const saveCategory = async (category: SpendingCategory) => {
    await fetch('/api/spending/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(category),
    });
    await fetchCategories();
    await fetchAll(selectedMonth, includeDividends);
  };

  const hasSpending = Boolean(analysis && analysis.totalSpending > 0);
  const monthOptions = useMemo(() => [...(analysis?.availableMonths || [])].reverse(), [analysis?.availableMonths]);
  const budgetAlerts = useMemo(
    () => (analysis?.byCategory || []).filter((cat) => cat.budgetStatus === 'warning' || cat.budgetStatus === 'over'),
    [analysis],
  );
  const fixed = analysis?.fixedVsDiscretionary.find((item) => item.expenseKind === 'fixed');
  const discretionary = analysis?.fixedVsDiscretionary.find((item) => item.expenseKind === 'discretionary');
  const change = analysis?.vsPreviousMonth;
  const netCashflow = (income?.totalIncome || 0) - (analysis?.totalSpending || 0);

  if (isLoading && !analysis) {
    return <div className="rounded-lg border border-slate-700 bg-slate-800 p-8 text-slate-300">Loading income and spending analysis...</div>;
  }

  if (loadError && !analysis) {
    return (
      <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-6 text-rose-100">
        <div className="flex items-center gap-2 font-semibold"><AlertCircle className="h-5 w-5" />{loadError}</div>
        <button onClick={() => void fetchAll(selectedMonth, includeDividends)} className="mt-4 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white">Retry</button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-rose-400/10 p-3 text-rose-300"><Wallet className="h-6 w-6" /></div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.24em] text-rose-300">Income & Spending</p>
              <div className="flex items-center gap-2">
                <h2 className="text-2xl font-bold text-slate-50">收支分析</h2>
                <InfoTip title="收支口径" content="Settings 负责导入文件，这里只展示分析。收入默认包含所有正向入账，并按渠道列出；支出按真实账户拆分，避免 TD 和 Wealthsimple 混在一起。" />
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedMonth || analysis?.selectedMonth || ''}
              onChange={(event) => setSelectedMonth(event.target.value)}
              className="rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-sky-400"
            >
              {monthOptions.length ? monthOptions.map((month) => (
                <option key={month} value={month}>{monthLabel(month)}</option>
              )) : <option value={analysis?.selectedMonth || ''}>{monthLabel(analysis?.selectedMonth || '')}</option>}
            </select>
            {change && (
              <div className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-bold ${change.change > 0 ? 'bg-rose-400/10 text-rose-200' : 'bg-emerald-400/10 text-emerald-200'}`}>
                {change.change > 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                {money(change.change)} ({change.percentage}%)
              </div>
            )}
          </div>
        </div>
      </section>

      {!hasSpending && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-950/30 p-5 text-sky-100">
          本月暂无支出数据。当前默认定位到 {analysis?.latestMonthWithData ? monthLabel(analysis.latestMonthWithData) : '最新可用月份'}，也可以用右上角切换历史月份。
        </div>
      )}

      {analysis && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Metric icon={Banknote} label="当月总收入" detail="所有正向入账，按渠道列明" value={money(income?.totalIncome || 0)} />
          <Metric icon={DollarSign} label="当月总支出" detail={monthLabel(analysis.selectedMonth)} value={money(analysis.totalSpending)} />
          <Metric icon={TrendingUp} label="净现金流" detail="收入减支出" value={money(netCashflow)} tone={netCashflow >= 0 ? 'positive' : 'negative'} />
          <Metric icon={Store} label="最大商户" detail={analysis.topMerchants[0] ? money(analysis.topMerchants[0].amount) : '暂无'} value={analysis.topMerchants[0]?.merchant || '-'} compact />
        </section>
      )}

      {analysis && (
        <section className="grid grid-cols-1 gap-6 xl:grid-cols-[1.35fr_1fr]">
          <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-50">月度支出趋势</h3>
                <p className="text-sm text-slate-400">每根柱子是当月总支出，内部按 TD Visa、Wealthsimple 信用卡、Wealthsimple Chequing、TD Chequing 拆分。</p>
              </div>
              <InfoTip title="按账户堆叠" content="总高度是当月支出；颜色告诉你支出来自哪张卡或哪个 chequing 账户。这样 TD 和 Wealthsimple 不会混在一起。" />
            </div>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analysis.monthlyTrend} margin={{ top: 24, right: 24, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" />
                  <XAxis dataKey="month" tickFormatter={monthLabel} axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94a3b8' }} tickFormatter={(value) => `$${Math.round(Number(value) / 1000)}k`} />
                  <Tooltip
                    formatter={(value: number, name: string) => {
                      const labels: Record<string, string> = {
                        tdVisa: 'TD Visa 6670',
                        wealthsimpleCreditCard: 'Wealthsimple Credit Card',
                        wealthsimpleChequing: 'Wealthsimple Chequing',
                        tdChequing: 'TD Chequing 1328',
                        otherAccounts: 'Other accounts',
                      };
                      return [money(value), labels[name] || name];
                    }}
                    labelFormatter={(label) => monthLabel(String(label))}
                    contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, color: '#e2e8f0' }}
                  />
                  <Legend />
                  <Bar dataKey="tdVisa" name="TD Visa 6670" stackId="spending" fill={ACCOUNT_COLORS.tdVisa} radius={[0, 0, 4, 4]} />
                  <Bar dataKey="wealthsimpleCreditCard" name="WS Credit Card" stackId="spending" fill={ACCOUNT_COLORS.wealthsimpleCreditCard} />
                  <Bar dataKey="wealthsimpleChequing" name="WS Chequing" stackId="spending" fill={ACCOUNT_COLORS.wealthsimpleChequing} />
                  <Bar dataKey="tdChequing" name="TD Chequing" stackId="spending" fill={ACCOUNT_COLORS.tdChequing} />
                  <Bar dataKey="otherAccounts" name="Other" stackId="spending" fill={ACCOUNT_COLORS.otherAccounts} radius={[4, 4, 0, 0]}>
                    <LabelList dataKey="total" position="top" formatter={(value: number) => value > 0 ? money(value).replace('.00', '') : ''} className="fill-slate-300 text-[10px] font-semibold" />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-50">当月总收入</h3>
                <p className="text-sm text-slate-400">所有正向入账，按工资/存款、转入、P2P、退款、返现等渠道展示。</p>
              </div>
              <label className="flex items-center gap-2 rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-200">
                <input type="checkbox" checked={includeDividends} onChange={(event) => setIncludeDividends(event.target.checked)} />
                加入真实股票分红
              </label>
            </div>
            <div className="mb-4 rounded-lg border border-slate-700 bg-slate-900 p-4">
              <p className="text-sm text-slate-400">总收入</p>
              <p className="mt-1 text-2xl font-bold text-emerald-300">{money(income?.totalIncome || 0)}</p>
              {includeDividends && <p className="mt-1 text-xs text-slate-500">其中真实到账分红 {money(income?.dividendTotal || 0)}</p>}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(income?.byChannel || []).slice(0, 6).map((channel) => (
                <div key={channel.channel} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate text-slate-300">{channel.channel}</span>
                    <span className="font-bold text-emerald-300">{money(channel.amount)}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{channel.count} rows</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {analysis && (
        <section className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_1fr]">
          <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
            <h3 className="text-lg font-bold text-slate-50">收入明细</h3>
            <div className="mt-4 max-h-96 overflow-y-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="sticky top-0 bg-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">日期</th>
                    <th className="py-2 pr-3 font-semibold">账户</th>
                    <th className="py-2 pr-3 font-semibold">渠道</th>
                    <th className="py-2 pr-3 font-semibold">描述</th>
                    <th className="py-2 text-right font-semibold">金额</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700 text-slate-200">
                  {(income?.rows || []).map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 pr-3 text-slate-400">{row.date}</td>
                      <td className="py-2 pr-3">{row.accountLabel}</td>
                      <td className="py-2 pr-3">{row.category}</td>
                      <td className="max-w-[260px] truncate py-2 pr-3" title={row.sourceFile || row.source}>{row.source}</td>
                      <td className="py-2 text-right font-semibold text-emerald-300">{money(row.amount)}</td>
                    </tr>
                  ))}
                  {!income?.rows.length && (
                    <tr><td colSpan={5} className="py-8 text-center text-slate-500">本月暂无可识别收入。</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
            <h3 className="text-lg font-bold text-slate-50">支出账户拆分</h3>
            <div className="mt-4 space-y-3">
              {(analysis.accountTotals || []).map((account) => (
                <div key={account.accountSource}>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="font-semibold text-slate-200">{account.label}</span>
                    <span className="text-slate-400">{money(account.amount)} / {account.percentage}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-700">
                    <div className="h-full rounded-full bg-sky-400" style={{ width: `${account.percentage}%` }} />
                  </div>
                </div>
              ))}
              {!analysis.accountTotals?.length && <p className="text-sm text-slate-500">本月暂无支出账户数据。</p>}
            </div>
          </div>
        </section>
      )}

      {hasSpending && analysis && (
        <section className="grid grid-cols-1 gap-6 xl:grid-cols-[1.25fr_0.75fr]">
          <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
            <h3 className="text-lg font-bold text-slate-50">支出类别明细</h3>
            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-900 text-slate-400">
                  <tr>
                    <th className="px-3 py-2">类别</th>
                    <th className="px-3 py-2 text-right">金额</th>
                    <th className="px-3 py-2 text-right">占比</th>
                    <th className="px-3 py-2 text-right">交易数</th>
                    <th className="px-3 py-2">类型</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700 text-slate-200">
                  {analysis.byCategory.map((cat, index) => (
                    <tr key={cat.category}>
                      <td className="px-3 py-3">
                        <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: COLORS_PIE[index % COLORS_PIE.length] }} />
                        {cat.category}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold">{money(cat.amount)}</td>
                      <td className="px-3 py-3 text-right">{cat.percentage}%</td>
                      <td className="px-3 py-3 text-right">{cat.count}</td>
                      <td className="px-3 py-3">{cat.isEssential ? '固定/必要' : '可选消费'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-6">
            <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
              <h3 className="text-lg font-bold text-slate-50">类别占比</h3>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={analysis.byCategory} dataKey="amount" nameKey="category" cx="50%" cy="50%" innerRadius={56} outerRadius={90} paddingAngle={3}>
                      {analysis.byCategory.map((cat, index) => <Cell key={cat.category} fill={COLORS_PIE[index % COLORS_PIE.length]} />)}
                    </Pie>
                    <Tooltip formatter={(value: number) => money(value)} contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, color: '#e2e8f0' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
              <h3 className="text-lg font-bold text-slate-50">固定 vs 可选</h3>
              {[
                ['固定/必要', fixed?.amount || 0, fixed?.percentage || 0, 'bg-sky-400'],
                ['可选消费', discretionary?.amount || 0, discretionary?.percentage || 0, 'bg-rose-400'],
              ].map(([label, amount, pct, color]) => (
                <div key={String(label)} className="mt-4">
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <span className="font-semibold text-slate-200">{label}</span>
                    <span className="text-slate-400">{money(Number(amount))} / {pct}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-700">
                    <div className={`h-full rounded-full ${color}`} style={{ width: `${Number(pct)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {hasSpending && analysis && (
        <section className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <SignalCard icon={AlertCircle} title="预算提醒" value={String(budgetAlerts.length)} detail={budgetAlerts[0] ? `${budgetAlerts[0].category} 已用 ${budgetAlerts[0].budgetUsed}%` : '当前没有超预算类别'} />
          <SignalCard icon={BarChart3} title="同比变化" value={analysis.yearOverYear ? `${analysis.yearOverYear.percentage}%` : '-'} detail={analysis.yearOverYear ? `${money(analysis.yearOverYear.current)} vs ${money(analysis.yearOverYear.previous)}` : '需要去年同月数据'} />
          <SignalCard icon={Coffee} title="可节省线索" value={analysis.savingsSuggestions[0] ? money(analysis.savingsSuggestions[0].amount) : money(0)} detail={analysis.savingsSuggestions[0]?.merchant || '暂无明显重复可选消费'} />
        </section>
      )}

      <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
        <button onClick={() => setShowCategoryModal(true)} className="flex w-full items-center justify-between text-left">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-indigo-400/10 p-3 text-indigo-300"><PieChartIcon className="h-5 w-5" /></div>
            <div>
              <h3 className="text-lg font-bold text-slate-50">管理支出分类</h3>
              <p className="text-sm text-slate-400">{categories.length} categories configured</p>
            </div>
          </div>
          <span className="text-sm font-bold text-indigo-300">Edit</span>
        </button>
      </section>

      {showCategoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="max-h-[86vh] w-full max-w-4xl overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-700 px-6 py-4">
              <div>
                <h3 className="text-lg font-bold text-slate-50">Category Budgets</h3>
                <p className="text-sm text-slate-400">Set monthly limits and mark each category as fixed or discretionary.</p>
              </div>
              <button onClick={() => { setShowCategoryModal(false); setEditingCategory(null); }} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-y-auto p-6">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {categories.map((category) => {
                  const editing = editingCategory?.id === category.id ? editingCategory : category;
                  return (
                    <div key={category.id} className="rounded-lg border border-slate-700 bg-slate-800 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-50">{category.emoji} {category.category_name}</p>
                          <p className="mt-1 truncate text-xs text-slate-500">{parseKeywords(category.keywords)}</p>
                        </div>
                        <button onClick={() => setEditingCategory(editingCategory?.id === category.id ? null : category)} className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700">
                          {editingCategory?.id === category.id ? 'Close' : 'Edit'}
                        </button>
                      </div>
                      {editingCategory?.id === category.id && (
                        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <label className="text-xs font-medium text-slate-400">
                            Monthly budget
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={editing.monthly_budget ?? ''}
                              onChange={(event) => setEditingCategory({ ...editing, monthly_budget: event.target.value ? Number(event.target.value) : null })}
                              className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-sky-400"
                            />
                          </label>
                          <label className="text-xs font-medium text-slate-400">
                            Expense type
                            <select
                              value={editing.expense_kind}
                              onChange={(event) => setEditingCategory({ ...editing, expense_kind: event.target.value as 'fixed' | 'discretionary' })}
                              className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-sky-400"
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
                            className="rounded-lg bg-sky-600 px-3 py-2 text-sm font-bold text-white hover:bg-sky-500 sm:col-span-2"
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

function Metric({ icon: Icon, label, value, detail, compact = false, tone = 'neutral' }: { icon: React.ElementType; label: string; value: string; detail: string; compact?: boolean; tone?: 'neutral' | 'positive' | 'negative' }) {
  const toneClass = tone === 'positive' ? 'text-emerald-300' : tone === 'negative' ? 'text-rose-300' : 'text-slate-50';
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-slate-400">{label}</p>
          <p className={`${compact ? 'truncate text-lg' : 'text-2xl'} mt-2 font-bold ${toneClass}`}>{value}</p>
          <p className="mt-2 text-sm text-slate-500">{detail}</p>
        </div>
        <div className="rounded-lg bg-sky-400/10 p-2 text-sky-300"><Icon className="h-5 w-5" /></div>
      </div>
    </div>
  );
}

function SignalCard({ icon: Icon, title, value, detail }: { icon: React.ElementType; title: string; value: string; detail: string }) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
      <div className="flex items-center gap-3">
        <Icon className="h-5 w-5 text-sky-300" />
        <p className="font-bold text-slate-50">{title}</p>
      </div>
      <p className="mt-4 text-2xl font-bold text-slate-50">{value}</p>
      <p className="mt-1 text-sm text-slate-400">{detail}</p>
    </div>
  );
}
