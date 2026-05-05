import type { MacroPoint, PriceBar } from '../core/slice.ts';
import { DEFAULT_FACTORS } from '../factors/library.ts';
import { FactorRegistry, type EvalContext } from '../factors/registry.ts';
import {
  CSRankNormProcessor,
  DropNaProcessor,
  type DataFrame,
  type DataProcessor,
  ForwardFillProcessor,
  WinsorizeProcessor,
} from './processors.ts';
import { V2Storage } from './storage.ts';

export interface RawFrame {
  prices: PriceBar[];
  macro: MacroPoint[];
}

export interface InferFrame extends RawFrame {
  factors: Map<string, Map<string, number>>;
  filled: boolean;
}

export interface LearnFrame extends InferFrame {
  labels: Map<string, Map<string, number>>;
  normalized: boolean;
}

export class DataHandler {
  private readonly registry: FactorRegistry;
  private readonly inferProcessors: DataProcessor[];
  private readonly learnProcessors: DataProcessor[];

  constructor(
    private readonly storage: V2Storage,
    registry?: FactorRegistry,
    inferProcessors: DataProcessor[] = [new ForwardFillProcessor(), new DropNaProcessor()],
    learnProcessors: DataProcessor[] = [
      new ForwardFillProcessor(),
      new DropNaProcessor(),
      new WinsorizeProcessor(),
      new CSRankNormProcessor(),
    ],
  ) {
    this.registry = registry ?? new FactorRegistry((ticker, as_of, dependencies) => this.context(ticker, as_of, dependencies));
    this.inferProcessors = inferProcessors;
    this.learnProcessors = learnProcessors;
    this.storage.ensureSchema();
    DEFAULT_FACTORS.forEach((def) => this.registry.register(def));
  }

  async getRaw(tickers: string[], start: string, end: string): Promise<RawFrame> {
    return {
      prices: this.storage.getPrices(tickers, start, end),
      macro: this.storage.getMacro(start, end),
    };
  }

  async getInfer(tickers: string[], start: string, end: string): Promise<InferFrame> {
    const raw = await this.getRaw(tickers, start, end);
    const processed = this.applyProcessors({ ...raw }, this.inferProcessors);
    const factorNames = this.registry.list({ enabled: true }).map((def) => def.name);
    const factorsByTicker = await this.registry.compute(factorNames, tickers, end);
    const factors = this.byFactor(factorsByTicker);
    return {
      prices: processed.prices,
      macro: processed.macro,
      factors,
      filled: true,
    };
  }

  async getLearn(tickers: string[], start: string, end: string): Promise<LearnFrame> {
    const infer = await this.getInfer(tickers, start, end);
    const labels = this.forwardReturnLabels(infer.prices, 21);
    const processed = this.applyProcessors({ ...infer, labels }, this.learnProcessors);
    return {
      prices: processed.prices,
      macro: processed.macro,
      factors: processed.factors ?? infer.factors,
      labels: processed.labels ?? labels,
      filled: true,
      normalized: true,
    };
  }

  private applyProcessors(frame: DataFrame, processors: DataProcessor[]): DataFrame {
    return processors.reduce((working, processor) => processor.apply(working), frame);
  }

  private byFactor(factorsByTicker: Map<string, Map<string, number>>) {
    const byFactor = new Map<string, Map<string, number>>();
    factorsByTicker.forEach((factors, ticker) => {
      factors.forEach((value, factor) => {
        byFactor.set(factor, byFactor.get(factor) ?? new Map());
        byFactor.get(factor)?.set(ticker, value);
      });
    });
    return byFactor;
  }

  private async context(ticker: string, as_of: string, dependencies: string[]): Promise<EvalContext> {
    const maxLookback = Math.max(300, ...this.registry.list().map((def) => def.lookback));
    const start = this.shiftDate(as_of, -maxLookback * 2);
    const prices = this.storage.getPrices([ticker], start, as_of);
    const macro = this.storage.getMacro(start, as_of);
    const fields = new Map<string, number | number[] | string | undefined>();

    dependencies.forEach((dependency) => {
      fields.set(dependency, this.resolveField(dependency, prices, macro));
    });

    return { ticker, as_of, fields };
  }

  private resolveField(field: string, prices: PriceBar[], macro: MacroPoint[]) {
    const key = field.startsWith('$') ? field.slice(1) : field;
    const priceValues = prices.map((bar) => bar[key as keyof PriceBar]).filter((value): value is number => typeof value === 'number');
    if (key === 'ret') {
      return prices.map((bar, index) => {
        const previous = prices[index - 1]?.adj_close ?? prices[index - 1]?.close;
        const current = bar.adj_close || bar.close;
        return previous ? current / previous - 1 : NaN;
      });
    }
    if (priceValues.length) return priceValues;
    if (key === 'dividend_yield') return NaN;
    if (key === 'sector' || key === 'bucket' || key === 'layer') return undefined;

    const macroId = key.startsWith('macro_') ? key : `macro_${key}`;
    const macroValues = macro
      .filter((point) => point.factor_id === macroId || point.factor_id === key)
      .map((point) => point.value);
    if (key.endsWith('_delta') || macroId.endsWith('_delta')) {
      return macroValues.map((value, index) => (index === 0 ? NaN : value - macroValues[index - 1]));
    }
    return macroValues.length ? macroValues : NaN;
  }

  private forwardReturnLabels(prices: PriceBar[], horizon: number): Map<string, Map<string, number>> {
    const labels = new Map<string, Map<string, number>>();
    const byTicker = new Map<string, PriceBar[]>();
    prices.forEach((bar) => byTicker.set(bar.ticker, [...(byTicker.get(bar.ticker) ?? []), bar]));
    byTicker.forEach((bars, ticker) => {
      const sorted = [...bars].sort((a, b) => a.date.localeCompare(b.date));
      const current = sorted.at(-(horizon + 1));
      const future = sorted.at(-1);
      const value = current && future && current.adj_close !== 0 ? future.adj_close / current.adj_close - 1 : NaN;
      labels.set(ticker, new Map([['forward_1m_ret', value]]));
    });
    return labels;
  }

  private shiftDate(date: string, days: number): string {
    const parsed = new Date(`${date}T00:00:00.000Z`);
    parsed.setUTCDate(parsed.getUTCDate() + days);
    return parsed.toISOString().slice(0, 10);
  }
}
