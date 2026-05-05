import type { Insight, Slice } from '../core/slice.ts';
import { normalizeTicker } from '../universe/default-universe.ts';

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function directionFromMagnitude(magnitude: number): Insight['direction'] {
  if (magnitude > 0.001) return 'up';
  if (magnitude < -0.001) return 'down';
  return 'flat';
}

export function factorValue(slice: Slice, factor: string, ticker: string): number {
  return Number(slice.factors?.get(factor)?.get(normalizeTicker(ticker)) ?? slice.factors?.get(factor)?.get(ticker) ?? 0);
}

export function expiryFrom(asOf: string, months: number): string {
  const date = new Date(`${asOf}T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString();
}

export function insightId(model: string, ticker: string, asOf: string, suffix: string): string {
  return `${model}:${normalizeTicker(ticker)}:${asOf}:${suffix}`;
}

