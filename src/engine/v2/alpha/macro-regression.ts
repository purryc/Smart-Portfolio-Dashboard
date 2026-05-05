import type { AlphaModel, Insight, Slice } from '../core/slice.ts';
import { clamp, directionFromMagnitude, expiryFrom, factorValue, insightId } from './helpers.ts';

export class MacroRegressionAlphaModel implements AlphaModel {
  name = 'macro_regression';
  required_factors = ['MACRO_RATE_BETA_60', 'MACRO_CPI_SENSITIVITY_120', 'YIELD_SPREAD_TO_10Y'];

  async generate(slice: Slice, universe: string[]): Promise<Insight[]> {
    return universe.map((ticker) => {
      const rateBeta = factorValue(slice, 'MACRO_RATE_BETA_60', ticker);
      const cpiSensitivity = factorValue(slice, 'MACRO_CPI_SENSITIVITY_120', ticker);
      const yieldSpread = factorValue(slice, 'YIELD_SPREAD_TO_10Y', ticker);
      const magnitude = clamp((-rateBeta * 0.015) + (-cpiSensitivity * 0.01) + (yieldSpread * 0.25), -0.12, 0.12);
      const confidence = clamp(0.45 + Math.min(0.35, Math.abs(rateBeta) + Math.abs(cpiSensitivity)) / 4, 0.25, 0.85);
      return {
        id: insightId(this.name, ticker, slice.as_of, 'macro'),
        generated_at: new Date().toISOString(),
        ticker,
        direction: directionFromMagnitude(magnitude),
        period: 'quarterly',
        magnitude,
        confidence,
        source_model: this.name,
        expiry: expiryFrom(slice.as_of, 3),
        metadata: { rateBeta, cpiSensitivity, yieldSpread },
      };
    });
  }
}

