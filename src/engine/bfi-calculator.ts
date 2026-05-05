import { v4 as uuidv4 } from 'uuid';
import { defaultMacroSignals, getTickerCoefficients, MATRIX_TICKERS } from './macro-matrix';
import type { BfiScore, MacroSignal, SensitivityCoefficient, PortfolioHoldingInput } from './types';
import type { FactorContribution } from './v2/core/types.ts';
import type { Slice } from './v2/core/slice.ts';
import { LegacyMatrixAlphaModel } from './v2/alpha/legacy-matrix.ts';
import { MacroRegressionAlphaModel } from './v2/alpha/macro-regression.ts';
import { MomentumAlphaModel } from './v2/alpha/momentum.ts';
import { insightsToBfiScore } from './v2/adapters/bfi.ts';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const round = (value: number, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export function normalizeProbability(probability: number): number {
  if (!Number.isFinite(probability)) return 0;
  return probability > 1 ? clamp(probability / 100, 0, 1) : clamp(probability, 0, 1);
}

export function calculateBfiForTicker(
  ticker: string,
  signals: MacroSignal[],
  technicalScore: number | null = null,
  coefficients: SensitivityCoefficient[] = getTickerCoefficients(ticker),
): BfiScore {
  const signalMap = new Map(signals.map((signal) => [signal.signal_type, signal]));
  const breakdown = coefficients
    .filter((coefficient) => coefficient.coefficient !== 0)
    .map((coefficient) => {
      const signal = signalMap.get(coefficient.factor);
      const probability = normalizeProbability(signal?.probability ?? 0);
      return {
        factor: coefficient.factor,
        coefficient: coefficient.coefficient,
        probability,
        contribution: round(probability * coefficient.coefficient, 4),
        rationale: coefficient.rationale,
      };
    });

  const rawSum = breakdown.reduce((sum, item) => sum + item.contribution, 0);
  const divisor = breakdown.reduce((sum, item) => sum + Math.abs(item.coefficient), 0);
  const macroScore = divisor > 0 ? (rawSum / divisor) * 10 : 0;
  const blended = technicalScore === null ? macroScore : macroScore * 0.8 + technicalScore * 0.2;

  return {
    ticker: ticker.toUpperCase().replace(/-/g, '.'),
    overall_score: round(clamp(blended, -10, 10)),
    raw_sum: round(rawSum, 4),
    divisor: round(divisor, 4),
    breakdown,
    technical_score: technicalScore,
    updated_at: Date.now(),
  };
}

export function calculateBfiScores(signals: MacroSignal[] = defaultMacroSignals(), tickers: string[] = MATRIX_TICKERS): BfiScore[] {
  const uniqueTickers = Array.from(new Set(tickers.map((ticker) => ticker.toUpperCase().replace(/-/g, '.'))));
  return uniqueTickers
    .map((ticker) => calculateBfiForTicker(ticker, signals))
    .sort((a, b) => b.overall_score - a.overall_score || a.ticker.localeCompare(b.ticker));
}

export async function calculateBfiScoresV2(
  signals: MacroSignal[] = defaultMacroSignals(),
  tickers: string[] = MATRIX_TICKERS,
  holdings: PortfolioHoldingInput[] = [],
  slice?: Partial<Slice>,
): Promise<BfiScore[]> {
  const uniqueTickers = Array.from(new Set(tickers.map((ticker) => ticker.toUpperCase().replace(/-/g, '.'))));
  const asOf = slice?.as_of || new Date().toISOString().slice(0, 10);
  const v2Slice: Slice = {
    as_of: asOf,
    frequency: slice?.frequency || 'monthly',
    prices: slice?.prices || new Map(),
    macro: slice?.macro || new Map(),
    fundamentals: slice?.fundamentals || new Map(),
    factors: slice?.factors || new Map(),
  };

  const models = [new LegacyMatrixAlphaModel(), new MacroRegressionAlphaModel(), new MomentumAlphaModel()];
  const insights = (await Promise.all(models.map((model) => model.generate(v2Slice, uniqueTickers)))).flat();
  const signalMap = new Map(signals.map((signal) => [signal.signal_type, signal]));
  const factorContribs: FactorContribution[] = uniqueTickers.flatMap((ticker) => getTickerCoefficients(ticker).map((coefficient) => {
    const probability = normalizeProbability(signalMap.get(coefficient.factor)?.probability ?? 0.5);
    return {
      factor_name: coefficient.factor,
      ticker,
      value: coefficient.coefficient,
      beta: coefficient.coefficient,
      signal_prob: probability,
      contribution: round(coefficient.coefficient * probability, 4),
      rationale: coefficient.rationale,
      as_of: asOf,
      metadata: { holdings_count: holdings.length },
    };
  }));

  return uniqueTickers
    .map((ticker) => insightsToBfiScore(ticker, insights, factorContribs))
    .sort((a, b) => b.overall_score - a.overall_score || a.ticker.localeCompare(b.ticker));
}

export function bfiScoreToRow(score: BfiScore) {
  return {
    id: uuidv4(),
    ticker: score.ticker,
    overall_score: score.overall_score,
    breakdown: JSON.stringify({
      raw_sum: score.raw_sum,
      divisor: score.divisor,
      factors: score.breakdown,
    }),
    technical_score: score.technical_score,
  };
}
