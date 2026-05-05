import { getTickerCoefficients, defaultMacroSignals } from '../../macro-matrix.ts';
import type { AlphaModel, Insight, Slice } from '../core/slice.ts';
import { directionFromMagnitude, expiryFrom, insightId } from './helpers.ts';

export class LegacyMatrixAlphaModel implements AlphaModel {
  name = 'legacy_matrix';
  required_factors: string[] = [];

  async generate(slice: Slice, universe: string[]): Promise<Insight[]> {
    const signalMap = new Map(defaultMacroSignals().map((signal) => [signal.signal_type, signal]));
    return universe.map((ticker) => {
      const coefficients = getTickerCoefficients(ticker);
      const raw = coefficients.reduce((sum, coefficient) => {
        const probability = Number(signalMap.get(coefficient.factor)?.probability ?? 0.5);
        return sum + coefficient.coefficient * probability;
      }, 0);
      const divisor = coefficients.reduce((sum, coefficient) => sum + Math.abs(coefficient.coefficient), 0) || 1;
      const magnitude = raw / divisor / 4;
      return {
        id: insightId(this.name, ticker, slice.as_of, 'matrix'),
        generated_at: new Date().toISOString(),
        ticker,
        direction: directionFromMagnitude(magnitude),
        period: 'quarterly',
        magnitude,
        confidence: Math.min(0.7, 0.35 + Math.abs(raw / divisor)),
        source_model: this.name,
        expiry: expiryFrom(slice.as_of, 3),
        metadata: { raw, divisor },
      };
    });
  }
}

