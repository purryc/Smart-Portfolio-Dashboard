import type { Insight, PortfolioConstructionModel, Slice, TargetWeight } from '../core/slice.ts';
import type { PortfolioHoldingInput } from '../../types.ts';
import { layerForTicker, normalizeTicker } from '../universe/default-universe.ts';

const sign = (insight: Insight) => insight.direction === 'down' ? -1 : insight.direction === 'up' ? 1 : 0;

export class InsightWeightedConstruction implements PortfolioConstructionModel {
  name = 'insight_weighted';

  async build(insights: Insight[], current: PortfolioHoldingInput[], _slice: Slice): Promise<TargetWeight[]> {
    const byTicker = new Map<string, { score: number; ids: string[] }>();
    for (const insight of insights) {
      const ticker = normalizeTicker(insight.ticker);
      const existing = byTicker.get(ticker) ?? { score: 0, ids: [] };
      existing.score += sign(insight) * insight.confidence * Math.abs(insight.magnitude);
      existing.ids.push(insight.id);
      byTicker.set(ticker, existing);
    }

    const positive = [...byTicker.entries()].filter(([, item]) => item.score > 0);
    const total = positive.reduce((sum, [, item]) => sum + item.score, 0) || 1;
    return positive.map(([ticker, item]) => ({
      ticker,
      target_pct: item.score / total,
      layer: layerForTicker(ticker, current),
      source_insights: item.ids,
      construction_model: this.name,
    }));
  }
}

