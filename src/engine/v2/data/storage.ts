import Database from 'better-sqlite3';
import type { MacroPoint, PriceBar } from '../core/slice.ts';
import type { FactorDefinition } from '../factors/registry.ts';

type DatabaseHandle = Database.Database;

interface PriceRow {
  ticker: string;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  adj_close: number;
}

interface MacroRow {
  factor_id: string;
  date: string;
  value: number;
}

interface FactorValueRow {
  factor_name: string;
  ticker: string;
  date: string;
  value: number;
}

interface FactorDefinitionRow {
  name: string;
  expression: string;
  category: FactorDefinition['category'];
  frequency: FactorDefinition['frequency'];
  lookback: number;
  description: string;
  author: string;
  created_at: string;
  enabled: number;
}

export class V2Storage {
  constructor(private readonly db: DatabaseHandle) {}

  static open(path: string): V2Storage {
    return new V2Storage(new Database(path));
  }

  ensureSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS prices (
        ticker TEXT NOT NULL,
        date TEXT NOT NULL,
        open REAL,
        high REAL,
        low REAL,
        close REAL,
        volume INTEGER,
        adj_close REAL,
        PRIMARY KEY (ticker, date)
      );

      CREATE TABLE IF NOT EXISTS macro_series (
        factor_id TEXT NOT NULL,
        date TEXT NOT NULL,
        value REAL NOT NULL,
        source TEXT,
        PRIMARY KEY (factor_id, date)
      );

      CREATE TABLE IF NOT EXISTS factor_values (
        factor_name TEXT NOT NULL,
        ticker TEXT NOT NULL,
        date TEXT NOT NULL,
        value REAL NOT NULL,
        computed_at TEXT NOT NULL,
        PRIMARY KEY (factor_name, ticker, date)
      );

      CREATE TABLE IF NOT EXISTS factor_definitions (
        name TEXT PRIMARY KEY,
        expression TEXT NOT NULL,
        category TEXT NOT NULL,
        frequency TEXT NOT NULL,
        lookback INTEGER NOT NULL,
        description TEXT NOT NULL,
        author TEXT NOT NULL,
        created_at TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1
      );

      CREATE INDEX IF NOT EXISTS idx_prices_date ON prices(date);
      CREATE INDEX IF NOT EXISTS idx_macro_series_date ON macro_series(date, factor_id);
      CREATE INDEX IF NOT EXISTS idx_fv_date ON factor_values(date, factor_name);
      CREATE INDEX IF NOT EXISTS idx_fv_ticker ON factor_values(ticker, date);

      CREATE TABLE IF NOT EXISTS cc_nav_analysis (
        ticker TEXT NOT NULL,
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        report_json TEXT NOT NULL,
        verdict TEXT NOT NULL,
        real_yield_pct REAL NOT NULL,
        nav_erosion_annual_pct REAL NOT NULL,
        data_quality TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (ticker, period_start, period_end)
      );

      CREATE INDEX IF NOT EXISTS idx_cc_nav_analysis_ticker ON cc_nav_analysis(ticker, period_end);
    `);
  }

  getPrices(tickers: string[], start: string, end: string): PriceBar[] {
    if (!tickers.length) return [];
    const placeholders = tickers.map(() => '?').join(',');
    return this.db
      .prepare(`
        SELECT ticker, date, open, high, low, close, volume, adj_close
        FROM prices
        WHERE ticker IN (${placeholders}) AND date BETWEEN ? AND ?
        ORDER BY ticker, date
      `)
      .all(...tickers, start, end) as PriceRow[];
  }

  getMacro(start: string, end: string): MacroPoint[] {
    const rows = this.db
      .prepare('SELECT factor_id, date, value FROM macro_series WHERE date BETWEEN ? AND ? ORDER BY factor_id, date')
      .all(start, end) as MacroRow[];
    return rows.map((row) => ({
      factor_id: row.factor_id,
      value: row.value,
      probability: 0.5,
      trend: 'flat',
    }));
  }

  getFactorValues(names: string[], tickers: string[], date: string): Map<string, Map<string, number>> {
    if (!names.length || !tickers.length) return new Map();
    const namePlaceholders = names.map(() => '?').join(',');
    const tickerPlaceholders = tickers.map(() => '?').join(',');
    const rows = this.db
      .prepare(`
        SELECT factor_name, ticker, date, value
        FROM factor_values
        WHERE factor_name IN (${namePlaceholders}) AND ticker IN (${tickerPlaceholders}) AND date = ?
      `)
      .all(...names, ...tickers, date) as FactorValueRow[];
    const values = new Map<string, Map<string, number>>();
    rows.forEach((row) => {
      values.set(row.factor_name, values.get(row.factor_name) ?? new Map());
      values.get(row.factor_name)?.set(row.ticker, row.value);
    });
    return values;
  }

  saveFactorValues(factorName: string, date: string, values: Map<string, number>): void {
    const stmt = this.db.prepare(`
      INSERT INTO factor_values (factor_name, ticker, date, value, computed_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(factor_name, ticker, date) DO UPDATE SET
        value = excluded.value,
        computed_at = excluded.computed_at
    `);
    const computedAt = new Date().toISOString();
    const tx = this.db.transaction(() => {
      values.forEach((value, ticker) => stmt.run(factorName, ticker, date, value, computedAt));
    });
    tx();
  }

  listFactorDefinitions(enabledOnly = false): FactorDefinition[] {
    const rows = this.db
      .prepare(`SELECT * FROM factor_definitions${enabledOnly ? ' WHERE enabled = 1' : ''} ORDER BY name`)
      .all() as FactorDefinitionRow[];
    return rows.map((row) => ({ ...row, enabled: row.enabled === 1 }));
  }

  saveFactorDefinition(def: FactorDefinition): void {
    this.db
      .prepare(`
        INSERT INTO factor_definitions (
          name, expression, category, frequency, lookback, description, author, created_at, enabled
        ) VALUES (
          @name, @expression, @category, @frequency, @lookback, @description, @author, @created_at, @enabled
        )
        ON CONFLICT(name) DO UPDATE SET
          expression = excluded.expression,
          category = excluded.category,
          frequency = excluded.frequency,
          lookback = excluded.lookback,
          description = excluded.description,
          author = excluded.author,
          created_at = excluded.created_at,
          enabled = excluded.enabled
      `)
      .run({ ...def, enabled: def.enabled ? 1 : 0 });
  }
}
