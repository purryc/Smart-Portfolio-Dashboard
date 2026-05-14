export type ViewMode =
  | 'dashboard'
  | 'bfi'
  | 'quant'
  | 'macro'
  | 'market-radar'
  | 'cc-nav'
  | 'windows'
  | 'spending'
  | 'wealthsimple'
  | 'allocation'
  | 'schedules'
  | 'watcher'
  | 'settings';

export const DEFAULT_VIEW: ViewMode = 'dashboard';

export const VIEW_LABELS: Record<ViewMode, string> = {
  dashboard: 'Home',
  bfi: 'BFI Scores',
  quant: 'Quant Economy',
  macro: 'Macro Signals',
  'market-radar': 'Market Radar',
  'cc-nav': 'NAV Analysis',
  windows: 'Dividend Windows',
  spending: 'Spending',
  wealthsimple: 'Holdings',
  allocation: 'Allocation',
  schedules: 'Trade Plans',
  watcher: 'Auto Import',
  settings: 'Settings',
};

export const isViewMode = (value: string): value is ViewMode => value in VIEW_LABELS;
