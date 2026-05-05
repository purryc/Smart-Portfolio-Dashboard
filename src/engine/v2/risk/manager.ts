import type { AdjustedTarget, RiskManagementModel, Slice, TargetWeight } from '../core/slice.ts';
import type { PortfolioHoldingInput } from '../../types.ts';
import { toAdjusted, type RiskRule } from './types.ts';

export class LayeredRiskManager implements RiskManagementModel {
  name = 'layered_risk_manager';

  constructor(private readonly rules: RiskRule[]) {}

  async adjust(targets: TargetWeight[], current: PortfolioHoldingInput[], slice: Slice): Promise<AdjustedTarget[]> {
    let working = toAdjusted(targets);
    for (const rule of this.rules) {
      working = rule.apply(working, { current, slice });
    }
    return working;
  }
}

