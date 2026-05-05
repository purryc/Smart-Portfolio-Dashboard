import type { AdjustedTarget } from '../../core/slice.ts';
import { addAdjustment, type RiskContext, type RiskRule } from '../types.ts';

export class VolatilityTargetRule implements RiskRule {
  name = 'volatility_target';

  constructor(private readonly targetAnnualVol = 0.15, private readonly assumedAnnualVol = 0.18) {}

  apply(targets: AdjustedTarget[], _ctx: RiskContext): AdjustedTarget[] {
    if (this.assumedAnnualVol <= this.targetAnnualVol) return targets;
    const scale = this.targetAnnualVol / this.assumedAnnualVol;
    return targets.map((target) => addAdjustment(target, this.name, target.target_pct * scale, `Scaled to ${(this.targetAnnualVol * 100).toFixed(1)}% volatility target.`));
  }
}

