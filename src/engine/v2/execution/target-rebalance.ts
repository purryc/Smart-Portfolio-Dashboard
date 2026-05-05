import type { AdjustedTarget, ExecutionModel } from '../core/slice.ts';
import type { PortfolioHoldingInput, RebalanceItem } from '../../types.ts';
import { normalizeTicker } from '../universe/default-universe.ts';

const round = (value: number, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export class TargetRebalanceExecution implements ExecutionModel {
  name = 'target_rebalance';

  constructor(private readonly thresholdPct = 5) {}

  async plan(adjusted: AdjustedTarget[], current: PortfolioHoldingInput[]): Promise<RebalanceItem[]> {
    const totalValue = current.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0);
    const currentByTicker = new Map<string, number>();
    for (const holding of current) {
      const ticker = normalizeTicker(holding.ticker);
      currentByTicker.set(ticker, (currentByTicker.get(ticker) || 0) + Number(holding.market_value || 0));
    }

    return adjusted.map((target) => {
      const ticker = normalizeTicker(target.ticker);
      const marketValue = currentByTicker.get(ticker) || 0;
      const currentPct = totalValue > 0 ? (marketValue / totalValue) * 100 : 0;
      const targetPct = target.target_pct * 100;
      const drift = currentPct - targetPct;
      const threshold = this.thresholdPct;
      const action: RebalanceItem['action'] = Math.abs(drift) < threshold ? 'hold' : drift > 0 ? 'sell' : 'buy';
      return {
        ticker,
        current_pct: round(currentPct),
        target_pct: round(targetPct),
        drift_pct: round(drift),
        market_value: round(marketValue),
        action,
        threshold,
      };
    }).sort((a, b) => Math.abs(b.drift_pct) - Math.abs(a.drift_pct));
  }
}
