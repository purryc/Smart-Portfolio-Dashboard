import type { TargetAllocation } from '../../types.ts';
import type { TargetWeight } from '../core/slice.ts';
import { normalizeTicker } from '../universe/default-universe.ts';

export function toLegacyAllocation(targets: TargetWeight[]): TargetAllocation[] {
  return targets.map((target) => ({
    ticker: normalizeTicker(target.ticker),
    target_pct: Math.round(target.target_pct * 1000) / 10,
    min_pct: target.min_pct === undefined ? null : Math.round(target.min_pct * 1000) / 10,
    max_pct: target.max_pct === undefined ? null : Math.round(target.max_pct * 1000) / 10,
    rebalance_threshold: 5,
    strategy: target.construction_model,
  }));
}

