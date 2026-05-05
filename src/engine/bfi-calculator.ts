import { v4 as uuidv4 } from 'uuid';
import { defaultMacroSignals, getTickerCoefficients, MATRIX_TICKERS } from './macro-matrix';
import type { BfiScore, MacroSignal, SensitivityCoefficient } from './types';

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
