import type { AdjustedTarget } from '../../core/slice.ts';
import { addAdjustment, type RiskContext, type RiskRule } from '../types.ts';

export class DrawdownCircuitBreakerRule implements RiskRule {
  name = 'drawdown';

  constructor(private readonly maxDrawdown = 0.12, private readonly riskOffScale = 0.75) {}

  apply(targets: AdjustedTarget[], ctx: RiskContext): AdjustedTarget[] {
    const drawdown = Number(ctx.slice.factors?.get('PORTFOLIO_DRAWDOWN')?.get('PORTFOLIO') ?? 0);
    if (Math.abs(drawdown) < this.maxDrawdown) return targets;
    return targets.map((target) => addAdjustment(target, this.name, target.target_pct * this.riskOffScale, `Drawdown ${(Math.abs(drawdown) * 100).toFixed(1)}% triggered risk-off scaling.`));
  }
}

