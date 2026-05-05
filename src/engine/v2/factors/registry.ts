import { CSRankNorm, Neutralize, Rank, ZScore } from './operators.ts';
import { type AstNode, type CompiledFactor, type EvalContext, ExpressionParser } from './parser.ts';

export interface FactorDefinition {
  name: string;
  expression: string;
  category: 'macro' | 'momentum' | 'value' | 'quality' | 'technical';
  frequency: 'daily' | 'monthly';
  lookback: number;
  description: string;
  author: string;
  created_at: string;
  enabled: boolean;
}

export type FactorContextProvider = (
  ticker: string,
  as_of: string,
  dependencies: string[],
) => Promise<EvalContext> | EvalContext;

export class FactorRegistry {
  private defs = new Map<string, FactorDefinition>();
  private parser = new ExpressionParser();
  private cache = new Map<string, number>();

  constructor(private readonly contextProvider?: FactorContextProvider) {}

  register(def: FactorDefinition): void {
    this.defs.set(def.name, def);
  }

  unregister(name: string): void {
    this.defs.delete(name);
    [...this.cache.keys()].filter((key) => key.startsWith(`${name}:`)).forEach((key) => this.cache.delete(key));
  }

  list(filter?: Partial<FactorDefinition>): FactorDefinition[] {
    const defs = [...this.defs.values()];
    if (!filter) return defs;
    return defs.filter((def) => Object.entries(filter).every(([key, value]) => def[key as keyof FactorDefinition] === value));
  }

  compile(expression: string): CompiledFactor {
    return this.parser.compile(expression);
  }

  async compute(
    names: string[],
    universe: string[],
    as_of: string,
  ): Promise<Map<string, Map<string, number>>> {
    const result = new Map<string, Map<string, number>>();
    for (const ticker of universe) result.set(ticker, new Map());

    for (const name of names) {
      const def = this.defs.get(name);
      if (!def || !def.enabled) continue;
      const compiled = this.compile(def.expression);
      const factorValues = await this.computeOne(def.name, compiled, universe, as_of);
      factorValues.forEach((value, ticker) => result.get(ticker)?.set(def.name, value));
    }

    return result;
  }

  private async computeOne(
    name: string,
    compiled: CompiledFactor,
    universe: string[],
    as_of: string,
  ): Promise<Map<string, number>> {
    const root = compiled.ast.type === 'call' ? compiled.ast.name.toLowerCase() : '';
    const isCrossSection = ['rank', 'csranknorm', 'zscore', 'neutralize'].includes(root);
    const scalarAst = isCrossSection && compiled.ast.type === 'call' ? compiled.ast.args[0] : compiled.ast;
    const groupAst = root === 'neutralize' && compiled.ast.type === 'call' ? compiled.ast.args[1] : undefined;
    const scalars = new Map<string, number>();
    const groups = new Map<string, string | number>();

    for (const ticker of universe) {
      const cacheKey = `${name}:${ticker}:${as_of}`;
      const cached = this.cache.get(cacheKey);
      if (cached !== undefined) {
        scalars.set(ticker, cached);
        continue;
      }
      const ctx = await this.resolveContext(ticker, as_of, compiled.dependencies);
      const value = Number(this.parser.evaluate(scalarAst, ctx));
      scalars.set(ticker, value);
      if (!isCrossSection) this.cache.set(cacheKey, value);
      if (groupAst) {
        const group = this.parser.evaluate(groupAst, ctx);
        if (typeof group === 'string' || typeof group === 'number') groups.set(ticker, group);
      }
    }

    const values = this.applyCrossSection(root, scalars, groups);
    values.forEach((value, ticker) => this.cache.set(`${name}:${ticker}:${as_of}`, value));
    return values;
  }

  private applyCrossSection(root: string, values: Map<string, number>, groups: Map<string, string | number>) {
    if (root === 'rank') return Rank(values);
    if (root === 'csranknorm') return CSRankNorm(values);
    if (root === 'zscore') return ZScore(values);
    if (root === 'neutralize') return Neutralize(values, groups);
    return values;
  }

  private async resolveContext(ticker: string, as_of: string, dependencies: string[]): Promise<EvalContext> {
    if (this.contextProvider) return this.contextProvider(ticker, as_of, dependencies);
    return {
      ticker,
      as_of,
      fields: new Map(dependencies.map((field) => [field, NaN])),
    };
  }
}

export type { AstNode, CompiledFactor, EvalContext };
