import type { TlhOpportunity } from '../../types.ts';
import type { AdjustedTarget } from '../core/slice.ts';
import { normalizeTicker } from '../universe/default-universe.ts';

export function tlhRuleToOpportunity(targets: AdjustedTarget[]): TlhOpportunity[] {
  return targets.flatMap((target) => {
    const adjustment = target.risk_adjustments.find((item) => item.rule === 'tlh');
    if (!adjustment) return [];
    return [{
      ticker: normalizeTicker(target.ticker),
      unrealized_loss: 0,
      loss_pct: 0,
      estimated_tax_benefit: 0,
      swap_ticker: null,
    }];
  });
}

