import type { Insight, PortfolioConstructionModel, Slice, TargetWeight } from '../core/slice.ts';
import type { PortfolioHoldingInput } from '../../types.ts';
import { DEFAULT_LAYER_BUDGETS, layerForTicker, normalizeTicker } from '../universe/default-universe.ts';

const insightScore = (insight: Insight) => {
  const direction = insight.direction === 'down' ? -1 : insight.direction === 'up' ? 1 : 0;
  return Math.max(0, direction * insight.confidence * Math.abs(insight.magnitude));
};

export class LayeredBudgetConstruction implements PortfolioConstructionModel {
  name = 'layered_budget';

  constructor(private readonly layerBudgets: Record<1 | 2 | 3 | 4, number> = DEFAULT_LAYER_BUDGETS) {}

  async build(insights: Insight[], current: PortfolioHoldingInput[], _slice: Slice): Promise<TargetWeight[]> {
    const byLayer = new Map<1 | 2 | 3 | 4, Map<string, { score: number; ids: string[] }>>();
    for (const insight of insights) {
      const ticker = normalizeTicker(insight.ticker);
      const layer = layerForTicker(ticker, current);
      const layerMap = byLayer.get(layer) ?? new Map<string, { score: number; ids: string[] }>();
      const existing = layerMap.get(ticker) ?? { score: 0, ids: [] };
      existing.score += insightScore(insight);
      existing.ids.push(insight.id);
      layerMap.set(ticker, existing);
      byLayer.set(layer, layerMap);
    }

    const targets: TargetWeight[] = [];
    for (const layer of [1, 2, 3, 4] as const) {
      const entries = [...(byLayer.get(layer) ?? new Map()).entries()].filter(([, item]) => item.score > 0);
      if (!entries.length) continue;
      const totalScore = entries.reduce((sum, [, item]) => sum + item.score, 0) || entries.length;
      for (const [ticker, item] of entries) {
        targets.push({
          ticker,
          target_pct: (this.layerBudgets[layer] * item.score) / totalScore,
          layer,
          source_insights: item.ids,
          construction_model: this.name,
        });
      }
    }
    return targets;
  }
}

