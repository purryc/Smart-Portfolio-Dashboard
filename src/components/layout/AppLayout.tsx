import React, { ReactNode, useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, Signal } from 'lucide-react';
import Sidebar from './Sidebar';
import type { ViewMode } from './types';
import { VIEW_LABELS } from './types';

interface AppLayoutProps {
  activeView: ViewMode;
  exchangeRate: number;
  isFetchingRate: boolean;
  v2Preview: boolean;
  onExchangeRateChange: (value: number) => void;
  onNavigate: (view: ViewMode) => void;
  onToggleV2Preview: () => void;
  children: ReactNode;
}

export default function AppLayout({
  activeView,
  exchangeRate,
  isFetchingRate,
  v2Preview,
  onExchangeRateChange,
  onNavigate,
  onToggleV2Preview,
  children,
}: AppLayoutProps) {
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 1024);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 1024) setCollapsed(true);
    };
    window.addEventListener('resize', onResize);
    onResize();
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return (
    <div className="min-h-screen bg-slate-900 text-slate-200">
      <Sidebar activeView={activeView} collapsed={collapsed} onCollapsedChange={setCollapsed} onNavigate={onNavigate} />
      <div className={`min-h-screen transition-[padding] duration-200 ${collapsed ? 'pl-[76px]' : 'pl-[288px]'}`}>
        <header className="sticky top-0 z-20 border-b border-slate-700 bg-slate-900/85 backdrop-blur">
          <div className="flex min-h-16 flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between lg:px-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-sky-300">Investment Income</p>
              <h1 className="mt-1 text-xl font-bold text-slate-50">{VIEW_LABELS[activeView]}</h1>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">USD to CAD</p>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="0.0001"
                      min="0"
                      value={exchangeRate}
                      onChange={(event) => onExchangeRateChange(Number(event.target.value) || 0)}
                      className="w-24 border-none bg-transparent text-sm font-semibold text-slate-50 outline-none"
                    />
                    <span className="text-xs text-slate-500">rate</span>
                  </div>
                </div>
                {isFetchingRate ? <RefreshCw className="h-4 w-4 animate-spin text-slate-400" /> : <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
              </div>
              <button
                type="button"
                onClick={onToggleV2Preview}
                className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition ${
                  v2Preview ? 'border-sky-400/50 bg-sky-400/15 text-sky-200' : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Signal className="h-4 w-4" />
                Engine V2 {v2Preview ? 'On' : 'Off'}
              </button>
            </div>
          </div>
        </header>
        <main className="dashboard-dark p-4 lg:p-6">
          <div className="mx-auto max-w-[1500px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
