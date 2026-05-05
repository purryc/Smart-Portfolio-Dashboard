import type { AdjustedTarget } from '../../core/slice.ts';
import { normalizeTicker } from '../../universe/default-universe.ts';
import { addAdjustment, type RiskContext, type RiskRule } from '../types.ts';

export class TaxLossHarvestingRule implements RiskRule {
  name = 'tlh';

  constructor(private readonly lossPctThreshold = 0.05) {}

  apply(targets: AdjustedTarget[], ctx: RiskContext): AdjustedTarget[] {
    const lossTickers = new Set(ctx.current.filter((holding) => {
      const cost = Number(holding.cost_basis || 0);
      const value = Number(holding.market_value || 0);
      return cost > 0 && value > 0 && (cost - value) / cost >= this.lossPctThreshold;
    }).map((holding) => normalizeTicker(holding.ticker)));

    return targets.map((target) => {
      if (!lossTickers.has(normalizeTicker(target.ticker))) return target;
      return addAdjustment(target, this.name, Math.min(target.target_pct, target.pre_risk_pct), 'TLH candidate: avoid increasing a position currently at a material unrealized loss.');
    });
  }
}

