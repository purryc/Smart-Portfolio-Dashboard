export type MacroFactor =
  | 'interest_rate_hike'
  | 'interest_rate_cut'
  | 'inflation_above_3pct'
  | 'inflation_below_2pct'
  | 'recession_next_quarter'
  | 'gdp_above_3pct'
  | 'gdp_below_1pct'
  | 'volatility_vix_above_25'
  | 'oil_above_85'
  | 'oil_below_60'
  | 'usd_weakens_5pct'
  | 'usd_strengthens_5pct'
  | 'credit_spread_widens'
  | 'credit_spread_narrows'
  | 'tech_sector_correction'
  | 'utilities_outperform'
  | 'crypto_regulation_positive'
  | 'crypto_regulation_negative'
  | 'btc_above_100k'
  | 'btc_below_75k'
  | 'geopolitical_crisis'
  | 'china_stimulus';

export type Trend = 'up' | 'down' | 'flat';

export interface MacroSignal {
  id: string;
  signal_type: MacroFactor;
  probability: number;
  trend: Trend;
  source: string;
  data: Record<string, unknown>;
  created_at: number;
}

export interface SensitivityCoefficient {
  ticker: string;
  factor: MacroFactor;
  coefficient: number;
  rationale: string;
}

export interface BfiContribution {
  factor: MacroFactor;
  coefficient: number;
  probability: number;
  contribution: number;
  rationale: string;
}

export interface BfiScore {
  ticker: string;
  overall_score: number;
  raw_sum: number;
  divisor: number;
  breakdown: BfiContribution[];
  technical_score: number | null;
  updated_at: number;
}

export interface DividendWindow {
  ticker: string;
  ex_div_date: string;
  record_date: string | null;
  payment_date: string | null;
  estimated_amount: number | null;
  buy_window_open: string;
  buy_window_close: string;
  dividend_drop: number | null;
  status: 'open' | 'upcoming' | 'closed';
}

export interface PortfolioHoldingInput {
  ticker: string;
  shares: number;
  cost_basis: number | null;
  market_value: number | null;
  currency: string;
  owner?: string | null;
  account_name?: string | null;
  source?: string | null;
}

export interface LayerSummary {
  layer: 1 | 2 | 3 | 4;
  label: string;
  total_value: number;
  count: number;
  pct_of_portfolio: number;
}

export interface SectorConcentration {
  sector: string;
  total_value: number;
  pct_of_layer1: number;
  is_concentrated: boolean;
  holdings: string[];
}

export interface TlhOpportunity {
  ticker: string;
  unrealized_loss: number;
  loss_pct: number;
  estimated_tax_benefit: number;
  swap_ticker: string | null;
}

export interface PortfolioHealth {
  as_of: string;
  total_value: number;
  layers: LayerSummary[];
  sector_concentrations: SectorConcentration[];
  tlh_opportunities: TlhOpportunity[];
  warnings: string[];
}

export interface TargetAllocation {
  ticker: string;
  target_pct: number;
  min_pct: number | null;
  max_pct: number | null;
  rebalance_threshold: number;
  strategy: string | null;
}

export interface RebalanceItem {
  ticker: string;
  current_pct: number;
  target_pct: number;
  drift_pct: number;
  market_value: number;
  action: 'buy' | 'sell' | 'hold';
  threshold: number;
}

export type { Insight, TargetWeight } from './v2/core/slice.ts';
