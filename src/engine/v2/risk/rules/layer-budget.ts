import type { AdjustedTarget } from '../../core/slice.ts';
import { addAdjustment, type RiskContext, type RiskRule } from '../types.ts';

export class LayerBudgetRule implements RiskRule {
  name = 'layer_budget';

  constructor(
    private readonly budgets: Record<1 | 2 | 3 | 4, { min: number; max: number }> = {
      1: { min: 0.45, max: 0.55 },
      2: { min: 0.25, max: 0.35 },
      3: { min: 0.1, max: 0.2 },
      4: { min: 0, max: 0.08 },
    },
  ) {}

  apply(targets: AdjustedTarget[], _ctx: RiskContext): AdjustedTarget[] {
    let working = targets;
    for (const layer of [1, 2, 3, 4] as const) {
      const layerTargets = working.filter((target) => target.layer === layer);
      const total = layerTargets.reduce((sum, target) => sum + target.target_pct, 0);
      const budget = this.budgets[layer];
      if (!layerTargets.length || (total >= budget.min && total <= budget.max)) continue;
      const nextTotal = Math.max(budget.min, Math.min(budget.max, total));
      const scale = total > 0 ? nextTotal / total : 1;
      working = working.map((target) => target.layer === layer
        ? addAdjustment(target, this.name, target.target_pct * scale, `Layer ${layer} adjusted to budget band.`)
        : target);
    }
    return working;
  }
}

