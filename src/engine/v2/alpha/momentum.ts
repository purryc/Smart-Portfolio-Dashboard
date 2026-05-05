import type { AlphaModel, Insight, Slice } from '../core/slice.ts';
import { clamp, directionFromMagnitude, expiryFrom, factorValue, insightId } from './helpers.ts';

export class MomentumAlphaModel implements AlphaModel {
  name = 'momentum';
  required_factors = ['MOM_12_1', 'MOM_3M'];

  async generate(slice: Slice, universe: string[]): Promise<Insight[]> {
    return universe.map((ticker) => {
      const mom12 = factorValue(slice, 'MOM_12_1', ticker);
      const mom3 = factorValue(slice, 'MOM_3M', ticker);
      const magnitude = clamp((mom12 * 0.65) + (mom3 * 0.35), -0.15, 0.15);
      return {
        id: insightId(this.name, ticker, slice.as_of, 'mom'),
        generated_at: new Date().toISOString(),
        ticker,
        direction: directionFromMagnitude(magnitude),
        period: 'monthly',
        magnitude,
        confidence: clamp(0.4 + Math.abs(magnitude) * 2, 0.25, 0.8),
        source_model: this.name,
        expiry: expiryFrom(slice.as_of, 1),
        metadata: { mom12, mom3 },
      };
    });
  }
}

