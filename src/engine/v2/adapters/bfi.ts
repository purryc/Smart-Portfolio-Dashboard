import type { BfiScore, MacroFactor } from '../../types.ts';
import type { FactorContribution } from '../core/types.ts';
import type { Insight } from '../core/slice.ts';
import { normalizeTicker } from '../universe/default-universe.ts';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const round = (value: number, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export function insightsToBfiScore(ticker: string, insights: Insight[], factorContribs: FactorContribution[] = []): BfiScore {
  const normalized = normalizeTicker(ticker);
  const relevant = insights.filter((insight) => normalizeTicker(insight.ticker) === normalized);
  const raw = relevant.reduce((sum, insight) => {
    const sign = insight.direction === 'up' ? 1 : insight.direction === 'down' ? -1 : 0;
    return sum + sign * insight.magnitude * insight.confidence;
  }, 0);
  const divisor = relevant.reduce((sum, insight) => sum + Math.abs(insight.magnitude) * insight.confidence, 0) || 1;
  const breakdown = factorContribs.filter((item) => normalizeTicker(item.ticker) === normalized).map((item) => ({
    factor: item.factor_name as MacroFactor,
    coefficient: item.beta,
    probability: item.signal_prob,
    contribution: item.contribution,
    rationale: item.rationale,
  }));

  return {
    ticker: normalized,
    overall_score: round(clamp(raw * 100, -10, 10)),
    raw_sum: round(raw, 4),
    divisor: round(divisor, 4),
    breakdown,
    technical_score: null,
    updated_at: Date.now(),
  };
}

