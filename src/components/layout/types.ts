export type ViewMode =
  | 'dashboard'
  | 'bfi'
  | 'macro'
  | 'cc-nav'
  | 'windows'
  | 'spending'
  | 'wealthsimple'
  | 'allocation'
  | 'schedules'
  | 'watcher';

export const DEFAULT_VIEW: ViewMode = 'dashboard';

export const VIEW_LABELS: Record<ViewMode, string> = {
  dashboard: 'Home',
  bfi: 'BFI Scores',
  macro: 'Macro Signals',
  'cc-nav': 'NAV Analysis',
  windows: 'Dividend Windows',
  spending: 'Spending',
  wealthsimple: 'Holdings',
  allocation: 'Allocation',
  schedules: 'Trade Plans',
  watcher: 'Auto Import',
};

export const isViewMode = (value: string): value is ViewMode => value in VIEW_LABELS;
