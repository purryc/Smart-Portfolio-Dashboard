import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Flame,
  Radar,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import InfoTip from './InfoTip';
import TickerHoverCard from './TickerHoverCard';
import { useLanguage } from '../i18n';

type RadarStage = 'early_watch' | 'breakout_confirmed' | 'pullback_in_leader' | 'overextended' | 'data_insufficient';

interface RadarCandidate {
  ticker: string;
  displayTicker: string;
  name: string;
  sector: string;
  industry: string;
  region: 'US' | 'CA';
  stage: RadarStage;
  score: number;
  price: number;
  currency: string;
  return20d: number;
  return60d: number;
  return120d: number;
  relative60d: number;
  volumeRatio: number;
  rsi: number | null;
  distanceTo55dHigh: number | null;
  distanceTo52wHigh: number | null;
  distanceFrom50d: number | null;
  trendStack: boolean;
  risks: string[];
  risksZh: string[];
  reasons: string[];
  reasonsZh: string[];
  learn: string[];
  learnZh: string[];
  lastDataDate: string | null;
  source: string;
}

interface RadarSectorLeader {
  sector: string;
  region: 'US' | 'CA' | 'Mixed';
  score: number;
  return20d: number;
  return60d: number;
  return120d: number;
  relative60d: number;
  above50dPct: number;
  above200dPct: number;
  sampleSize: number;
  leaders: Array<{ ticker: string; score: number; stage: RadarStage }>;
}

interface MarketRadarReport {
  generatedAt: string;
  universe: {
    requested: number;
    scanned: number;
    sources: string[];
  };
  sectorLeaders: RadarSectorLeader[];
  candidates: RadarCandidate[];
  overextended: RadarCandidate[];
  dataQuality: {
    scanned: number;
    successful: number;
    failed: number;
    failedTickers: string[];
    lastDataDate: string | null;
  };
  learn: Array<{ title: string; titleZh: string; body: string; bodyZh: string }>;
}

const stageText = {
  zh: {
    early_watch: '早期观察',
    breakout_confirmed: '突破确认',
    pullback_in_leader: '强势回调',
    overextended: '过热学习',
    data_insufficient: '数据不足',
  },
  en: {
    early_watch: 'Early watch',
    breakout_confirmed: 'Breakout confirmed',
    pullback_in_leader: 'Pullback in leader',
    overextended: 'Overextended',
    data_insufficient: 'Data insufficient',
  },
};

const stageClass: Record<RadarStage, string> = {
  early_watch: 'bg-cyan-400/15 text-cyan-200 border-cyan-400/30',
  breakout_confirmed: 'bg-emerald-400/15 text-emerald-200 border-emerald-400/30',
  pullback_in_leader: 'bg-amber-400/15 text-amber-200 border-amber-400/30',
  overextended: 'bg-rose-400/15 text-rose-200 border-rose-400/30',
  data_insufficient: 'bg-slate-400/15 text-slate-300 border-slate-500/30',
};

const fmtPct = (value: number | null) => (value === null || !Number.isFinite(value) ? '-' : `${value > 0 ? '+' : ''}${value.toFixed(1)}%`);

const fmtDate = (value?: string | null) => (value ? new Date(value).toLocaleString() : '-');

export default function MarketRadarPanel() {
  const { language } = useLanguage();
  const [data, setData] = useState<MarketRadarReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const copy = language === 'zh'
    ? {
      title: '市场异动雷达',
      subtitle: '扫描大盘和核心持仓，找出板块走强与个股早期加速信号。',
      refresh: '重新扫描',
      loading: '正在扫描市场异动，这可能需要一点时间...',
      sectorHeat: '板块热度',
      sectorSub: '看哪些板块正在集体走强，而不是只看单只股票。',
      candidates: '早期候选',
      candidatesSub: '这些是值得研究的线索，不是买入命令。',
      overextended: '过热学习案例',
      overextendedSub: '已经涨得太急，适合复盘和等回调，不适合盲目追。',
      learn: '学习解释',
      scanned: '扫描',
      success: '成功',
      failed: '失败',
      lastData: '最新数据',
      noCandidates: '暂时没有早期候选。可以刷新，或等下一次日线收盘后再看。',
      ticker: '代码',
      sector: '板块',
      stage: '阶段',
      score: '信号分',
      rs60: '60日相对强度',
      volume: '量能',
      high52: '距52周高点',
      risk: '风险',
      why: '为什么',
      action: '下一步',
      research: '研究',
      wait: '等回调',
    }
    : {
      title: 'Market Radar',
      subtitle: 'Scan core US/Canadian markets and holdings for sector strength and early acceleration signals.',
      refresh: 'Rescan',
      loading: 'Scanning market radar. This can take a little while...',
      sectorHeat: 'Sector Heat',
      sectorSub: 'Find broad sector strength before focusing on individual stocks.',
      candidates: 'Early Candidates',
      candidatesSub: 'These are research leads, not buy orders.',
      overextended: 'Overextended Case Studies',
      overextendedSub: 'These moved too far too fast. Use them for learning or wait for a pullback.',
      learn: 'Learning Notes',
      scanned: 'Scanned',
      success: 'Success',
      failed: 'Failed',
      lastData: 'Latest data',
      noCandidates: 'No early candidates right now. Refresh after the next daily close.',
      ticker: 'Ticker',
      sector: 'Sector',
      stage: 'Stage',
      score: 'Score',
      rs60: '60d relative strength',
      volume: 'Volume',
      high52: 'To 52w high',
      risk: 'Risk',
      why: 'Why',
      action: 'Next',
      research: 'Research',
      wait: 'Wait',
    };

  const load = async (refresh = false) => {
    setError('');
    setLoading(!data);
    setRefreshing(refresh);
    try {
      const response = await fetch(`/api/market/radar${refresh ? '?refresh=true' : ''}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Failed to load market radar.');
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load market radar.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chartData = useMemo(() => (data?.sectorLeaders || []).slice(0, 10).map((sector) => ({
    name: `${sector.region} ${sector.sector}`,
    score: sector.score,
    relative60d: sector.relative60d,
    above50dPct: sector.above50dPct,
  })), [data]);

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800">
        <div className="flex items-center gap-3 text-slate-300">
          <RefreshCw className="h-5 w-5 animate-spin" />
          {copy.loading}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-cyan-400/10 p-2 text-cyan-300">
              <Radar className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-slate-50">{copy.title}</h2>
                <InfoTip
                  title={copy.title}
                  content={language === 'zh'
                    ? '这个雷达寻找“值得研究”的早期异动：强板块、相对强度、放量、接近新高和趋势结构。它不是自动买入系统。'
                    : 'The radar finds research leads using sector strength, relative strength, volume, new highs, and trend structure. It is not an auto-trading system.'}
                />
              </div>
              <p className="mt-1 max-w-3xl text-sm text-slate-400">{copy.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            {copy.refresh}
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-950/40 p-3 text-sm text-rose-100">
            <div className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" />{error}</div>
          </div>
        )}

        {data && (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label={copy.scanned} value={String(data.dataQuality.scanned)} />
            <Metric label={copy.success} value={String(data.dataQuality.successful)} tone="emerald" />
            <Metric label={copy.failed} value={String(data.dataQuality.failed)} tone={data.dataQuality.failed ? 'amber' : 'slate'} />
            <Metric label={copy.lastData} value={data.dataQuality.lastDataDate || '-'} />
          </div>
        )}
      </section>

      {data && (
        <>
          <section className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(380px,0.85fr)]">
            <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-5 w-5 text-cyan-300" />
                    <h3 className="text-lg font-bold text-slate-50">{copy.sectorHeat}</h3>
                    <InfoTip
                      title={copy.sectorHeat}
                      content={language === 'zh'
                        ? '板块热度先看“集体性”：60日相对强度、板块里有多少股票站上50/200日均线。强板块里的强个股更值得研究。'
                        : 'Sector heat checks breadth first: 60-day relative strength and how many names are above 50/200-day averages.'}
                    />
                  </div>
                  <p className="mt-1 text-sm text-slate-400">{copy.sectorSub}</p>
                </div>
              </div>
              <div className="h-[320px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} layout="vertical" margin={{ left: 16, right: 20, top: 8, bottom: 8 }}>
                    <CartesianGrid stroke="#334155" strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={{ fill: '#94a3b8', fontSize: 12 }} />
                    <YAxis type="category" dataKey="name" width={140} tick={{ fill: '#cbd5e1', fontSize: 12 }} />
                    <Tooltip
                      cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                      contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, color: '#e2e8f0' }}
                    />
                    <Bar dataKey="score" fill="#38bdf8" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="space-y-3">
              {data.sectorLeaders.slice(0, 5).map((sector) => (
                <div key={`${sector.region}-${sector.sector}`} className="rounded-lg border border-slate-700 bg-slate-800 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-slate-50">{sector.region} {sector.sector}</p>
                      <p className="mt-1 text-xs text-slate-400">{sector.sampleSize} names · {fmtPct(sector.relative60d)} relative 60d</p>
                    </div>
                    <span className="rounded-md bg-cyan-400/15 px-2 py-1 text-sm font-bold text-cyan-200">{sector.score.toFixed(1)}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-slate-300">
                    <span>20d {fmtPct(sector.return20d)}</span>
                    <span>60d {fmtPct(sector.return60d)}</span>
                    <span>&gt;50d {sector.above50dPct}%</span>
                  </div>
                  {sector.leaders.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {sector.leaders.map((leader) => (
                        <span key={leader.ticker} className="inline-flex items-center gap-1">
                          <TickerHoverCard ticker={leader.ticker} variant="badge" snapshot={{ stage: stageText[language][leader.stage], score: leader.score, sector: sector.sector }} />
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <SignalTable
            title={copy.candidates}
            subtitle={copy.candidatesSub}
            rows={data.candidates}
            language={language}
            empty={copy.noCandidates}
            actionLabel={copy.research}
            actionTone="emerald"
            copy={copy}
          />

          <SignalTable
            title={copy.overextended}
            subtitle={copy.overextendedSub}
            rows={data.overextended.slice(0, 18)}
            language={language}
            empty="-"
            actionLabel={copy.wait}
            actionTone="amber"
            copy={copy}
            overextended
          />

          <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
            <div className="mb-4 flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-cyan-300" />
              <h3 className="text-lg font-bold text-slate-50">{copy.learn}</h3>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {data.learn.map((item) => (
                <div key={item.title} className="rounded-lg border border-slate-700 bg-slate-900 p-4">
                  <p className="font-bold text-slate-50">{language === 'zh' ? item.titleZh : item.title}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-300">{language === 'zh' ? item.bodyZh : item.body}</p>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function Metric({ label, value, tone = 'slate' }: { label: string; value: string; tone?: 'slate' | 'emerald' | 'amber' }) {
  const toneClass = tone === 'emerald' ? 'text-emerald-300' : tone === 'amber' ? 'text-amber-300' : 'text-slate-50';
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-900 p-4">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">{label}</p>
      <p className={`mt-2 text-2xl font-bold ${toneClass}`}>{value}</p>
    </div>
  );
}

function SignalTable({
  title,
  subtitle,
  rows,
  language,
  empty,
  actionLabel,
  actionTone,
  copy,
  overextended = false,
}: {
  title: string;
  subtitle: string;
  rows: RadarCandidate[];
  language: 'zh' | 'en';
  empty: string;
  actionLabel: string;
  actionTone: 'emerald' | 'amber';
  copy: Record<string, string>;
  overextended?: boolean;
}) {
  return (
    <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            {overextended ? <ShieldAlert className="h-5 w-5 text-rose-300" /> : <Search className="h-5 w-5 text-cyan-300" />}
            <h3 className="text-lg font-bold text-slate-50">{title}</h3>
          </div>
          <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
        </div>
      </div>
      {!rows.length ? (
        <div className="rounded-lg border border-slate-700 bg-slate-900 p-4 text-sm text-slate-300">{empty}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-700 bg-slate-900 text-left text-xs uppercase tracking-[0.08em] text-slate-400">
                <Header label={copy.ticker} />
                <Header label={copy.sector} />
                <Header label={copy.stage} />
                <Header label={copy.score} />
                <Header
                  label={copy.rs60}
                  tip={language === 'zh' ? '60 日相对强度：这只股票最近 60 个交易日跑赢或跑输基准多少。' : '60-day relative strength: how much the stock outperformed or underperformed its benchmark.'}
                />
                <Header
                  label={copy.volume}
                  tip={language === 'zh' ? '最近 5 日成交量除以 60 日均量。大于 1 表示近期更活跃。' : 'Recent 5-day volume divided by the 60-day baseline. Above 1 means activity increased.'}
                />
                <Header
                  label={copy.high52}
                  tip={language === 'zh' ? '离 52 周高点越近，越接近突破区；正数表示已经突破。' : 'Closer to zero means closer to a 52-week breakout. Positive means it has broken out.'}
                />
                <Header label={copy.risk} />
                <Header label={copy.why} />
                <Header label={copy.action} />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.ticker} className="border-b border-slate-700/70 align-top text-slate-200">
                  <td className="whitespace-nowrap px-4 py-4">
                    <TickerHoverCard
                      ticker={row.ticker}
                      displayTicker={row.displayTicker}
                      companyName={row.name}
                      snapshot={{
                        stage: stageText[language][row.stage],
                        score: row.score,
                        sector: row.sector,
                        reasons: (language === 'zh' ? row.reasonsZh : row.reasons).slice(0, 2),
                        risks: (language === 'zh' ? row.risksZh : row.risks).slice(0, 2),
                      }}
                    />
                    <div className="mt-1 max-w-[180px] truncate text-xs text-slate-400">{row.name}</div>
                  </td>
                  <td className="px-4 py-4">
                    <div className="font-semibold">{row.sector}</div>
                    <div className="mt-1 text-xs text-slate-400">{row.region} · {row.industry}</div>
                  </td>
                  <td className="px-4 py-4">
                    <span className={`inline-flex rounded-full border px-2 py-1 text-xs font-bold ${stageClass[row.stage]}`}>
                      {stageText[language][row.stage]}
                    </span>
                  </td>
                  <td className="px-4 py-4 font-bold text-cyan-200">{row.score.toFixed(1)}</td>
                  <td className="px-4 py-4">{fmtPct(row.relative60d)}</td>
                  <td className="px-4 py-4">{row.volumeRatio.toFixed(2)}x</td>
                  <td className="px-4 py-4">{fmtPct(row.distanceTo52wHigh)}</td>
                  <td className="min-w-[190px] px-4 py-4">
                    {(language === 'zh' ? row.risksZh : row.risks).slice(0, 2).map((risk) => (
                      <div key={risk} className="mb-1 flex items-start gap-1 text-xs text-amber-200">
                        <Flame className="mt-0.5 h-3 w-3 shrink-0" />
                        <span>{risk}</span>
                      </div>
                    ))}
                    {!row.risks.length && <span className="text-xs text-slate-500">-</span>}
                  </td>
                  <td className="min-w-[300px] px-4 py-4">
                    {(language === 'zh' ? row.reasonsZh : row.reasons).slice(0, 3).map((reason) => (
                      <div key={reason} className="mb-1 text-xs leading-5 text-slate-300">{reason}</div>
                    ))}
                  </td>
                  <td className="px-4 py-4">
                    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-bold ${
                      actionTone === 'emerald' ? 'bg-emerald-400/15 text-emerald-200' : 'bg-amber-400/15 text-amber-200'
                    }`}>
                      {actionLabel}
                      <ArrowUpRight className="h-3 w-3" />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Header({ label, tip }: { label: string; tip?: string }) {
  return (
    <th className="px-4 py-3 font-bold">
      <span className="inline-flex items-center gap-1">
        {label}
        {tip && <InfoTip content={tip} />}
      </span>
    </th>
  );
}
