import { CSRankNorm, Neutralize } from '../factors/operators.ts';
import type { MacroPoint, PriceBar } from '../core/slice.ts';

export interface DataFrame {
  prices: PriceBar[];
  macro: MacroPoint[];
  factors?: Map<string, Map<string, number>>;
  labels?: Map<string, Map<string, number>>;
  metadata?: Map<string, Map<string, string | number>>;
}

export interface DataProcessor {
  name: string;
  apply(frame: DataFrame): DataFrame;
}

export class ForwardFillProcessor implements DataProcessor {
  name = 'forward_fill';

  apply(frame: DataFrame): DataFrame {
    const byTicker = new Map<string, PriceBar>();
    const prices = [...frame.prices]
      .sort((a, b) => a.ticker.localeCompare(b.ticker) || a.date.localeCompare(b.date))
      .map((bar) => {
        const previous = byTicker.get(bar.ticker);
        const filled: PriceBar = {
          ...bar,
          open: Number.isFinite(bar.open) ? bar.open : previous?.open ?? NaN,
          high: Number.isFinite(bar.high) ? bar.high : previous?.high ?? NaN,
          low: Number.isFinite(bar.low) ? bar.low : previous?.low ?? NaN,
          close: Number.isFinite(bar.close) ? bar.close : previous?.close ?? NaN,
          volume: Number.isFinite(bar.volume) ? bar.volume : previous?.volume ?? 0,
          adj_close: Number.isFinite(bar.adj_close) ? bar.adj_close : previous?.adj_close ?? NaN,
        };
        byTicker.set(bar.ticker, filled);
        return filled;
      });

    return { ...frame, prices };
  }
}

export class DropNaProcessor implements DataProcessor {
  name = 'drop_na';

  apply(frame: DataFrame): DataFrame {
    return {
      ...frame,
      prices: frame.prices.filter((bar) => (
        Number.isFinite(bar.open)
        && Number.isFinite(bar.high)
        && Number.isFinite(bar.low)
        && Number.isFinite(bar.close)
        && Number.isFinite(bar.adj_close)
      )),
      macro: frame.macro.filter((point) => Number.isFinite(point.value)),
      factors: this.filterFactorMap(frame.factors),
      labels: this.filterFactorMap(frame.labels),
    };
  }

  private filterFactorMap(values?: Map<string, Map<string, number>>) {
    if (!values) return values;
    return new Map([...values].map(([outer, inner]) => [
      outer,
      new Map([...inner].filter(([, value]) => Number.isFinite(value))),
    ]));
  }
}

export class CSRankNormProcessor implements DataProcessor {
  name = 'cs_rank_norm';

  apply(frame: DataFrame): DataFrame {
    if (!frame.factors) return frame;
    return {
      ...frame,
      factors: new Map([...frame.factors].map(([factor, values]) => [factor, CSRankNorm(values)])),
    };
  }
}

export class WinsorizeProcessor implements DataProcessor {
  name = 'winsorize';

  constructor(private readonly lowerPct = 0.01, private readonly upperPct = 0.99) {}

  apply(frame: DataFrame): DataFrame {
    if (!frame.factors) return frame;
    return {
      ...frame,
      factors: new Map([...frame.factors].map(([factor, values]) => [factor, this.winsorize(values)])),
    };
  }

  private winsorize(values: Map<string, number>) {
    const sorted = [...values.values()].filter(Number.isFinite).sort((a, b) => a - b);
    if (!sorted.length) return values;
    const lower = sorted[Math.floor((sorted.length - 1) * this.lowerPct)];
    const upper = sorted[Math.ceil((sorted.length - 1) * this.upperPct)];
    return new Map([...values].map(([ticker, value]) => [ticker, Math.max(lower, Math.min(upper, value))]));
  }
}

export class NeutralizeProcessor implements DataProcessor {
  name = 'neutralize';

  constructor(private readonly groupField = '$sector') {}

  apply(frame: DataFrame): DataFrame {
    if (!frame.factors || !frame.metadata) return frame;
    const groups = new Map([...frame.metadata].map(([ticker, values]) => [ticker, values.get(this.groupField) ?? values.get(this.groupField.slice(1))]));
    const cleanGroups = new Map([...groups].filter((entry): entry is [string, string | number] => (
      typeof entry[1] === 'string' || typeof entry[1] === 'number'
    )));
    return {
      ...frame,
      factors: new Map([...frame.factors].map(([factor, values]) => [factor, Neutralize(values, cleanGroups)])),
    };
  }
}
