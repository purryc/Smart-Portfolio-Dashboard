import { addAdjustment, type RiskContext, type RiskRule } from '../types.ts';
import type { AdjustedTarget } from '../../core/slice.ts';

export class MaxPositionRule implements RiskRule {
  name = 'max_position';

  constructor(private readonly cap = 0.12) {}

  apply(targets: AdjustedTarget[], _ctx: RiskContext): AdjustedTarget[] {
    return targets.map((target) => (
      target.target_pct > this.cap
        ? addAdjustment(target, this.name, this.cap, `Position capped at ${(this.cap * 100).toFixed(1)}%.`)
        : target
    ));
  }
}

