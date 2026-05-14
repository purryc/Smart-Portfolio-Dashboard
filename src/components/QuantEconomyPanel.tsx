import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BrainCircuit,
  Database,
  Gauge,
  GitBranch,
  Layers,
  Radar,
  RefreshCw,
  ShieldCheck,
  Sigma,
  Target,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import InfoTip from './InfoTip';
import TickerHoverCard from './TickerHoverCard';
import { useLanguage } from '../i18n';

interface FactorDefinition {
  name: string;
  expression: string;
  category: 'macro' | 'momentum' | 'value' | 'quality' | 'technical';
  frequency: string;
  lookback: number;
  description: string;
  enabled: boolean;
}

interface Insight {
  id: string;
  ticker: string;
  direction: 'up' | 'down' | 'flat';
  period: string;
  magnitude: number;
  confidence: number;
  source_model: string;
  expiry: string;
}

interface RebalanceItem {
  ticker: string;
  current_pct: number;
  target_pct: number;
  drift_pct: number;
  action: 'buy' | 'sell' | 'hold';
}

interface MacroSignal {
  id: string;
  signal_type: string;
  probability: number;
  trend: 'up' | 'down' | 'flat';
  source: string;
  data?: { question?: string; label?: string; volume?: number };
}

interface MarketRadarCandidate {
  ticker: string;
  displayTicker: string;
  sector: string;
  stage: 'early_watch' | 'breakout_confirmed' | 'pullback_in_leader' | 'overextended' | 'data_insufficient';
  score: number;
  relative60d: number;
  volumeRatio: number;
  reasons: string[];
  reasonsZh: string[];
}

interface QuantData {
  factors: FactorDefinition[];
  insights: Insight[];
  rebalance: RebalanceItem[];
  macro: MacroSignal[];
  generatedAt: string;
}

const pct = (value: number, digits = 1) => `${(Number(value || 0) * 100).toFixed(digits)}%`;
const signedPct = (value: number) => `${value >= 0 ? '+' : ''}${pct(value)}`;
const labelize = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());

const sourceLabel: Record<string, string> = {
  legacy_matrix: 'BFI Matrix',
  macro_regression: 'Macro Regression',
  momentum: 'Momentum',
};

const sourceTone: Record<string, string> = {
  legacy_matrix: 'border-sky-400/30 bg-sky-400/10 text-sky-200',
  macro_regression: 'border-violet-400/30 bg-violet-400/10 text-violet-200',
  momentum: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200',
};

export default function QuantEconomyPanel() {
  const { t, language } = useLanguage();
  const [data, setData] = useState<QuantData | null>(null);
  const [radarCandidates, setRadarCandidates] = useState<MarketRadarCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [factorResponse, insightResponse, rebalanceResponse, macroResponse] = await Promise.all([
        fetch('/api/v2/factors'),
        fetch('/api/v2/insights'),
        fetch('/api/v2/allocation/rebalance'),
        fetch('/api/macro/signals'),
      ]);
      const [factorData, insightData, rebalanceData, macroData] = await Promise.all([
        factorResponse.json(),
        insightResponse.json(),
        rebalanceResponse.json(),
        macroResponse.json(),
      ]);
      if (!factorResponse.ok) throw new Error(factorData.error || 'Failed to load factor library.');
      if (!insightResponse.ok) throw new Error(insightData.error || 'Failed to load insights.');
      if (!rebalanceResponse.ok) throw new Error(rebalanceData.error || 'Failed to load rebalance plan.');
      if (!macroResponse.ok) throw new Error(macroData.error || 'Failed to load macro signals.');
      setData({
        factors: Array.isArray(factorData.factors) ? factorData.factors : [],
        insights: Array.isArray(insightData.insights) ? insightData.insights : [],
        rebalance: Array.isArray(rebalanceData.rebalance) ? rebalanceData.rebalance : [],
        macro: Array.isArray(macroData.signals) ? macroData.signals : [],
        generatedAt: insightData.generatedAt || factorData.generatedAt || new Date().toISOString(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quant economy data.');
    } finally {
      setLoading(false);
    }
  };

  const loadRadar = async () => {
    try {
      const response = await fetch('/api/market/radar');
      const payload = await response.json();
      if (!response.ok) return;
      setRadarCandidates(Array.isArray(payload.candidates) ? payload.candidates.slice(0, 5) : []);
    } catch {
      setRadarCandidates([]);
    }
  };

  useEffect(() => {
    void load();
    void loadRadar();
  }, []);

  const summary = useMemo(() => {
    const factors = data?.factors || [];
    const insights = data?.insights || [];
    const rebalance = data?.rebalance || [];
    const macro = data?.macro || [];
    const activeFactors = factors.filter((factor) => factor.enabled);
    const categoryCounts = activeFactors.reduce<Record<string, number>>((acc, factor) => {
      acc[factor.category] = (acc[factor.category] || 0) + 1;
      return acc;
    }, {});
    const modelCounts = insights.reduce<Record<string, number>>((acc, insight) => {
      acc[insight.source_model] = (acc[insight.source_model] || 0) + 1;
      return acc;
    }, {});
    const directional = insights.filter((insight) => insight.direction !== 'flat');
    const actionable = rebalance.filter((item) => item.action !== 'hold');
    const marketSignals = macro
      .filter((signal) => signal.source !== 'manual-default')
      .sort((a, b) => Math.abs(b.probability - 0.5) - Math.abs(a.probability - 0.5));
    return { activeFactors, categoryCounts, modelCounts, directional, actionable, marketSignals };
  }, [data]);

  const topInsights = useMemo(
    () => (data?.insights || [])
      .filter((insight) => insight.direction !== 'flat')
      .sort((a, b) => Math.abs(b.magnitude) * b.confidence - Math.abs(a.magnitude) * a.confidence)
      .slice(0, 10),
    [data],
  );

  const topRebalance = useMemo(
    () => (data?.rebalance || [])
      .slice()
      .sort((a, b) => Math.abs(b.drift_pct) - Math.abs(a.drift_pct))
      .slice(0, 8),
    [data],
  );

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800">
        <div className="flex items-center gap-3 text-slate-300">
          <RefreshCw className="h-5 w-5 animate-spin" />
          {language === 'zh' ? '正在加载量化经济引擎...' : 'Loading quant economy engine...'}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-4 text-rose-100">
        <div className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-5 w-5" />{error}</div>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-cyan-400/10 p-2 text-cyan-300"><BrainCircuit className="h-6 w-6" /></div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-slate-50">{t('quantTitle')}</h2>
                  <InfoTip
                    title={language === 'zh' ? '量化经济是什么？' : 'What is Quant Economy?'}
                    content={language === 'zh' ? '它把宏观信号、价格动量、估值/收益因子和你的当前持仓放进同一条流水线，输出“哪些资产更值得加、哪些需要减”的信号。先把它当成辅助仪表，不是自动交易按钮。' : 'It combines macro signals, momentum, value/income factors, and current holdings into one pipeline that suggests what deserves more or less weight.'}
                  />
                </div>
                <p className="mt-1 text-sm text-slate-400">{t('generated')} {new Date(data.generatedAt).toLocaleString()}</p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            <RefreshCw className="h-4 w-4" />
            {t('refresh')}
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric icon={Sigma} label={t('activeFactors')} value={String(summary.activeFactors.length)} detail={`${summary.categoryCounts.macro || 0} macro, ${summary.categoryCounts.momentum || 0} momentum`} tip={language === 'zh' ? '因子就是一个可计算的观察角度，比如动量、分红率、宏观敏感度。多个因子合在一起，比凭感觉看单个指标稳。' : 'A factor is a measurable lens such as momentum, dividend yield, or macro sensitivity.'} />
          <Metric icon={BrainCircuit} label={t('insightObjects')} value={String(data.insights.length)} detail={`${summary.directional.length} directional signals`} tip={language === 'zh' ? 'Insight 是模型输出的“方向 + 强度 + 置信度”。它不是命令，而是给组合构建器参考的信号。' : 'An Insight is model output: direction, magnitude, and confidence. It is a signal, not an order.'} />
          <Metric icon={ShieldCheck} label={t('tradeDiffs')} value={String(summary.actionable.length)} detail={language === 'zh' ? '目标配置减当前配置' : 'Target minus current allocation'} tip={language === 'zh' ? '调仓差额告诉你离目标配置差多少。正数通常代表要加，负数通常代表要减。' : 'Trade diff shows how far current weight is from target weight.'} />
          <Metric icon={Database} label={t('marketSignals')} value={String(summary.marketSignals.length)} detail={language === 'zh' ? '预测市场输入' : 'Prediction-market inputs'} tip={language === 'zh' ? '宏观信号来自预测市场或手动默认值，用来估计当前市场环境，比如增长、通胀、风险偏好。' : 'Macro signals come from prediction markets or manual defaults and estimate the current regime.'} />
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-4">
        <div className="rounded-lg border border-slate-700 bg-slate-800 p-5 xl:col-span-4">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-cyan-400/10 p-2 text-cyan-300"><Radar className="h-5 w-5" /></div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold text-slate-50">{language === 'zh' ? '市场异动雷达 Top 5' : 'Market Radar Top 5'}</h3>
                  <InfoTip
                    title={language === 'zh' ? '为什么放在量化助手里？' : 'Why here?'}
                    content={language === 'zh' ? '量化助手先给你研究线索：强板块、相对强度、放量和突破。这里不是买入建议，只是提醒你“值得打开研究”。' : 'Quant Coach starts with research leads: strong sectors, relative strength, volume, and breakouts. These are not buy orders.'}
                  />
                </div>
                <p className="mt-1 text-sm text-slate-400">{language === 'zh' ? '偏早期观察风格，帮助你学习哪些信号可能出现在“起飞”前。' : 'Early-watch style signals for learning what can appear before major moves.'}</p>
              </div>
            </div>
          </div>
          {radarCandidates.length ? (
            <div className="grid gap-3 lg:grid-cols-5">
              {radarCandidates.map((item) => (
                <div key={item.ticker} className="rounded-lg border border-slate-700 bg-slate-900 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <TickerHoverCard
                        ticker={item.ticker}
                        displayTicker={item.displayTicker || item.ticker}
                        snapshot={{
                          stage: item.stage,
                          score: item.score,
                          sector: item.sector,
                          reasons: (language === 'zh' ? item.reasonsZh : item.reasons).slice(0, 2),
                        }}
                      />
                      <p className="mt-1 text-xs text-slate-400">{item.sector}</p>
                    </div>
                    <span className="rounded-md bg-cyan-400/15 px-2 py-1 text-xs font-bold text-cyan-200">{item.score.toFixed(1)}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-300">
                    <span>RS {item.relative60d > 0 ? '+' : ''}{item.relative60d.toFixed(1)}%</span>
                    <span>Vol {item.volumeRatio.toFixed(2)}x</span>
                  </div>
                  <p className="mt-3 line-clamp-3 text-xs leading-5 text-slate-400">
                    {(language === 'zh' ? item.reasonsZh : item.reasons)?.[0] || (language === 'zh' ? '等待更多确认。' : 'Waiting for more confirmation.')}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-700 bg-slate-900 p-4 text-sm text-slate-400">
              {language === 'zh' ? '雷达暂时没有早期候选，或者还在首次扫描中。' : 'No early radar candidates yet, or the first scan is still warming up.'}
            </div>
          )}
        </div>

        <ArchitectureCard
          icon={Sigma}
          title="Qlib Layer"
          value={`${summary.activeFactors.length} factors`}
          body={language === 'zh' ? '负责把动量、分红、宏观等指标变成可排序的因子。截面排序就是在同一批 ETF 里比较谁更强。' : 'Expression factors, cross-sectional rank normalization, and separated live-safe inference inputs.'}
        />
        <ArchitectureCard
          icon={BrainCircuit}
          title="Lean Layer"
          value={`${Object.keys(summary.modelCounts).length} alpha models`}
          body={language === 'zh' ? '负责把模型判断包装成 Insight：代码、方向、强度、置信度、有效期。' : 'Typed insights carry ticker, direction, magnitude, confidence, period, source model, and expiry.'}
        />
        <ArchitectureCard
          icon={Target}
          title="vn.py Layer"
          value={`${data.rebalance.length} target diffs`}
          body={language === 'zh' ? '负责把目标配置转换成 buy/sell/hold 差额，不直接下单。' : 'Portfolio targets are converted into buy, sell, and hold deltas instead of scattered signal orders.'}
        />
        <ArchitectureCard
          icon={GitBranch}
          title="Backtrader Layer"
          value="slice loop"
          body={language === 'zh' ? '负责把宏观、因子、Insight、组合构建、风险控制串成每日流程。' : 'Macro data, factors, insights, construction, risk, and execution run as one daily event pipeline.'}
        />
      </section>

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <Panel title={t('currentAlphaStack')} icon={Layers} tip={language === 'zh' ? 'Alpha 是模型认为可能跑赢的来源。这里展示当前有哪些模型在发信号，以及它们发了多少个。' : 'Alpha is a possible source of outperformance. This shows which models emitted signals.'}>
          <div className="grid gap-3 md:grid-cols-3">
            {Object.entries(summary.modelCounts).map(([model, count]) => (
              <div key={model} className={`rounded-lg border p-4 ${sourceTone[model] || 'border-slate-600 bg-slate-900 text-slate-200'}`}>
                <p className="text-sm font-bold">{sourceLabel[model] || labelize(model)}</p>
                <p className="mt-2 text-2xl font-bold">{count}</p>
                <p className="mt-1 text-xs opacity-80">{language === 'zh' ? '个 Insight' : 'insights emitted'}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 overflow-hidden rounded-lg border border-slate-700">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-900 text-xs uppercase tracking-[0.12em] text-slate-500">
                <tr>
                  <th className="px-3 py-3">{t('ticker')}</th>
                  <th className="px-3 py-3">{t('model')}</th>
                  <th className="px-3 py-3">{t('direction')}</th>
                  <th className="px-3 py-3">{t('magnitude')}</th>
                  <th className="px-3 py-3">{t('confidence')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700">
                {topInsights.map((insight) => (
                  <tr key={insight.id} className="bg-slate-800/70">
                    <td className="px-3 py-3">
                      <TickerHoverCard
                        ticker={insight.ticker}
                        variant="table"
                        snapshot={{
                          stage: sourceLabel[insight.source_model] || labelize(insight.source_model),
                          score: Math.abs(insight.magnitude) * insight.confidence * 100,
                          reasons: [
                            language === 'zh'
                              ? `${sourceLabel[insight.source_model] || labelize(insight.source_model)} 给出 ${insight.direction} 信号，置信度 ${pct(insight.confidence, 0)}。`
                              : `${sourceLabel[insight.source_model] || labelize(insight.source_model)} emitted a ${insight.direction} signal with ${pct(insight.confidence, 0)} confidence.`,
                          ],
                        }}
                      />
                    </td>
                    <td className="px-3 py-3 text-slate-300">{sourceLabel[insight.source_model] || labelize(insight.source_model)}</td>
                    <td className="px-3 py-3">
                      <DirectionBadge direction={insight.direction} />
                    </td>
                    <td className="px-3 py-3 text-slate-300">{signedPct(insight.magnitude)}</td>
                    <td className="px-3 py-3 text-slate-300">{pct(insight.confidence, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title={t('macroRegimeInputs')} icon={Gauge} tip={language === 'zh' ? 'Regime 可以理解为“市场天气”：高通胀、降息、风险偏好上升等。它会影响同一个 ETF 在不同环境里的吸引力。' : 'A regime is market weather: inflation, rate cuts, risk-on/risk-off, and similar conditions.'}>
          <div className="space-y-3">
            {summary.marketSignals.slice(0, 7).map((signal) => (
              <div key={signal.id} className="rounded-lg border border-slate-700 bg-slate-900 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-100">{signal.data?.label || labelize(signal.signal_type)}</p>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-500">{signal.data?.question || labelize(signal.signal_type)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-bold text-slate-50">{pct(signal.probability, 0)}</p>
                    <p className={`text-xs capitalize ${signal.trend === 'up' ? 'text-emerald-300' : signal.trend === 'down' ? 'text-rose-300' : 'text-slate-400'}`}>{signal.trend}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </section>

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Panel title={t('factorLibrary')} icon={Sigma} tip={language === 'zh' ? '因子库是模型可用的指标清单。enabled 的因子会进入当前计算。' : 'The factor library lists metrics available to the model. Enabled factors are used in the current run.'}>
          <div className="grid gap-2 sm:grid-cols-2">
            {data.factors.map((factor) => (
              <div key={factor.name} className="rounded-lg border border-slate-700 bg-slate-900 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-100">{factor.name}</p>
                    <p className="mt-1 text-xs text-slate-500">{factor.expression}</p>
                  </div>
                  <span className="rounded-md border border-slate-600 px-2 py-1 text-xs capitalize text-slate-300">{factor.category}</span>
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title={t('targetExecutionDiffs')} icon={Target} tip={language === 'zh' ? '这里不是订单，而是目标权重和当前权重之间的差。它帮助你判断哪里偏离较大。' : 'These are not orders. They are target-vs-current weight differences.'}>
          <div className="space-y-2">
            {topRebalance.map((item) => (
              <div key={item.ticker} className="grid grid-cols-[96px_1fr_80px] items-center gap-3 rounded-lg border border-slate-700 bg-slate-900 p-3">
                <div>
                  <TickerHoverCard
                    ticker={item.ticker}
                    variant="table"
                    snapshot={{
                      stage: item.action.toUpperCase(),
                      score: Math.abs(item.drift_pct),
                      reasons: [
                        language === 'zh'
                          ? `当前 ${item.current_pct.toFixed(1)}%，目标 ${item.target_pct.toFixed(1)}%，偏离 ${item.drift_pct.toFixed(2)}%。`
                          : `Current ${item.current_pct.toFixed(1)}%, target ${item.target_pct.toFixed(1)}%, drift ${item.drift_pct.toFixed(2)}%.`,
                      ],
                    }}
                  />
                  <ActionBadge action={item.action} />
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-700">
                  <div
                    className={`h-full rounded-full ${item.action === 'sell' ? 'bg-rose-400' : item.action === 'buy' ? 'bg-emerald-400' : 'bg-slate-500'}`}
                    style={{ width: `${Math.min(100, Math.max(4, Math.abs(item.drift_pct) * 6))}%` }}
                  />
                </div>
                <p className="text-right text-sm font-bold text-slate-200">{item.drift_pct.toFixed(2)}%</p>
              </div>
            ))}
          </div>
        </Panel>
      </section>
    </div>
  );
}

function Metric({ icon: Icon, label, value, detail, tip }: { icon: LucideIcon; label: string; value: string; detail: string; tip?: string }) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-900 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-1">
            <p className="text-sm text-slate-400">{label}</p>
            {tip && <InfoTip content={tip} placement="top" />}
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-50">{value}</p>
        </div>
        <div className="rounded-lg bg-cyan-400/10 p-2 text-cyan-300"><Icon className="h-5 w-5" /></div>
      </div>
      <p className="mt-2 text-sm text-slate-500">{detail}</p>
    </div>
  );
}

function ArchitectureCard({ icon: Icon, title, value, body }: { icon: LucideIcon; title: string; value: string; body: string }) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-800 p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="rounded-lg bg-slate-900 p-2 text-cyan-300"><Icon className="h-5 w-5" /></div>
        <p className="text-sm font-bold text-cyan-200">{value}</p>
      </div>
      <h3 className="mt-4 font-bold text-slate-50">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-slate-400">{body}</p>
    </div>
  );
}

function Panel({ title, icon: Icon, children, tip }: { title: string; icon: LucideIcon; children: React.ReactNode; tip?: string }) {
  return (
    <section className="rounded-lg border border-slate-700 bg-slate-800 p-5">
      <div className="mb-4 flex items-center gap-3">
        <div className="rounded-lg bg-cyan-400/10 p-2 text-cyan-300"><Icon className="h-5 w-5" /></div>
        <h3 className="text-lg font-bold text-slate-50">{title}</h3>
        {tip && <InfoTip content={tip} placement="top" />}
      </div>
      {children}
    </section>
  );
}

function DirectionBadge({ direction }: { direction: Insight['direction'] }) {
  const className = direction === 'up'
    ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
    : 'border-rose-400/30 bg-rose-400/10 text-rose-200';
  const Icon = direction === 'up' ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-bold uppercase ${className}`}>
      <Icon className="h-3.5 w-3.5" />
      {direction}
    </span>
  );
}

function ActionBadge({ action }: { action: RebalanceItem['action'] }) {
  const className = action === 'buy'
    ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
    : action === 'sell'
      ? 'border-rose-400/30 bg-rose-400/10 text-rose-200'
      : 'border-slate-600 bg-slate-800 text-slate-400';
  return <span className={`mt-1 inline-flex rounded-md border px-2 py-0.5 text-xs font-bold uppercase ${className}`}>{action}</span>;
}
