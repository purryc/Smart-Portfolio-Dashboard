import type { AdjustedTarget, Slice, TargetWeight } from '../core/slice.ts';
import type { PortfolioHoldingInput } from '../../types.ts';

export interface RiskContext {
  current: PortfolioHoldingInput[];
  slice: Slice;
}

export interface RiskRule {
  name: string;
  apply(targets: AdjustedTarget[], ctx: RiskContext): AdjustedTarget[];
}

export function toAdjusted(targets: TargetWeight[]): AdjustedTarget[] {
  return targets.map((target) => ({
    ...target,
    pre_risk_pct: target.target_pct,
    risk_adjustments: [],
  }));
}

export function addAdjustment(target: AdjustedTarget, rule: string, nextPct: number, reason: string): AdjustedTarget {
  const delta = nextPct - target.target_pct;
  if (Math.abs(delta) < 0.000001) return target;
  return {
    ...target,
    target_pct: nextPct,
    risk_adjustments: [...target.risk_adjustments, { rule, delta_pct: delta, reason }],
  };
}

