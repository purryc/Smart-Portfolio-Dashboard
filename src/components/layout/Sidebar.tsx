import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Home,
  LineChart,
  PieChart,
  BrainCircuit,
  Radar,
  Settings,
  Signal,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ViewMode } from './types';
import { useLanguage } from '../../i18n';

type NavGroup = {
  id: 'analysis' | 'portfolio' | 'settings';
  label: string;
  icon: LucideIcon;
  items: Array<{ view: ViewMode; label: string; description: string; icon: LucideIcon }>;
};

interface SidebarProps {
  activeView: ViewMode;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  onNavigate: (view: ViewMode) => void;
}

export default function Sidebar({ activeView, collapsed, onCollapsedChange, onNavigate }: SidebarProps) {
  const { t } = useLanguage();
  const groups = useMemo<NavGroup[]>(() => [
    {
      id: 'analysis',
      label: t('analysis'),
      icon: LineChart,
      items: [
        { view: 'market-radar', label: t('marketRadar'), description: '板块走强与个股早期异动', icon: Radar },
        { view: 'quant', label: t('quantEconomy'), description: '因子、Insight、风险与调仓流水线', icon: BrainCircuit },
        { view: 'bfi', label: t('bfiScores'), description: 'Butterfly 因子影响评分', icon: Signal },
        { view: 'macro', label: t('macroSignals'), description: '预测市场与宏观信号', icon: BarChart3 },
        { view: 'cc-nav', label: t('navAnalysis'), description: 'ETF 真实收益与 NAV 损耗', icon: TrendingDown },
        { view: 'windows', label: t('dividendWindows'), description: '除息日与买入窗口', icon: CalendarDays },
        { view: 'spending', label: t('spending'), description: '收入、支出、账户来源', icon: PieChart },
      ],
    },
    {
      id: 'portfolio',
      label: t('portfolio'),
      icon: Wallet,
      items: [
        { view: 'wealthsimple', label: t('holdings'), description: 'Wealthsimple 持仓', icon: Wallet },
        { view: 'allocation', label: t('allocation'), description: '目标配置与再平衡', icon: Gauge },
        { view: 'schedules', label: t('tradePlans'), description: '计划交易', icon: CalendarDays },
      ],
    },
    {
      id: 'settings',
      label: t('settings'),
      icon: Settings,
      items: [
        { view: 'settings', label: t('settings'), description: '导入、文件夹、Wealthsimple 登录', icon: Settings },
      ],
    },
  ], [t]);
  const viewToGroup = useMemo(
    () => new Map<ViewMode, NavGroup['id']>([
      ...groups.flatMap((group) => group.items.map((item) => [item.view, group.id] as const)),
      ['watcher', 'settings'] as const,
    ]),
    [groups],
  );
  const activeGroup = viewToGroup.get(activeView);
  const [expanded, setExpanded] = useState<Record<NavGroup['id'], boolean>>({
    analysis: true,
    portfolio: true,
    settings: true,
  });

  useEffect(() => {
    if (!activeGroup) return;
    setExpanded((current) => ({ ...current, [activeGroup]: true }));
  }, [activeGroup]);

  const widthClass = collapsed ? 'w-[76px]' : 'w-[288px]';
  const homeActive = activeView === 'dashboard';

  const groupContent = groups;

  return (
    <aside className={`fixed inset-y-0 left-0 z-30 border-r border-slate-700 bg-slate-900/95 text-slate-200 shadow-2xl shadow-slate-950/30 backdrop-blur transition-[width] duration-200 ${widthClass}`}>
      <div className="flex h-full flex-col">
        <div className="flex h-16 items-center justify-between border-b border-slate-700 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-sky-400/40 bg-sky-400/10 text-sky-300">
              <BarChart3 className="h-5 w-5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-50">{t('appName')}</p>
                <p className="truncate text-xs text-slate-400">{t('appSubtitle')}</p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onCollapsedChange(!collapsed)}
            className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 lg:flex"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold transition ${
              homeActive ? 'border border-sky-400/40 bg-sky-400/15 text-sky-200' : 'text-slate-300 hover:bg-slate-800 hover:text-slate-50'
            }`}
            title={t('home')}
          >
            <Home className="h-5 w-5 shrink-0" />
            {!collapsed && <span>{t('home')}</span>}
          </button>

          {groupContent.map((group) => {
            const GroupIcon = group.icon;
            const isExpanded = expanded[group.id];
            return (
              <div key={group.id} className="space-y-1">
                <button
                  type="button"
                  onClick={() => setExpanded((current) => ({ ...current, [group.id]: !current[group.id] }))}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-xs font-bold uppercase tracking-[0.16em] text-slate-500 transition hover:bg-slate-800 hover:text-slate-300"
                  title={group.label}
                >
                  <GroupIcon className="h-4 w-4 shrink-0" />
                  {!collapsed && (
                    <>
                      <span className="flex-1">{group.label}</span>
                      <ChevronDown className={`h-4 w-4 transition ${isExpanded ? '' : '-rotate-90'}`} />
                    </>
                  )}
                </button>
                {(collapsed || isExpanded) && (
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const ItemIcon = item.icon;
                      const active = activeView === item.view;
                      return (
                        <button
                          key={item.view}
                          type="button"
                          onClick={() => onNavigate(item.view)}
                          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition ${
                            active ? 'border border-sky-400/40 bg-sky-400/15 text-sky-200' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-50'
                          }`}
                          title={collapsed ? `${item.label}: ${item.description}` : item.description}
                        >
                          <ItemIcon className="h-5 w-5 shrink-0" />
                          {!collapsed && (
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold">{item.label}</span>
                              <span className="block truncate text-xs text-slate-500">{item.description}</span>
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
