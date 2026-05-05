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

CREATE INDEX IF NOT EXISTS idx_fv_date ON factor_values(date, factor_name);
CREATE INDEX IF NOT EXISTS idx_fv_ticker ON factor_values(ticker, date);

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
