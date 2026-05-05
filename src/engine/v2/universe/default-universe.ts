import { MATRIX_TICKERS } from '../../macro-matrix.ts';
import { portfolioLayer } from '../../portfolio-health.ts';
import type { PortfolioHoldingInput } from '../../types.ts';

export const DEFAULT_LAYER_BUDGETS: Record<1 | 2 | 3 | 4, number> = {
  1: 0.5,
  2: 0.3,
  3: 0.15,
  4: 0.05,
};

export const DEFAULT_UNIVERSE = [...MATRIX_TICKERS];

export function normalizeTicker(ticker: string): string {
  return ticker.toUpperCase().replace(/-/g, '.').replace(/\.TO$/, '');
}

export function layerForTicker(ticker: string, current: PortfolioHoldingInput[] = []): 1 | 2 | 3 | 4 {
  const normalized = normalizeTicker(ticker);
  const holding = current.find((item) => normalizeTicker(item.ticker) === normalized);
  if (holding) return portfolioLayer(holding);
  if (['BTC', 'ETH', 'SOL', 'BTCC.B', 'BTCY', 'ETHY', 'BLOX'].includes(normalized)) return 4;
  return 1;
}

