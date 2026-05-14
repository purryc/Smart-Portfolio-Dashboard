import React, { useRef, useState } from 'react';
import { ExternalLink, Loader2, Search, Sparkles } from 'lucide-react';
import { useLanguage } from '../i18n';

interface TickerProfile {
  ticker: string;
  displayTicker: string;
  companyName: string;
  exchange: string;
  region: 'US' | 'CA' | 'Unknown';
  sector: string;
  industry: string;
  summary: string;
  website: string | null;
  searchUrl: string;
  source: string;
  dataQuality: 'profile' | 'partial' | 'fallback';
}

interface TickerSnapshot {
  stage?: string;
  score?: number;
  sector?: string;
  reasons?: string[];
  risks?: string[];
}

type TickerVariant = 'inline' | 'table' | 'badge' | 'compact';

const profileCache = new Map<string, TickerProfile>();

const fallbackSearchUrl = (ticker: string) => (
  `https://www.google.com/search?q=${encodeURIComponent(`${ticker} stock company profile`)}`
);

const openExternal = async (url: string) => {
  if (window.dividendDashboard?.openExternal) {
    const result = await window.dividendDashboard.openExternal(url);
    if (result?.ok) return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
};

const triggerClass = (variant: TickerVariant) => {
  if (variant === 'badge') {
    return 'inline-flex items-center gap-1 rounded-md border border-slate-600 bg-slate-900 px-2 py-1 text-xs font-bold text-slate-100 underline decoration-cyan-400/30 underline-offset-4 transition hover:border-cyan-400/50 hover:text-cyan-200';
  }
  if (variant === 'compact') {
    return 'inline-flex items-center gap-1 rounded text-left text-xs font-bold text-slate-50 underline decoration-cyan-400/30 underline-offset-4 transition hover:text-cyan-200';
  }
  if (variant === 'table') {
    return 'inline-flex items-center gap-1 rounded-md text-left font-extrabold text-slate-50 underline decoration-cyan-400/40 underline-offset-4 transition hover:text-cyan-200';
  }
  return 'inline-flex items-center gap-1 rounded-md text-left font-bold text-slate-50 underline decoration-cyan-400/40 underline-offset-4 transition hover:text-cyan-200';
};

export default function TickerHoverCard({
  ticker,
  displayTicker,
  companyName,
  snapshot,
  className = '',
  variant = 'inline',
}: {
  ticker: string;
  displayTicker?: string;
  companyName?: string;
  snapshot?: TickerSnapshot;
  className?: string;
  variant?: TickerVariant;
}) {
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState<TickerProfile | null>(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const timer = useRef<number | null>(null);
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const normalized = ticker.toUpperCase();
  const label = displayTicker || normalized;

  const copy = language === 'zh'
    ? {
      loading: '正在读取公司资料...',
      unknown: '资料不足',
      source: '来源',
      search: '网页搜索',
      stage: '雷达阶段',
      score: '信号分',
      why: '为什么出现',
      risk: '风险提示',
      fallback: '本地资料不足，可以点击打开网页搜索继续查。',
      click: '点击打开网页搜索',
      sector: '板块',
      industry: '行业',
    }
    : {
      loading: 'Loading company profile...',
      unknown: 'Limited profile',
      source: 'Source',
      search: 'Web search',
      stage: 'Radar stage',
      score: 'Score',
      why: 'Why flagged',
      risk: 'Risk notes',
      fallback: 'Local profile is limited. Open web search to research further.',
      click: 'Click to search the web',
      sector: 'Sector',
      industry: 'Industry',
    };

  const loadProfile = async () => {
    if (profile || loading) return;
    const cached = profileCache.get(normalized);
    if (cached) {
      setProfile(cached);
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`/api/ticker/profile?ticker=${encodeURIComponent(normalized)}`);
      const payload = await response.json();
      if (response.ok) {
        profileCache.set(normalized, payload);
        setProfile(payload);
      }
    } catch {
      // The fallback card still gives a safe search path.
    } finally {
      setLoading(false);
    }
  };

  const show = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (rect) {
        setPosition({
          top: Math.min(rect.bottom + 8, window.innerHeight - 28),
          left: Math.min(Math.max(12, rect.left), window.innerWidth - 380 - 12),
        });
      }
      setOpen(true);
      void loadProfile();
    }, 180);
  };

  const hide = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), 180);
  };

  const activeProfile = profile || {
    ticker: normalized,
    displayTicker: label,
    companyName: companyName || label,
    exchange: '',
    region: 'Unknown' as const,
    sector: snapshot?.sector || copy.unknown,
    industry: copy.unknown,
    summary: copy.fallback,
    website: null,
    searchUrl: fallbackSearchUrl(label),
    source: 'fallback',
    dataQuality: 'fallback' as const,
  };

  const reasons = snapshot?.reasons?.filter(Boolean).slice(0, 2) || [];
  const risks = snapshot?.risks?.filter(Boolean).slice(0, 2) || [];

  return (
    <span className={`relative inline-flex ${className}`} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      <button
        ref={anchorRef}
        type="button"
        draggable={false}
        onClick={(event) => {
          event.stopPropagation();
          void openExternal(activeProfile.searchUrl);
        }}
        className={triggerClass(variant)}
        title={copy.click}
      >
        <span>{label}</span>
        <ExternalLink className={variant === 'compact' ? 'h-2.5 w-2.5 text-cyan-300' : 'h-3 w-3 text-cyan-300'} />
      </button>

      {open && (
        <div
          className="fixed z-50 w-[360px] rounded-lg border border-slate-600 bg-slate-950 p-4 text-left shadow-2xl shadow-slate-950/70"
          style={{ top: position.top, left: position.left }}
        >
          {loading && !profile ? (
            <div className="flex items-center gap-2 text-sm text-slate-300">
              <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
              {copy.loading}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-base font-bold text-slate-50">{activeProfile.companyName || label}</p>
                  <p className="mt-1 text-xs text-slate-400">
                    {activeProfile.displayTicker || label}
                    {activeProfile.exchange ? ` / ${activeProfile.exchange}` : ''}
                    {activeProfile.region !== 'Unknown' ? ` / ${activeProfile.region}` : ''}
                  </p>
                </div>
                <span className="rounded-md bg-cyan-400/15 px-2 py-1 text-xs font-bold text-cyan-200">
                  {activeProfile.dataQuality}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-md border border-slate-700 bg-slate-900 p-2">
                  <p className="text-slate-500">{copy.sector}</p>
                  <p className="mt-1 font-semibold text-slate-200">{activeProfile.sector}</p>
                </div>
                <div className="rounded-md border border-slate-700 bg-slate-900 p-2">
                  <p className="text-slate-500">{copy.industry}</p>
                  <p className="mt-1 font-semibold text-slate-200">{activeProfile.industry}</p>
                </div>
              </div>

              <p className="max-h-28 overflow-y-auto text-sm leading-5 text-slate-300">{activeProfile.summary}</p>

              {(snapshot?.stage || typeof snapshot?.score === 'number') && (
                <div className="rounded-md border border-cyan-400/20 bg-cyan-400/10 p-2 text-xs text-cyan-100">
                  <div className="flex items-center gap-2 font-bold">
                    <Sparkles className="h-3.5 w-3.5" />
                    {copy.stage}: {snapshot?.stage || '-'}
                    {typeof snapshot?.score === 'number' ? ` / ${copy.score}: ${snapshot.score.toFixed(1)}` : ''}
                  </div>
                </div>
              )}

              {reasons.length > 0 && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.1em] text-slate-500">{copy.why}</p>
                  {reasons.map((reason) => (
                    <p key={reason} className="mt-1 text-xs leading-5 text-slate-300">{reason}</p>
                  ))}
                </div>
              )}

              {risks.length > 0 && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.1em] text-amber-400">{copy.risk}</p>
                  {risks.map((risk) => (
                    <p key={risk} className="mt-1 text-xs leading-5 text-amber-100">{risk}</p>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-slate-700 pt-3 text-xs">
                <span className="truncate text-slate-500">{copy.source}: {activeProfile.source}</span>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    void openExternal(activeProfile.searchUrl);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-600 px-2 py-1 font-semibold text-slate-200 transition hover:bg-slate-800"
                >
                  <Search className="h-3 w-3" />
                  {copy.search}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </span>
  );
}
