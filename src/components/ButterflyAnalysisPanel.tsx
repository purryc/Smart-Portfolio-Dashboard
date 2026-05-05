import React, { useEffect, useState } from 'react';
import { AlertTriangle, Newspaper, RefreshCw, Signal, TrendingUp } from 'lucide-react';

interface MacroSignal {
  label: string;
  probability: number | null;
  change24h: number;
  trend: 'up' | 'down' | 'flat';
  question: string;
  volume: number;
  portfolioImpact: Record<string, string>;
}

interface TechnicalSignal {
  ticker: string;
  price: number | null;
  currency: string;
  rsi: number | null;
  sma20: number | null;
  sma50: number | null;
  macd: number | null;
  trend: string;
}

interface NewsItem {
  source: string;
  title: string;
  link: string;
  publishedAt: string;
}

interface ButterflyAnalysis {
  generatedAt: string;
  signals: MacroSignal[];
  technicals: TechnicalSignal[];
  news: NewsItem[];
  chain?: string[];
  recommendations?: string[];
}

const money = (value: number, currency = 'CAD') => new Intl.NumberFormat('en-CA', {
  style: 'currency',
  currency,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(value);

const impactClass = (value: string) => {
  if (value === 'positive') return 'bg-emerald-100 text-emerald-700';
  if (value === 'negative') return 'bg-rose-100 text-rose-700';
  return 'bg-slate-100 text-slate-600';
};

export default function ButterflyAnalysisPanel() {
  const [analysis, setAnalysis] = useState<ButterflyAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const fetchAnalysis = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/analysis/overview?refresh=${Date.now()}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to fetch analysis.');
      setAnalysis(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch analysis.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAnalysis();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-indigo-100 p-3 text-indigo-700">
            <Signal className="h-6 w-6" />
          </div>
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.24em] text-indigo-700">Butterfly Effect</p>
            <h2 className="text-xl font-bold text-slate-950">Macro to Portfolio Analysis</h2>
            <p className="text-sm text-slate-500">Polymarket signals, Yahoo technicals, economic news, and portfolio notes.</p>
          </div>
        </div>
        <button onClick={() => void fetchAnalysis()} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-400">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {((analysis?.chain || analysis?.recommendations) || []).map((item, index) => (
          <div key={index} className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Recommendation
            </div>
            <p className="text-sm leading-6 text-slate-600">{item}</p>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.2fr_1fr]">
        <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-6 py-5">
            <h3 className="text-lg font-semibold text-slate-950">Polymarket Macro Signals</h3>
            <p className="mt-1 text-sm text-slate-500">Six early-warning signals mapped to your ETF holdings.</p>
          </div>
          <div className="divide-y divide-slate-100">
            {(analysis?.signals || []).map((signal) => (
              <div key={signal.label} className="px-6 py-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-semibold text-slate-950">{signal.label}</p>
                    <p className="mt-1 text-sm text-slate-500">{signal.question}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-bold text-slate-950">{signal.probability === null ? '-' : `${signal.probability}%`}</p>
                    <p className={`text-xs font-semibold ${signal.trend === 'up' ? 'text-rose-600' : signal.trend === 'down' ? 'text-emerald-600' : 'text-slate-400'}`}>
                      {signal.trend === 'up' ? '↑' : signal.trend === 'down' ? '↓' : '→'} {signal.change24h >= 0 ? '+' : ''}{signal.change24h}% 24h
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {Object.entries(signal.portfolioImpact).map(([ticker, impact]) => (
                    <span key={ticker} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${impactClass(impact)}`}>{ticker}: {impact}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-6 py-5">
            <h3 className="text-lg font-semibold text-slate-950">Technical Snapshot</h3>
            <p className="mt-1 text-sm text-slate-500">RSI, MACD, and moving-average context from Yahoo chart data.</p>
          </div>
          <div className="divide-y divide-slate-100">
            {(analysis?.technicals || []).map((item) => (
              <div key={item.ticker} className="px-6 py-4">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-slate-950">{item.ticker}</div>
                  <div className="text-sm font-semibold text-slate-700">{item.price ? money(item.price, item.currency) : '-'}</div>
                </div>
                <div className="mt-3 grid grid-cols-4 gap-2 text-xs">
                  <div className="rounded-xl bg-slate-50 p-2"><span className="text-slate-400">RSI</span><p className="font-semibold text-slate-900">{item.rsi ?? '-'}</p></div>
                  <div className="rounded-xl bg-slate-50 p-2"><span className="text-slate-400">MACD</span><p className="font-semibold text-slate-900">{item.macd ?? '-'}</p></div>
                  <div className="rounded-xl bg-slate-50 p-2"><span className="text-slate-400">SMA20</span><p className="font-semibold text-slate-900">{item.sma20 ?? '-'}</p></div>
                  <div className="rounded-xl bg-slate-50 p-2"><span className="text-slate-400">Trend</span><p className="font-semibold text-slate-900">{item.trend}</p></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-5">
          <div className="flex items-center gap-2">
            <Newspaper className="h-5 w-5 text-slate-600" />
            <h3 className="text-lg font-semibold text-slate-950">Economic News</h3>
          </div>
          <p className="mt-1 text-sm text-slate-500">Canada and US economic headlines for daily/weekly notes.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 p-6 md:grid-cols-2">
          {(analysis?.news || []).map((item) => (
            <a key={`${item.source}-${item.title}`} href={item.link} target="_blank" rel="noreferrer" className="rounded-2xl border border-slate-200 bg-slate-50 p-4 transition hover:border-slate-300 hover:bg-white">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{item.source}</p>
              <p className="mt-2 text-sm font-semibold leading-6 text-slate-900">{item.title}</p>
              <p className="mt-2 text-xs text-slate-500">{item.publishedAt}</p>
            </a>
          ))}
          {!loading && !analysis?.news?.length && <div className="text-sm text-slate-500">No news feed items returned.</div>}
        </div>
      </div>
    </div>
  );
}
