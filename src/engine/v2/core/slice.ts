import type {
  MacroFactor,
  PortfolioHoldingInput,
  RebalanceItem,
  Trend,
} from '../../types.ts';

export interface PriceBar {
  ticker: string;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  adj_close: number;
}

export interface MacroPoint {
  factor_id: MacroFactor | string;
  value: number;
  probability: number;
  trend: Trend;
  z_score?: number;
}

export interface Fund {
  ticker: string;
  date: string;
  sector?: string;
  bucket?: string;
  layer?: 1 | 2 | 3 | 4;
  dividend_yield?: number;
  currency?: 'USD' | 'CAD' | string;
  metadata?: Record<string, unknown>;
}

export interface Slice {
  as_of: string;
  frequency: 'daily' | 'monthly' | 'quarterly';
  prices: Map<string, PriceBar>;
  macro: Map<string, MacroPoint>;
  fundamentals?: Map<string, Fund>;
  factors?: Map<string, Map<string, number>>;
}

export interface Insight {
  id: string;
  generated_at: string;
  ticker: string;
  direction: 'up' | 'down' | 'flat';
  period: 'monthly' | 'quarterly' | 'annual';
  magnitude: number;
  confidence: number;
  weight?: number;
  source_model: string;
  expiry: string;
  metadata?: Record<string, unknown>;
}

export interface TargetWeight {
  ticker: string;
  target_pct: number;
  min_pct?: number;
  max_pct?: number;
  layer: 1 | 2 | 3 | 4;
  source_insights: string[];
  construction_model: string;
}

export interface RiskAdjustment {
  rule: string;
  delta_pct: number;
  reason: string;
}

export interface AdjustedTarget extends TargetWeight {
  pre_risk_pct: number;
  risk_adjustments: RiskAdjustment[];
}

export interface UniverseSelector {
  name: string;
  select(slice: Slice): Promise<string[]>;
}

export interface AlphaModel {
  name: string;
  required_factors: string[];
  generate(slice: Slice, universe: string[]): Promise<Insight[]>;
}

export interface PortfolioConstructionModel {
  name: string;
  build(
    insights: Insight[],
    current: PortfolioHoldingInput[],
    slice: Slice,
  ): Promise<TargetWeight[]>;
}

export interface RiskManagementModel {
  name: string;
  adjust(
    targets: TargetWeight[],
    current: PortfolioHoldingInput[],
    slice: Slice,
  ): Promise<AdjustedTarget[]>;
}

export interface ExecutionModel {
  name: string;
  plan(
    adjusted: AdjustedTarget[],
    current: PortfolioHoldingInput[],
  ): Promise<RebalanceItem[]>;
}
