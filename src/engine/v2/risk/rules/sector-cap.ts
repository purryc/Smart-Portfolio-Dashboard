import { SECTOR_BY_TICKER } from '../../../portfolio-health.ts';
import type { AdjustedTarget } from '../../core/slice.ts';
import { normalizeTicker } from '../../universe/default-universe.ts';
import { addAdjustment, type RiskContext, type RiskRule } from '../types.ts';

export class SectorCapRule implements RiskRule {
  name = 'sector_cap';

  constructor(private readonly caps: Map<string, number> = new Map([['default', 0.25], ['Crypto', 0.08]])) {}

  apply(targets: AdjustedTarget[], _ctx: RiskContext): AdjustedTarget[] {
    const bySector = new Map<string, number>();
    for (const target of targets) {
      const sector = SECTOR_BY_TICKER[normalizeTicker(target.ticker)] || 'Other';
      bySector.set(sector, (bySector.get(sector) || 0) + target.target_pct);
    }

    return targets.map((target) => {
      const sector = SECTOR_BY_TICKER[normalizeTicker(target.ticker)] || 'Other';
      const total = bySector.get(sector) || 0;
      const cap = this.caps.get(sector) ?? this.caps.get('default') ?? 0.25;
      if (total <= cap || total <= 0) return target;
      return addAdjustment(target, this.name, target.target_pct * (cap / total), `${sector} exposure capped at ${(cap * 100).toFixed(1)}%.`);
    });
  }
}

