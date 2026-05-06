import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

const DEFAULT_USD_TO_CAD = Number(process.env.DEFAULT_USD_TO_CAD || 1.360999);

const getDbPath = () => {
  if (process.env.DIVIDEND_DB_PATH) {
    const explicitDir = path.dirname(process.env.DIVIDEND_DB_PATH);
    if (!fs.existsSync(explicitDir)) {
      fs.mkdirSync(explicitDir, { recursive: true });
    }
    return process.env.DIVIDEND_DB_PATH;
  }

  const appDataPath = process.env.APP_DATA_DIR || path.join(os.homedir(), '.dividend-dashboard');
  const wslWindowsDbPath = '/mnt/c/Users/User/AppData/Roaming/dividend-dashboard/dividend.db';
  if (!process.env.APP_DATA_DIR && fs.existsSync(wslWindowsDbPath)) {
    return wslWindowsDbPath;
  }

  if (!fs.existsSync(appDataPath)) {
    fs.mkdirSync(appDataPath, { recursive: true });
  }
  return path.join(appDataPath, 'dividend.db');
};

let db: Database.Database | null = null;

const hasColumn = (database: Database.Database, table: string, column: string) => {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return columns.some((item) => item.name === column);
};

const tableSql = (database: Database.Database, table: string) => {
  const row = database
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) as { sql?: string } | undefined;
  return row?.sql || '';
};

const migrateDividendEvents = (database: Database.Database) => {
  const sql = tableSql(database, 'dividend_events');
  if (!sql || !/ticker\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(sql)) {
    return;
  }

  database.exec(`
    ALTER TABLE dividend_events RENAME TO dividend_events_old;

    CREATE TABLE dividend_events (
      id TEXT PRIMARY KEY,
      ticker TEXT NOT NULL,
      record_date TEXT,
      ex_dividend_date TEXT NOT NULL,
      payment_date TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'CAD',
      fetched_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    INSERT INTO dividend_events (
      id, ticker, record_date, ex_dividend_date, payment_date, amount, currency, fetched_at, updated_at
    )
    SELECT id, ticker, record_date, ex_dividend_date, payment_date, amount, currency, fetched_at, updated_at
    FROM dividend_events_old;

    DROP TABLE dividend_events_old;
  `);
};

const migratePortfolioHoldings = (database: Database.Database) => {
  const sql = tableSql(database, 'portfolio_holdings');
  if (!sql || /holding_key/i.test(sql)) {
    return;
  }

  database.exec(`
    ALTER TABLE portfolio_holdings RENAME TO portfolio_holdings_old;

    CREATE TABLE portfolio_holdings (
      id TEXT PRIMARY KEY,
      holding_key TEXT NOT NULL UNIQUE,
      ticker TEXT NOT NULL,
      security_id TEXT,
      shares REAL NOT NULL DEFAULT 0,
      cost_basis REAL,
      market_value REAL,
      currency TEXT DEFAULT 'CAD',
      owner TEXT DEFAULT 'me',
      account_id TEXT,
      account_name TEXT,
      allocation_target REAL,
      source TEXT DEFAULT 'manual',
      updated_at INTEGER NOT NULL
    );

    INSERT INTO portfolio_holdings (
      id, holding_key, ticker, security_id, shares, cost_basis, market_value, currency, owner, account_id, account_name, allocation_target, source, updated_at
    )
    SELECT
      id,
      COALESCE(account_name, 'manual') || ':' || ticker,
      ticker,
      NULL,
      shares,
      cost_basis,
      market_value,
      currency,
      'me',
      NULL,
      account_name,
      allocation_target,
      source,
      updated_at
    FROM portfolio_holdings_old;

    DROP TABLE portfolio_holdings_old;
  `);
};

const ensureColumn = (database: Database.Database, table: string, column: string, definition: string) => {
  if (!hasColumn(database, table, column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
};

export function initializeDb() {
  if (db) return db;

  db = new Database(getDbPath());
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS dividend_events (
      id TEXT PRIMARY KEY,
      ticker TEXT NOT NULL,
      record_date TEXT,
      ex_dividend_date TEXT NOT NULL,
      payment_date TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'CAD',
      fetched_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dividends (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      "transaction" TEXT NOT NULL,
      description TEXT,
      amount REAL NOT NULL,
      balance REAL,
      currency TEXT DEFAULT 'CAD',
      ticker TEXT,
      account TEXT,
      source_file TEXT,
      created_at TEXT,
      UNIQUE(date, "transaction", description, amount, currency, ticker, account, source_file)
    );

    CREATE TABLE IF NOT EXISTS trade_schedules (
      id TEXT PRIMARY KEY,
      ticker TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('BUY', 'SELL')),
      planned_date TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      target_price REAL,
      notes TEXT,
      google_calendar_event_id TEXT,
      status TEXT DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'CANCELLED')),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS portfolio_holdings (
      id TEXT PRIMARY KEY,
      holding_key TEXT NOT NULL UNIQUE,
      ticker TEXT NOT NULL,
      security_id TEXT,
      shares REAL NOT NULL DEFAULT 0,
      cost_basis REAL,
      market_value REAL,
      currency TEXT DEFAULT 'CAD',
      owner TEXT DEFAULT 'me',
      account_id TEXT,
      account_name TEXT,
      allocation_target REAL,
      source TEXT DEFAULT 'manual',
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wealthsimple_accounts (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL UNIQUE,
      owner TEXT DEFAULT 'me',
      name TEXT,
      number TEXT,
      account_type TEXT,
      currency TEXT,
      net_liquidation_value REAL,
      raw_data TEXT,
      synced_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wealthsimple_activities (
      id TEXT PRIMARY KEY,
      activity_id TEXT NOT NULL UNIQUE,
      owner TEXT DEFAULT 'me',
      account_id TEXT,
      occurred_at TEXT,
      type TEXT,
      subtype TEXT,
      description TEXT,
      amount REAL,
      currency TEXT,
      symbol TEXT,
      raw_data TEXT,
      synced_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wealthsimple_dividends (
      id TEXT PRIMARY KEY,
      activity_id TEXT UNIQUE,
      owner TEXT DEFAULT 'me',
      account_id TEXT,
      occurred_at TEXT,
      ticker TEXT,
      amount REAL,
      currency TEXT,
      description TEXT,
      raw_data TEXT,
      synced_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wealthsimple_net_worth (
      id TEXT PRIMARY KEY,
      account_id TEXT,
      owner TEXT DEFAULT 'me',
      snapshot_date TEXT NOT NULL,
      net_liquidation_value REAL,
      net_deposits REAL,
      currency TEXT DEFAULT 'CAD',
      raw_data TEXT,
      synced_at INTEGER NOT NULL,
      UNIQUE(account_id, snapshot_date)
    );

    CREATE TABLE IF NOT EXISTS wealthsimple_sync_state (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      message TEXT,
      last_synced_at INTEGER,
      raw_data TEXT
    );

    CREATE TABLE IF NOT EXISTS spending_categories (
      id TEXT PRIMARY KEY,
      category_name TEXT NOT NULL,
      emoji TEXT DEFAULT 'CARD',
      keywords TEXT NOT NULL,
      monthly_budget REAL,
      color TEXT DEFAULT '#64748b',
      expense_kind TEXT DEFAULT 'discretionary' CHECK (expense_kind IN ('fixed', 'discretionary')),
      is_essential INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS spending_transactions (
      id TEXT PRIMARY KEY,
      account_type TEXT NOT NULL CHECK (account_type IN ('credit_card', 'chequing')),
      account_source TEXT DEFAULT 'unknown',
      source_kind TEXT DEFAULT 'unknown',
      transaction_date TEXT NOT NULL,
      post_date TEXT,
      type TEXT,
      description TEXT NOT NULL,
      normalized_description TEXT DEFAULT '',
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'CAD',
      category TEXT,
      merchant TEXT,
      raw_data TEXT,
      source_file TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS income_transactions (
      id TEXT PRIMARY KEY,
      account_type TEXT NOT NULL DEFAULT 'chequing',
      account_source TEXT DEFAULT 'unknown',
      source_kind TEXT DEFAULT 'unknown',
      transaction_date TEXT NOT NULL,
      type TEXT,
      description TEXT NOT NULL,
      normalized_description TEXT DEFAULT '',
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'CAD',
      income_category TEXT,
      include_default INTEGER DEFAULT 1,
      raw_data TEXT,
      source_file TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS macro_signals (
      id TEXT PRIMARY KEY,
      signal_type TEXT NOT NULL,
      probability REAL NOT NULL,
      trend TEXT,
      source TEXT NOT NULL,
      data JSON,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bfi_scores (
      id TEXT PRIMARY KEY,
      ticker TEXT NOT NULL UNIQUE,
      overall_score REAL NOT NULL,
      breakdown JSON NOT NULL,
      technical_score REAL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dividend_windows (
      id TEXT PRIMARY KEY,
      ticker TEXT NOT NULL,
      ex_div_date TEXT NOT NULL,
      record_date TEXT,
      payment_date TEXT,
      estimated_amount REAL,
      buy_window_open TEXT NOT NULL,
      buy_window_close TEXT NOT NULL,
      dividend_drop REAL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cash_pool (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'CAD',
      allocated INT DEFAULT 0,
      allocated_to TEXT,
      allocated_at INT,
      created_at INT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS target_allocations (
      ticker TEXT PRIMARY KEY,
      target_pct REAL NOT NULL,
      min_pct REAL,
      max_pct REAL,
      rebalance_threshold REAL DEFAULT 5,
      strategy TEXT
    );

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
  `);

  migrateDividendEvents(db);
  migratePortfolioHoldings(db);
  ensureColumn(db, 'spending_categories', 'expense_kind', "TEXT DEFAULT 'discretionary' CHECK (expense_kind IN ('fixed', 'discretionary'))");
  ensureColumn(db, 'spending_categories', 'is_essential', 'INTEGER DEFAULT 0');
  ensureColumn(db, 'portfolio_holdings', 'holding_key', "TEXT DEFAULT ''");
  ensureColumn(db, 'portfolio_holdings', 'security_id', 'TEXT');
  ensureColumn(db, 'portfolio_holdings', 'owner', "TEXT DEFAULT 'me'");
  ensureColumn(db, 'portfolio_holdings', 'account_id', 'TEXT');
  ensureColumn(db, 'wealthsimple_accounts', 'owner', "TEXT DEFAULT 'me'");
  ensureColumn(db, 'wealthsimple_activities', 'owner', "TEXT DEFAULT 'me'");
  ensureColumn(db, 'wealthsimple_dividends', 'owner', "TEXT DEFAULT 'me'");
  ensureColumn(db, 'wealthsimple_net_worth', 'owner', "TEXT DEFAULT 'me'");
  ensureColumn(db, 'spending_transactions', 'transfer_flag', 'INTEGER DEFAULT 0');
  ensureColumn(db, 'spending_transactions', 'account_source', "TEXT DEFAULT 'unknown'");
  ensureColumn(db, 'spending_transactions', 'source_kind', "TEXT DEFAULT 'unknown'");
  ensureColumn(db, 'spending_transactions', 'normalized_description', "TEXT DEFAULT ''");
  ensureColumn(db, 'income_transactions', 'account_source', "TEXT DEFAULT 'unknown'");
  ensureColumn(db, 'income_transactions', 'source_kind', "TEXT DEFAULT 'unknown'");
  ensureColumn(db, 'income_transactions', 'normalized_description', "TEXT DEFAULT ''");

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_dividend_ticker ON dividend_events(ticker);
    CREATE INDEX IF NOT EXISTS idx_dividend_ex_date ON dividend_events(ex_dividend_date);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_dividend_event_identity
      ON dividend_events(ticker, ex_dividend_date, payment_date, amount);
    CREATE INDEX IF NOT EXISTS idx_trade_planned_date ON trade_schedules(planned_date);
    CREATE INDEX IF NOT EXISTS idx_trade_status ON trade_schedules(status);
    CREATE INDEX IF NOT EXISTS idx_holdings_ticker ON portfolio_holdings(ticker);
    CREATE INDEX IF NOT EXISTS idx_holdings_account ON portfolio_holdings(account_id);
    CREATE INDEX IF NOT EXISTS idx_ws_activities_symbol ON wealthsimple_activities(symbol);
    CREATE INDEX IF NOT EXISTS idx_ws_dividends_ticker ON wealthsimple_dividends(ticker);
    CREATE INDEX IF NOT EXISTS idx_spending_date ON spending_transactions(transaction_date);
    CREATE INDEX IF NOT EXISTS idx_spending_category ON spending_transactions(category);
    CREATE INDEX IF NOT EXISTS idx_spending_account ON spending_transactions(account_type);
    CREATE INDEX IF NOT EXISTS idx_spending_account_source ON spending_transactions(account_source);
    CREATE INDEX IF NOT EXISTS idx_spending_transfer ON spending_transactions(transfer_flag);
    CREATE INDEX IF NOT EXISTS idx_income_date ON income_transactions(transaction_date);
    CREATE INDEX IF NOT EXISTS idx_income_category ON income_transactions(income_category);
    CREATE INDEX IF NOT EXISTS idx_income_account_source ON income_transactions(account_source);
    CREATE INDEX IF NOT EXISTS idx_macro_signal_type ON macro_signals(signal_type);
    CREATE INDEX IF NOT EXISTS idx_bfi_updated_at ON bfi_scores(updated_at);
    CREATE INDEX IF NOT EXISTS idx_dividend_windows_ticker ON dividend_windows(ticker);
    CREATE INDEX IF NOT EXISTS idx_dividend_windows_ex_date ON dividend_windows(ex_div_date);
    CREATE INDEX IF NOT EXISTS idx_cc_nav_analysis_ticker ON cc_nav_analysis(ticker, period_end);
  `);

  seedDefaultCategories();
  seedDefaultPortfolioHoldings();
  return db;
}

export function getDb() {
  if (!db) {
    initializeDb();
  }
  return db!;
}

export const getDatabase = getDb;

export interface DividendEvent {
  id: string;
  ticker: string;
  record_date: string | null;
  ex_dividend_date: string;
  payment_date: string;
  amount: number;
  currency: string;
  fetched_at: number;
  updated_at: number;
}

export interface TradeSchedule {
  id: string;
  ticker: string;
  action: 'BUY' | 'SELL';
  planned_date: string;
  quantity: number;
  target_price: number | null;
  notes: string | null;
  google_calendar_event_id: string | null;
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  created_at: number;
  updated_at: number;
}

export interface PortfolioHolding {
  id: string;
  holding_key?: string;
  ticker: string;
  security_id?: string | null;
  shares: number;
  cost_basis: number | null;
  market_value: number | null;
  currency: string;
  owner?: string;
  account_id?: string | null;
  account_name: string | null;
  allocation_target: number | null;
  source: string;
  updated_at: number;
}

export function upsertDividendEvent(event: Omit<DividendEvent, 'fetched_at' | 'updated_at'>) {
  const database = getDb();
  const now = Date.now();
  return database.prepare(`
    INSERT INTO dividend_events (id, ticker, record_date, ex_dividend_date, payment_date, amount, currency, fetched_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(ticker, ex_dividend_date, payment_date, amount) DO UPDATE SET
      record_date = excluded.record_date,
      currency = excluded.currency,
      updated_at = excluded.updated_at
  `).run(
    event.id,
    event.ticker,
    event.record_date,
    event.ex_dividend_date,
    event.payment_date,
    event.amount,
    event.currency,
    now,
    now,
  );
}

export function getDividendEvent(ticker: string): DividendEvent | null {
  return getDb()
    .prepare('SELECT * FROM dividend_events WHERE ticker = ? ORDER BY ex_dividend_date DESC LIMIT 1')
    .get(ticker) as DividendEvent | null;
}

export function getAllDividendEvents(): DividendEvent[] {
  return getDb()
    .prepare('SELECT * FROM dividend_events ORDER BY ex_dividend_date ASC, payment_date ASC')
    .all() as DividendEvent[];
}

export function getDividendTickers(): string[] {
  const rows = getDb().prepare('SELECT DISTINCT ticker FROM dividend_events ORDER BY ticker ASC').all() as Array<{ ticker: string }>;
  return rows.map((row) => row.ticker);
}

export function createTradeSchedule(schedule: Omit<TradeSchedule, 'created_at' | 'updated_at'>) {
  const now = Date.now();
  return getDb().prepare(`
    INSERT INTO trade_schedules (id, ticker, action, planned_date, quantity, target_price, notes, google_calendar_event_id, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    schedule.id,
    schedule.ticker,
    schedule.action,
    schedule.planned_date,
    schedule.quantity,
    schedule.target_price,
    schedule.notes,
    schedule.google_calendar_event_id,
    schedule.status,
    now,
    now,
  );
}

export function getTradeSchedule(id: string): TradeSchedule | null {
  return getDb().prepare('SELECT * FROM trade_schedules WHERE id = ?').get(id) as TradeSchedule | null;
}

export function getAllTradeSchedules(): TradeSchedule[] {
  return getDb().prepare('SELECT * FROM trade_schedules ORDER BY planned_date ASC').all() as TradeSchedule[];
}

export function updateTradeScheduleStatus(id: string, status: 'PENDING' | 'COMPLETED' | 'CANCELLED') {
  return getDb().prepare('UPDATE trade_schedules SET status = ?, updated_at = ? WHERE id = ?').run(status, Date.now(), id);
}

export function updateTradeScheduleCalendarId(id: string, eventId: string) {
  return getDb().prepare('UPDATE trade_schedules SET google_calendar_event_id = ?, updated_at = ? WHERE id = ?').run(eventId, Date.now(), id);
}

export function deleteTradeSchedule(id: string) {
  return getDb().prepare('DELETE FROM trade_schedules WHERE id = ?').run(id);
}

export function upsertPortfolioHolding(holding: {
  ticker: string;
  holding_key?: string;
  security_id?: string | null;
  shares?: number;
  cost_basis?: number | null;
  market_value?: number | null;
  currency?: string;
  owner?: string;
  account_id?: string | null;
  account_name?: string | null;
  allocation_target?: number | null;
  source?: string;
}) {
  const now = Date.now();
  const id = uuidv4();
  const ticker = holding.ticker.toUpperCase();
  const owner = holding.owner || 'me';
  const holdingKey = holding.holding_key || `${owner}:${holding.account_id || holding.account_name || 'manual'}:${holding.security_id || ticker}`;
  return getDb().prepare(`
    INSERT INTO portfolio_holdings (
      id, holding_key, ticker, security_id, shares, cost_basis, market_value, currency, owner, account_id, account_name, allocation_target, source, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(holding_key) DO UPDATE SET
      ticker = excluded.ticker,
      security_id = excluded.security_id,
      shares = excluded.shares,
      cost_basis = excluded.cost_basis,
      market_value = excluded.market_value,
      currency = excluded.currency,
      owner = excluded.owner,
      account_id = excluded.account_id,
      account_name = excluded.account_name,
      allocation_target = COALESCE(portfolio_holdings.allocation_target, excluded.allocation_target),
      source = excluded.source,
      updated_at = excluded.updated_at
  `).run(
    id,
    holdingKey,
    ticker,
    holding.security_id ?? null,
    holding.shares ?? 0,
    holding.cost_basis ?? null,
    holding.market_value ?? null,
    holding.currency || 'CAD',
    owner,
    holding.account_id ?? null,
    holding.account_name ?? null,
    holding.allocation_target ?? null,
    holding.source || 'manual',
    now,
  );
}

export function getPortfolioHoldings(): PortfolioHolding[] {
  return getDb().prepare('SELECT * FROM portfolio_holdings ORDER BY owner ASC, account_name ASC, ticker ASC').all() as PortfolioHolding[];
}

const seedDefaultPortfolioHoldings = () => {
  const defaults = [
    { ticker: 'XDIV', allocation_target: 40 },
    { ticker: 'XEI', allocation_target: 25 },
    { ticker: 'EIT.UN', allocation_target: 20 },
    { ticker: 'ECHI', allocation_target: 15 },
    { ticker: 'GOOGL', allocation_target: null, currency: 'USD' },
  ];

  const stmt = getDb().prepare(`
    INSERT OR IGNORE INTO portfolio_holdings (
      id, holding_key, ticker, security_id, shares, cost_basis, market_value, currency, owner, account_id, account_name, allocation_target, source, updated_at
    )
    VALUES (?, ?, ?, NULL, 0, NULL, NULL, ?, 'me', NULL, 'Target Portfolio', ?, 'seed', ?)
  `);

  for (const item of defaults) {
    stmt.run(uuidv4(), `seed:${item.ticker}`, item.ticker, item.currency || 'CAD', item.allocation_target, Date.now());
  }
};

type WealthsimpleSyncPayload = {
  owner?: string;
  accounts?: any[];
  holdings?: any[];
  activities?: any[];
  dividends?: any[];
  netWorth?: any[];
  message?: string;
};

const amountValue = (value: any): number | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/[$,\s]/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === 'object') {
    if (typeof value.amount === 'number') return value.amount;
    if (typeof value.cents === 'number') return value.cents / 100;
  }
  return null;
};

const firstText = (item: any, keys: string[]) => {
  for (const key of keys) {
    const value = item?.[key];
    if (value !== null && value !== undefined && String(value).trim()) {
      return String(value).trim();
    }
  }
  return null;
};

const ownerValue = (value: unknown) => {
  const normalized = String(value || 'me').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return normalized || 'me';
};

const isDirectIndexingHolding = (holding: any) => /direct indexing/i.test(String(holding?.account_name || ''));

const portfolioVisibleHoldings = (holdings: any[]) => holdings.filter((holding) => {
  if (holding?.source !== 'wealthsimple') return false;
  if (isDirectIndexingHolding(holding)) return false;
  return true;
}).map((holding) => {
  const seed = holdings.find((item) => item?.source === 'seed' && String(item?.ticker || '').toUpperCase() === String(holding?.ticker || '').toUpperCase());
  return {
    ...holding,
    allocation_target: holding.allocation_target ?? seed?.allocation_target ?? null,
  };
});

export function saveWealthsimpleSnapshot(payload: WealthsimpleSyncPayload) {
  const database = getDb();
  const syncedAt = Date.now();
  const owner = ownerValue(payload.owner);

  const accountStmt = database.prepare(`
    INSERT INTO wealthsimple_accounts (id, account_id, owner, name, number, account_type, currency, net_liquidation_value, raw_data, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET
      owner = excluded.owner,
      name = excluded.name,
      number = excluded.number,
      account_type = excluded.account_type,
      currency = excluded.currency,
      net_liquidation_value = excluded.net_liquidation_value,
      raw_data = excluded.raw_data,
      synced_at = excluded.synced_at
  `);

  const holdingStmt = database.prepare(`
    INSERT INTO portfolio_holdings (id, holding_key, ticker, security_id, shares, cost_basis, market_value, currency, owner, account_id, account_name, allocation_target, source, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'wealthsimple', ?)
    ON CONFLICT(holding_key) DO UPDATE SET
      ticker = excluded.ticker,
      security_id = excluded.security_id,
      shares = excluded.shares,
      cost_basis = excluded.cost_basis,
      market_value = excluded.market_value,
      currency = excluded.currency,
      owner = excluded.owner,
      account_id = excluded.account_id,
      account_name = excluded.account_name,
      source = excluded.source,
      updated_at = excluded.updated_at
  `);

  const activityStmt = database.prepare(`
    INSERT INTO wealthsimple_activities (id, activity_id, owner, account_id, occurred_at, type, subtype, description, amount, currency, symbol, raw_data, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(activity_id) DO UPDATE SET
      owner = excluded.owner,
      account_id = excluded.account_id,
      occurred_at = excluded.occurred_at,
      type = excluded.type,
      subtype = excluded.subtype,
      description = excluded.description,
      amount = excluded.amount,
      currency = excluded.currency,
      symbol = excluded.symbol,
      raw_data = excluded.raw_data,
      synced_at = excluded.synced_at
  `);

  const dividendStmt = database.prepare(`
    INSERT INTO wealthsimple_dividends (id, activity_id, owner, account_id, occurred_at, ticker, amount, currency, description, raw_data, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(activity_id) DO UPDATE SET
      owner = excluded.owner,
      account_id = excluded.account_id,
      occurred_at = excluded.occurred_at,
      ticker = excluded.ticker,
      amount = excluded.amount,
      currency = excluded.currency,
      description = excluded.description,
      raw_data = excluded.raw_data,
      synced_at = excluded.synced_at
  `);

  const netWorthStmt = database.prepare(`
    INSERT INTO wealthsimple_net_worth (id, account_id, owner, snapshot_date, net_liquidation_value, net_deposits, currency, raw_data, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id, snapshot_date) DO UPDATE SET
      owner = excluded.owner,
      net_liquidation_value = excluded.net_liquidation_value,
      net_deposits = excluded.net_deposits,
      currency = excluded.currency,
      raw_data = excluded.raw_data,
      synced_at = excluded.synced_at
  `);

  const transaction = database.transaction(() => {
    database.prepare("DELETE FROM portfolio_holdings WHERE source = 'wealthsimple' AND owner = ?").run(owner);

    for (const account of payload.accounts || []) {
      const accountId = firstText(account, ['id', 'account_id', 'canonicalId']) || uuidv4();
      accountStmt.run(
        uuidv4(),
        accountId,
        owner,
        firstText(account, ['description', 'name', 'label']),
        firstText(account, ['number']),
        firstText(account, ['unifiedAccountType', 'type', 'account_type']),
        firstText(account, ['currency']) || 'CAD',
        amountValue(account?.financials?.currentCombined?.netLiquidationValue) ?? amountValue(account?.netLiquidationValue),
        JSON.stringify(account),
        syncedAt,
      );
    }

    for (const holding of payload.holdings || []) {
      const ticker = firstText(holding, ['ticker', 'symbol', 'stockSymbol', 'securitySymbol']);
      if (!ticker) continue;
      const accountId = firstText(holding, ['accountId', 'account_id']);
      const securityId = firstText(holding, ['securityId', 'security_id']);
      const rawHoldingKey = firstText(holding, ['holdingKey', 'holding_key']) || `${accountId || 'wealthsimple'}:${securityId || ticker}`;
      const holdingKey = `${owner}:${rawHoldingKey}`;
      holdingStmt.run(
        uuidv4(),
        holdingKey,
        ticker.toUpperCase(),
        securityId,
        amountValue(holding?.shares) ?? amountValue(holding?.quantity) ?? 0,
        amountValue(holding?.costBasis) ?? amountValue(holding?.bookValue),
        amountValue(holding?.marketValue) ?? amountValue(holding?.currentValue),
        firstText(holding, ['currency']) || 'CAD',
        owner,
        accountId,
        firstText(holding, ['accountName', 'account_name', 'accountId']),
        syncedAt,
      );
    }

    for (const activity of payload.activities || []) {
      const activityId = firstText(activity, ['canonicalId', 'id', 'activity_id']) || uuidv4();
      const ownerActivityId = `${owner}:${activityId}`;
      const symbol = firstText(activity, ['symbol', 'ticker', 'securitySymbol']);
      const type = firstText(activity, ['type']);
      activityStmt.run(
        uuidv4(),
        ownerActivityId,
        owner,
        firstText(activity, ['accountId', 'account_id']),
        firstText(activity, ['occurredAt', 'date']),
        type,
        firstText(activity, ['subType', 'subtype']),
        firstText(activity, ['description']),
        amountValue(activity?.amount),
        firstText(activity, ['currency']) || 'CAD',
        symbol,
        JSON.stringify(activity),
        syncedAt,
      );

      if ((type || '').toUpperCase().includes('DIV') || /dividend/i.test(firstText(activity, ['description']) || '')) {
        dividendStmt.run(
          uuidv4(),
          ownerActivityId,
          owner,
          firstText(activity, ['accountId', 'account_id']),
          firstText(activity, ['occurredAt', 'date']),
          symbol,
          amountValue(activity?.amount),
          firstText(activity, ['currency']) || 'CAD',
          firstText(activity, ['description']),
          JSON.stringify(activity),
          syncedAt,
        );
      }
    }

    for (const dividend of payload.dividends || []) {
      const activityId = firstText(dividend, ['canonicalId', 'id', 'activity_id']) || uuidv4();
      const ownerActivityId = `${owner}:${activityId}`;
      dividendStmt.run(
        uuidv4(),
        ownerActivityId,
        owner,
        firstText(dividend, ['accountId', 'account_id']),
        firstText(dividend, ['occurredAt', 'date']),
        firstText(dividend, ['ticker', 'symbol', 'securitySymbol']),
        amountValue(dividend?.amount),
        firstText(dividend, ['currency']) || 'CAD',
        firstText(dividend, ['description']),
        JSON.stringify(dividend),
        syncedAt,
      );
    }

    for (const point of payload.netWorth || []) {
      const snapshotDate = firstText(point, ['date', 'snapshot_date']);
      if (!snapshotDate) continue;
      netWorthStmt.run(
        uuidv4(),
        firstText(point, ['accountId', 'account_id']),
        owner,
        snapshotDate,
        amountValue(point?.netLiquidationValueV2) ?? amountValue(point?.netLiquidationValue) ?? amountValue(point?.value),
        amountValue(point?.netDepositsV2) ?? amountValue(point?.netDeposits),
        firstText(point, ['currency']) || 'CAD',
        JSON.stringify(point),
        syncedAt,
      );
    }

    database.prepare(`
      INSERT INTO wealthsimple_sync_state (id, status, message, last_synced_at, raw_data)
      VALUES (?, 'success', ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status = excluded.status,
        message = excluded.message,
        last_synced_at = excluded.last_synced_at,
        raw_data = excluded.raw_data
    `).run(owner, payload.message || 'Wealthsimple sync completed.', syncedAt, JSON.stringify(payload));
  });

  transaction();
}

export function saveWealthsimpleSyncError(message: string, raw?: unknown, owner = 'me') {
  const syncId = ownerValue(owner);
  return getDb().prepare(`
    INSERT INTO wealthsimple_sync_state (id, status, message, last_synced_at, raw_data)
    VALUES (?, 'error', ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      message = excluded.message,
      last_synced_at = excluded.last_synced_at,
      raw_data = excluded.raw_data
  `).run(syncId, message, Date.now(), raw ? JSON.stringify(raw) : null);
}

export interface ActualDividendRow {
  id: string;
  activity_id: string | null;
  owner: string;
  account_id: string | null;
  occurred_at: string | null;
  ticker: string | null;
  amount: number | null;
  currency: string | null;
  description: string | null;
  raw_data: string | null;
  synced_at: number;
}

export function saveActualDividend(dividend: {
  id: string;
  activity_id: string;
  owner?: string;
  account_id?: string | null;
  occurred_at: string;
  ticker?: string | null;
  amount: number;
  currency?: string | null;
  description?: string | null;
  raw_data?: string | null;
}) {
  const owner = ownerValue(dividend.owner);
  const existing = getDb().prepare('SELECT activity_id FROM wealthsimple_dividends WHERE activity_id = ? LIMIT 1').get(dividend.activity_id);
  if (existing) return { changes: 0 };
  return getDb().prepare(`
    INSERT INTO wealthsimple_dividends (id, activity_id, owner, account_id, occurred_at, ticker, amount, currency, description, raw_data, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(activity_id) DO UPDATE SET
      owner = excluded.owner,
      account_id = excluded.account_id,
      occurred_at = excluded.occurred_at,
      ticker = excluded.ticker,
      amount = excluded.amount,
      currency = excluded.currency,
      description = excluded.description,
      raw_data = excluded.raw_data,
      synced_at = excluded.synced_at
  `).run(
    dividend.id,
    dividend.activity_id,
    owner,
    dividend.account_id ?? null,
    dividend.occurred_at,
    dividend.ticker ?? null,
    dividend.amount,
    dividend.currency || 'CAD',
    dividend.description ?? null,
    dividend.raw_data ?? null,
    Date.now(),
  );
}

export function clearStatementDividends() {
  return getDb().prepare("DELETE FROM wealthsimple_dividends WHERE activity_id LIKE 'statement:%'").run();
}

export function getActualDividendRows(): ActualDividendRow[] {
  return getDb()
    .prepare('SELECT * FROM wealthsimple_dividends ORDER BY occurred_at ASC, ticker ASC')
    .all() as ActualDividendRow[];
}

export function getWealthsimpleSummary() {
  const database = getDb();
  const accounts = database.prepare('SELECT * FROM wealthsimple_accounts ORDER BY owner ASC, name ASC').all();
  const holdings = portfolioVisibleHoldings(getPortfolioHoldings());
  const dividends = database.prepare('SELECT * FROM wealthsimple_dividends ORDER BY occurred_at DESC LIMIT 1000').all();
  const netWorth = database.prepare('SELECT * FROM wealthsimple_net_worth ORDER BY snapshot_date DESC LIMIT 180').all();
  const syncStates = database.prepare("SELECT * FROM wealthsimple_sync_state WHERE id IN ('me', 'spouse') ORDER BY id ASC").all();
  const syncState = database.prepare("SELECT * FROM wealthsimple_sync_state WHERE id = 'me'").get() || syncStates[0] || null;
  return { accounts, holdings, dividends, netWorth, syncState, syncStates };
}

export interface SpendingCategory {
  id: string;
  category_name: string;
  emoji: string;
  keywords: string;
  monthly_budget: number | null;
  color: string;
  expense_kind: 'fixed' | 'discretionary';
  is_essential: number;
  is_active: number;
}

export interface SpendingTransaction {
  id: string;
  account_type: 'credit_card' | 'chequing';
  account_source: string;
  source_kind: string;
  transaction_date: string;
  post_date: string | null;
  type: string;
  description: string;
  normalized_description: string;
  amount: number;
  currency: string;
  category: string | null;
  merchant: string | null;
  raw_data: string | null;
  source_file: string | null;
  transfer_flag: number;
  created_at: number;
}

export interface IncomeTransaction {
  id: string;
  account_type: 'chequing';
  account_source: string;
  source_kind: string;
  transaction_date: string;
  type: string;
  description: string;
  normalized_description: string;
  amount: number;
  currency: string;
  income_category: string | null;
  include_default: number;
  raw_data: string | null;
  source_file: string | null;
  created_at: number;
}

const ACCOUNT_SOURCE_LABELS: Record<string, string> = {
  td_visa_6670: 'TD Visa 6670',
  wealthsimple_credit_card: 'Wealthsimple Credit Card',
  wealthsimple_chequing: 'Wealthsimple Chequing',
  td_chequing_1328: 'TD Chequing 1328',
  dividend_actual: 'Actual Stock Dividends',
  unknown: 'Unknown account',
};

const accountSourceLabel = (source: string | null | undefined) => ACCOUNT_SOURCE_LABELS[source || 'unknown'] || source || 'Unknown account';

const DEFAULT_CATEGORIES: Omit<SpendingCategory, 'id'>[] = [
  { category_name: '餐饮', emoji: '🍜', keywords: JSON.stringify(['RESTAURANT', 'BISTRO', 'BURRITO', 'SUSHI', 'RAMEN', 'COFFEE', 'STARBUCKS', 'TIM HORTON', 'MCDONALD', 'KFC', 'PIZZA', 'TAO BISTRO', 'FAT BASTARD', 'FOOD', 'CAFE', 'BAKERY', 'DINING']), monthly_budget: null, color: '#ea580c', expense_kind: 'discretionary', is_essential: 0, is_active: 1 },
  { category_name: '购物', emoji: '🛍️', keywords: JSON.stringify(['AMAZON', 'AMZN', 'WALMART', 'COSTCO', 'SHOP', 'MALL', 'STORE', 'TARGET']), monthly_budget: null, color: '#2563eb', expense_kind: 'discretionary', is_essential: 0, is_active: 1 },
  { category_name: '交通', emoji: '🚗', keywords: JSON.stringify(['GAS', 'SHELL', 'ESSO', 'PETRO', 'UBER', 'TRANSIT', 'PARKING', 'PARKADE', 'TOLL', 'ENBRIDGE']), monthly_budget: null, color: '#0891b2', expense_kind: 'fixed', is_essential: 1, is_active: 1 },
  { category_name: '住房', emoji: '🏠', keywords: JSON.stringify(['HYDRO', 'TORONTO HYDRO', 'RENT', 'MORTGAGE', 'PROPERTY TAX']), monthly_budget: null, color: '#7c3aed', expense_kind: 'fixed', is_essential: 1, is_active: 1 },
  { category_name: '宠物', emoji: '🐾', keywords: JSON.stringify(['PET VALU', 'PETSMART', 'VET', 'GROOM', 'PET']), monthly_budget: null, color: '#059669', expense_kind: 'discretionary', is_essential: 0, is_active: 1 },
  { category_name: '娱乐', emoji: '🎮', keywords: JSON.stringify(['NETFLIX', 'SPOTIFY', 'DISNEY', 'GAME', 'CINEMA', 'THEATRE']), monthly_budget: null, color: '#ca8a04', expense_kind: 'discretionary', is_essential: 0, is_active: 1 },
  { category_name: '旅行', emoji: '✈️', keywords: JSON.stringify(['AIRBNB', 'HOTEL', 'AIRLINE', 'FLIGHT', 'EXPEDIA', 'BOOKING']), monthly_budget: null, color: '#0f766e', expense_kind: 'discretionary', is_essential: 0, is_active: 1 },
  { category_name: '医疗', emoji: '💊', keywords: JSON.stringify(['PHARMACY', 'DRUG', 'CLINIC', 'DENTAL', 'DOCTOR', 'HOSPITAL', 'SHOPPERS']), monthly_budget: null, color: '#dc2626', expense_kind: 'fixed', is_essential: 1, is_active: 1 },
  { category_name: '订阅', emoji: '📋', keywords: JSON.stringify(['SUBSCRIPTION', 'MEMBERSHIP', 'PATREON', 'ONEDRIVE', 'ICLOUD']), monthly_budget: null, color: '#475569', expense_kind: 'discretionary', is_essential: 0, is_active: 1 },
  { category_name: '转账', emoji: '💰', keywords: JSON.stringify(['TRANSFER', 'EFT', 'DEPOSIT', 'PAYMENT']), monthly_budget: null, color: '#9333ea', expense_kind: 'fixed', is_essential: 1, is_active: 1 },
  { category_name: '其他', emoji: '📦', keywords: JSON.stringify([]), monthly_budget: null, color: '#64748b', expense_kind: 'discretionary', is_essential: 0, is_active: 1 },
];

export function seedDefaultCategories() {
  const database = getDb();
  const existing = database.prepare('SELECT COUNT(*) as count FROM spending_categories').get() as { count: number };
  if (existing.count > 0) return;

  const stmt = database.prepare(`
    INSERT INTO spending_categories (id, category_name, emoji, keywords, monthly_budget, color, expense_kind, is_essential, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const cat of DEFAULT_CATEGORIES) {
    stmt.run(uuidv4(), cat.category_name, cat.emoji, cat.keywords, cat.monthly_budget, cat.color, cat.expense_kind, cat.is_essential, cat.is_active);
  }
}

export function getSpendingCategories(): SpendingCategory[] {
  return getDb()
    .prepare('SELECT * FROM spending_categories ORDER BY is_active DESC, category_name ASC')
    .all() as SpendingCategory[];
}

export function upsertSpendingCategory(cat: {
  id?: string;
  category_name: string;
  emoji: string;
  keywords: string;
  monthly_budget?: number | null;
  color: string;
  expense_kind?: 'fixed' | 'discretionary';
  is_essential?: number;
  is_active?: number;
}) {
  const id = cat.id || uuidv4();
  getDb().prepare(`
    INSERT INTO spending_categories (id, category_name, emoji, keywords, monthly_budget, color, expense_kind, is_essential, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      category_name = excluded.category_name,
      emoji = excluded.emoji,
      keywords = excluded.keywords,
      monthly_budget = excluded.monthly_budget,
      color = excluded.color,
      expense_kind = excluded.expense_kind,
      is_essential = excluded.is_essential,
      is_active = excluded.is_active
  `).run(
    id,
    cat.category_name,
    cat.emoji,
    cat.keywords,
    cat.monthly_budget ?? null,
    cat.color,
    cat.expense_kind || 'discretionary',
    cat.is_essential ?? (cat.expense_kind === 'fixed' ? 1 : 0),
    cat.is_active ?? 1,
  );
  return id;
}

export function deleteSpendingCategory(id: string) {
  return getDb().prepare('DELETE FROM spending_categories WHERE id = ?').run(id);
}

export interface MacroSignalRow {
  id: string;
  signal_type: string;
  probability: number;
  trend: string | null;
  source: string;
  data: string | null;
  created_at: number;
}

export interface BfiScoreRow {
  id: string;
  ticker: string;
  overall_score: number;
  breakdown: string;
  technical_score: number | null;
  updated_at: number;
}

export interface DividendWindowRow {
  id: string;
  ticker: string;
  ex_div_date: string;
  record_date: string | null;
  payment_date: string | null;
  estimated_amount: number | null;
  buy_window_open: string;
  buy_window_close: string;
  dividend_drop: number | null;
  status: string;
  created_at: number;
}

export interface TargetAllocationRow {
  ticker: string;
  target_pct: number;
  min_pct: number | null;
  max_pct: number | null;
  rebalance_threshold: number;
  strategy: string | null;
}

export function upsertMacroSignal(signal: Omit<MacroSignalRow, 'created_at'>) {
  const now = Date.now();
  return getDb().prepare(`
    INSERT INTO macro_signals (id, signal_type, probability, trend, source, data, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      signal_type = excluded.signal_type,
      probability = excluded.probability,
      trend = excluded.trend,
      source = excluded.source,
      data = excluded.data,
      created_at = excluded.created_at
  `).run(signal.id, signal.signal_type, signal.probability, signal.trend, signal.source, signal.data, now);
}

export function getMacroSignals(): MacroSignalRow[] {
  return getDb().prepare('SELECT * FROM macro_signals ORDER BY created_at DESC, signal_type ASC').all() as MacroSignalRow[];
}

export function upsertBfiScore(score: Omit<BfiScoreRow, 'updated_at'>) {
  return getDb().prepare(`
    INSERT INTO bfi_scores (id, ticker, overall_score, breakdown, technical_score, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(ticker) DO UPDATE SET
      overall_score = excluded.overall_score,
      breakdown = excluded.breakdown,
      technical_score = excluded.technical_score,
      updated_at = excluded.updated_at
  `).run(score.id, score.ticker.toUpperCase(), score.overall_score, score.breakdown, score.technical_score, Date.now());
}

export function getBfiScores(): BfiScoreRow[] {
  return getDb().prepare('SELECT * FROM bfi_scores ORDER BY overall_score DESC, ticker ASC').all() as BfiScoreRow[];
}

export function getBfiScore(ticker: string): BfiScoreRow | null {
  return getDb().prepare('SELECT * FROM bfi_scores WHERE ticker = ?').get(ticker.toUpperCase()) as BfiScoreRow | null;
}

export function upsertDividendWindow(window: Omit<DividendWindowRow, 'created_at'>) {
  return getDb().prepare(`
    INSERT INTO dividend_windows (
      id, ticker, ex_div_date, record_date, payment_date, estimated_amount, buy_window_open, buy_window_close, dividend_drop, status, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      ticker = excluded.ticker,
      ex_div_date = excluded.ex_div_date,
      record_date = excluded.record_date,
      payment_date = excluded.payment_date,
      estimated_amount = excluded.estimated_amount,
      buy_window_open = excluded.buy_window_open,
      buy_window_close = excluded.buy_window_close,
      dividend_drop = excluded.dividend_drop,
      status = excluded.status
  `).run(
    window.id,
    window.ticker.toUpperCase(),
    window.ex_div_date,
    window.record_date,
    window.payment_date,
    window.estimated_amount,
    window.buy_window_open,
    window.buy_window_close,
    window.dividend_drop,
    window.status,
    Date.now(),
  );
}

export function getDividendWindows(): DividendWindowRow[] {
  return getDb().prepare('SELECT * FROM dividend_windows ORDER BY ex_div_date ASC, ticker ASC').all() as DividendWindowRow[];
}

export function getTargetAllocations(): TargetAllocationRow[] {
  return getDb().prepare('SELECT * FROM target_allocations ORDER BY ticker ASC').all() as TargetAllocationRow[];
}

export function upsertTargetAllocation(target: TargetAllocationRow) {
  return getDb().prepare(`
    INSERT INTO target_allocations (ticker, target_pct, min_pct, max_pct, rebalance_threshold, strategy)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(ticker) DO UPDATE SET
      target_pct = excluded.target_pct,
      min_pct = excluded.min_pct,
      max_pct = excluded.max_pct,
      rebalance_threshold = excluded.rebalance_threshold,
      strategy = excluded.strategy
  `).run(
    target.ticker.toUpperCase(),
    target.target_pct,
    target.min_pct,
    target.max_pct,
    target.rebalance_threshold,
    target.strategy,
  );
}

export function saveSpendingTransaction(tx: Omit<SpendingTransaction, 'created_at'>) {
  const existing = getDb().prepare(`
    SELECT id FROM spending_transactions
    WHERE account_type = ?
      AND account_source = ?
      AND transaction_date = ?
      AND COALESCE(post_date, '') = COALESCE(?, '')
      AND type = ?
      AND normalized_description = ?
      AND amount = ?
      AND currency = ?
    LIMIT 1
  `).get(tx.account_type, tx.account_source || 'unknown', tx.transaction_date, tx.post_date, tx.type, tx.normalized_description || tx.description, tx.amount, tx.currency);
  if (existing) return { changes: 0 };

  const now = Date.now();
  return getDb().prepare(`
    INSERT OR IGNORE INTO spending_transactions (
      id, account_type, account_source, source_kind, transaction_date, post_date, type, description, normalized_description,
      amount, currency, category, merchant, raw_data, source_file, transfer_flag, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    tx.id,
    tx.account_type,
    tx.account_source || 'unknown',
    tx.source_kind || 'unknown',
    tx.transaction_date,
    tx.post_date,
    tx.type,
    tx.description,
    tx.normalized_description || tx.description,
    tx.amount,
    tx.currency,
    tx.category,
    tx.merchant,
    tx.raw_data,
    tx.source_file,
    tx.transfer_flag || 0,
    now,
  );
}

export function dedupeSpendingTransactions() {
  return getDb().prepare(`
    DELETE FROM spending_transactions
    WHERE rowid NOT IN (
      SELECT MIN(rowid)
      FROM spending_transactions
      GROUP BY
        account_type,
        account_source,
        transaction_date,
        COALESCE(post_date, ''),
        type,
        normalized_description,
        amount,
        currency
    )
  `).run();
}

export function saveIncomeTransaction(tx: Omit<IncomeTransaction, 'created_at'>) {
  const existing = getDb().prepare(`
    SELECT id FROM income_transactions
    WHERE account_type = ?
      AND account_source = ?
      AND transaction_date = ?
      AND type = ?
      AND normalized_description = ?
      AND amount = ?
      AND currency = ?
    LIMIT 1
  `).get(tx.account_type, tx.account_source || 'unknown', tx.transaction_date, tx.type, tx.normalized_description || tx.description, tx.amount, tx.currency);
  if (existing) return { changes: 0 };

  return getDb().prepare(`
    INSERT OR IGNORE INTO income_transactions (
      id, account_type, account_source, source_kind, transaction_date, type, description, normalized_description,
      amount, currency, income_category, include_default, raw_data, source_file, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    tx.id,
    tx.account_type,
    tx.account_source || 'unknown',
    tx.source_kind || 'unknown',
    tx.transaction_date,
    tx.type,
    tx.description,
    tx.normalized_description || tx.description,
    tx.amount,
    tx.currency,
    tx.income_category,
    tx.include_default,
    tx.raw_data,
    tx.source_file,
    Date.now(),
  );
}

export function dedupeIncomeTransactions() {
  return getDb().prepare(`
    DELETE FROM income_transactions
    WHERE rowid NOT IN (
      SELECT MIN(rowid)
      FROM income_transactions
      GROUP BY
        account_type,
        account_source,
        transaction_date,
        type,
        normalized_description,
        amount,
        currency
    )
  `).run();
}

export function getSpendingAvailableMonths(): string[] {
  return (getDb().prepare(`
    SELECT DISTINCT substr(transaction_date, 1, 7) as month
    FROM spending_transactions
    WHERE COALESCE(transfer_flag, 0) = 0
      AND transaction_date IS NOT NULL
      AND transaction_date != ''
    ORDER BY month ASC
  `).all() as Array<{ month: string }>)
    .map((row) => row.month)
    .filter(Boolean);
}

export function getSpendingTransactions(filter: { month?: string; account_type?: string; category?: string; page?: number; limit?: number } = {}): { transactions: SpendingTransaction[]; total: number } {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filter.month) {
    conditions.push('transaction_date LIKE ?');
    params.push(`${filter.month}%`);
  }
  if (filter.account_type) {
    conditions.push('account_type = ?');
    params.push(filter.account_type);
  }
  if (filter.category) {
    conditions.push('category = ?');
    params.push(filter.category);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = (getDb().prepare(`SELECT COUNT(*) as count FROM spending_transactions ${where}`).get(...params) as { count: number }).count;
  const page = filter.page || 1;
  const limit = filter.limit || 50;
  const offset = (page - 1) * limit;
  const transactions = getDb()
    .prepare(`SELECT * FROM spending_transactions ${where} ORDER BY transaction_date DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as SpendingTransaction[];

  return { transactions, total };
}

export function getSpendingCategoryDetail(category: string, month?: string): { category: string; transactions: SpendingTransaction[]; total: number; transferTotal: number } {
  const conditions = ['category = ?'];
  const params: unknown[] = [category];
  if (month) {
    conditions.push('transaction_date LIKE ?');
    params.push(`${month}%`);
  }
  const where = `WHERE ${conditions.join(' AND ')}`;
  const rows = getDb()
    .prepare(`SELECT * FROM spending_transactions ${where} ORDER BY transaction_date DESC, amount DESC`)
    .all(...params) as SpendingTransaction[];
  return {
    category,
    transactions: rows,
    total: rows.filter((row) => !row.transfer_flag).reduce((sum, row) => sum + Math.abs(row.amount), 0),
    transferTotal: rows.filter((row) => row.transfer_flag).reduce((sum, row) => sum + Math.abs(row.amount), 0),
  };
}

export function reclassifySpendingTransaction(id: string, category: string, transferFlag?: number) {
  return getDb().prepare(`
    UPDATE spending_transactions
    SET category = ?, transfer_flag = COALESCE(?, transfer_flag)
    WHERE id = ?
  `).run(category, transferFlag ?? null, id);
}

const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export function getSpendingAnalysis(month?: string): {
  selectedMonth: string;
  availableMonths: string[];
  latestMonthWithData: string | null;
  totalSpending: number;
  byCategory: Array<{ category: string; emoji: string; amount: number; count: number; percentage: number; budget: number | null; budgetUsed: number | null; budgetStatus: 'none' | 'ok' | 'warning' | 'over'; expenseKind: 'fixed' | 'discretionary'; isEssential: number }>;
  monthlyTrend: Array<{
    month: string;
    total: number;
    tdVisa: number;
    wealthsimpleCreditCard: number;
    wealthsimpleChequing: number;
    tdChequing: number;
    otherAccounts: number;
    accountBreakdown: Array<{ accountSource: string; label: string; amount: number }>;
    previousYearTotal: number;
  }>;
  accountTotals: Array<{ accountSource: string; label: string; amount: number; percentage: number }>;
  topMerchants: Array<{ merchant: string; amount: number; count: number; category: string | null }>;
  vsPreviousMonth: { change: number; percentage: number } | null;
  yearOverYear: { lastYearMonth: string; current: number; previous: number; change: number; percentage: number } | null;
  fixedVsDiscretionary: Array<{ expenseKind: 'fixed' | 'discretionary'; amount: number; percentage: number }>;
  savingsSuggestions: Array<{ merchant: string; category: string | null; amount: number; count: number; reason: string }>;
} {
  dedupeSpendingTransactions();
  const database = getDb();
  const availableMonths = getSpendingAvailableMonths();
  const latestMonthWithData = availableMonths[availableMonths.length - 1] || null;
  const targetMonth = month || latestMonthWithData || new Date().toISOString().slice(0, 7);
  const [year, oneBasedMonth] = targetMonth.split('-').map(Number);
  const prevMonth = monthKey(new Date(year, oneBasedMonth - 2, 1));
  const lastYearMonth = monthKey(new Date(year - 1, oneBasedMonth - 1, 1));

  const monthTotal = (ym: string, accountSource?: string) => {
    const accountClause = accountSource ? ' AND account_source = ?' : '';
    const params = accountSource ? [`${ym}%`, accountSource] : [`${ym}%`];
    return (database.prepare(
      `SELECT COALESCE(SUM(ABS(amount)), 0) as total FROM spending_transactions WHERE transaction_date LIKE ? AND COALESCE(transfer_flag, 0) = 0${accountClause}`,
    ).get(...params) as { total: number }).total;
  };

  const currentTotal = monthTotal(targetMonth);
  const previousTotal = monthTotal(prevMonth);
  const lastYearTotal = monthTotal(lastYearMonth);

  const byCategory = database.prepare(`
    SELECT
      COALESCE(st.category, '其他') as category,
      COALESCE(sc.emoji, '📦') as emoji,
      COALESCE(SUM(ABS(st.amount)), 0) as amount,
      COUNT(*) as count,
      sc.monthly_budget as budget,
      COALESCE(sc.expense_kind, 'discretionary') as expenseKind,
      COALESCE(sc.is_essential, CASE WHEN sc.expense_kind = 'fixed' THEN 1 ELSE 0 END) as isEssential
    FROM spending_transactions st
    LEFT JOIN spending_categories sc ON st.category = sc.category_name
    WHERE st.transaction_date LIKE ? AND COALESCE(st.transfer_flag, 0) = 0
    GROUP BY COALESCE(st.category, '其他')
    ORDER BY amount DESC
  `).all(`${targetMonth}%`) as Array<{ category: string; emoji: string; amount: number; count: number; budget: number | null; expenseKind: 'fixed' | 'discretionary'; isEssential: number }>;

  const totalForPercentage = currentTotal || 1;
  const byCategoryWithStatus = byCategory.map((item) => {
    const budgetUsed = item.budget && item.budget > 0 ? Math.round((item.amount / item.budget) * 100) : null;
    const budgetStatus = !budgetUsed ? 'none' : budgetUsed >= 100 ? 'over' : budgetUsed >= 80 ? 'warning' : 'ok';
    return {
      ...item,
      percentage: Math.round((item.amount / totalForPercentage) * 100),
      budgetUsed,
      budgetStatus: budgetStatus as 'none' | 'ok' | 'warning' | 'over',
    };
  });

  const accountSources = ['td_visa_6670', 'wealthsimple_credit_card', 'wealthsimple_chequing', 'td_chequing_1328'];
  const accountSourceSet = new Set(accountSources);
  const accountTotal = (ym: string, source: string) => monthTotal(ym, source);
  const otherAccountTotal = (ym: string) => (database.prepare(`
    SELECT COALESCE(SUM(ABS(amount)), 0) as total
    FROM spending_transactions
    WHERE transaction_date LIKE ?
      AND COALESCE(transfer_flag, 0) = 0
      AND COALESCE(account_source, 'unknown') NOT IN (${accountSources.map(() => '?').join(', ')})
  `).get(`${ym}%`, ...accountSources) as { total: number }).total;

  const trendData: Array<{
    month: string;
    total: number;
    tdVisa: number;
    wealthsimpleCreditCard: number;
    wealthsimpleChequing: number;
    tdChequing: number;
    otherAccounts: number;
    accountBreakdown: Array<{ accountSource: string; label: string; amount: number }>;
    previousYearTotal: number;
  }> = [];
  for (let i = 11; i >= 0; i--) {
    const date = new Date(year, oneBasedMonth - 1 - i, 1);
    const ym = monthKey(date);
    const previousYearMonth = monthKey(new Date(date.getFullYear() - 1, date.getMonth(), 1));
    const tdVisa = accountTotal(ym, 'td_visa_6670');
    const wealthsimpleCreditCard = accountTotal(ym, 'wealthsimple_credit_card');
    const wealthsimpleChequing = accountTotal(ym, 'wealthsimple_chequing');
    const tdChequing = accountTotal(ym, 'td_chequing_1328');
    const otherAccounts = otherAccountTotal(ym);
    const accountBreakdown = [
      { accountSource: 'td_visa_6670', label: accountSourceLabel('td_visa_6670'), amount: tdVisa },
      { accountSource: 'wealthsimple_credit_card', label: accountSourceLabel('wealthsimple_credit_card'), amount: wealthsimpleCreditCard },
      { accountSource: 'wealthsimple_chequing', label: accountSourceLabel('wealthsimple_chequing'), amount: wealthsimpleChequing },
      { accountSource: 'td_chequing_1328', label: accountSourceLabel('td_chequing_1328'), amount: tdChequing },
      { accountSource: 'other', label: 'Other accounts', amount: otherAccounts },
    ].filter((item) => item.amount > 0);
    trendData.push({
      month: ym,
      total: tdVisa + wealthsimpleCreditCard + wealthsimpleChequing + tdChequing + otherAccounts,
      tdVisa,
      wealthsimpleCreditCard,
      wealthsimpleChequing,
      tdChequing,
      otherAccounts,
      accountBreakdown,
      previousYearTotal: monthTotal(previousYearMonth),
    });
  }

  const accountTotalsRaw = database.prepare(`
    SELECT COALESCE(account_source, 'unknown') as accountSource, COALESCE(SUM(ABS(amount)), 0) as amount
    FROM spending_transactions
    WHERE transaction_date LIKE ? AND COALESCE(transfer_flag, 0) = 0
    GROUP BY COALESCE(account_source, 'unknown')
    ORDER BY amount DESC
  `).all(`${targetMonth}%`) as Array<{ accountSource: string; amount: number }>;
  const accountTotals = accountTotalsRaw.map((item) => ({
    accountSource: item.accountSource,
    label: accountSourceLabel(item.accountSource),
    amount: Math.round(Number(item.amount || 0) * 100) / 100,
    percentage: currentTotal > 0 ? Math.round((Number(item.amount || 0) / currentTotal) * 100) : 0,
  }));

  const topMerchants = database.prepare(`
    SELECT merchant, SUM(ABS(amount)) as amount, COUNT(*) as count, category
    FROM spending_transactions
    WHERE merchant IS NOT NULL AND transaction_date LIKE ? AND COALESCE(transfer_flag, 0) = 0
    GROUP BY merchant
    ORDER BY amount DESC
    LIMIT 20
  `).all(`${targetMonth}%`) as Array<{ merchant: string; amount: number; count: number; category: string | null }>;

  const fixedVsDiscretionaryRaw = database.prepare(`
    SELECT COALESCE(sc.expense_kind, 'discretionary') as expenseKind, SUM(ABS(st.amount)) as amount
    FROM spending_transactions st
    LEFT JOIN spending_categories sc ON st.category = sc.category_name
    WHERE st.transaction_date LIKE ? AND COALESCE(st.transfer_flag, 0) = 0
    GROUP BY COALESCE(sc.expense_kind, 'discretionary')
  `).all(`${targetMonth}%`) as Array<{ expenseKind: 'fixed' | 'discretionary'; amount: number }>;

  const fixedVsDiscretionary = fixedVsDiscretionaryRaw.map((item) => ({
    ...item,
    percentage: Math.round((item.amount / totalForPercentage) * 100),
  }));

  const savingsSuggestions = database.prepare(`
    SELECT
      merchant,
      category,
      SUM(ABS(amount)) as amount,
      COUNT(*) as count
    FROM spending_transactions
    WHERE merchant IS NOT NULL
      AND transaction_date LIKE ?
      AND COALESCE(transfer_flag, 0) = 0
      AND (
        UPPER(COALESCE(category, '')) IN ('餐饮', '娱乐', '订阅', '购物')
        OR UPPER(merchant) LIKE '%COFFEE%'
        OR UPPER(merchant) LIKE '%STARBUCKS%'
        OR UPPER(merchant) LIKE '%TIM HORTON%'
        OR UPPER(merchant) LIKE '%NETFLIX%'
        OR UPPER(merchant) LIKE '%SPOTIFY%'
      )
    GROUP BY merchant
    HAVING count >= 2 OR amount >= 50
    ORDER BY amount DESC
    LIMIT 8
  `).all(`${targetMonth}%`) as Array<{ merchant: string; category: string | null; amount: number; count: number }>;

  return {
    selectedMonth: targetMonth,
    availableMonths,
    latestMonthWithData,
    totalSpending: currentTotal,
    byCategory: byCategoryWithStatus,
    monthlyTrend: trendData,
    accountTotals,
    topMerchants,
    vsPreviousMonth: previousTotal > 0 ? {
      change: currentTotal - previousTotal,
      percentage: Math.round(((currentTotal - previousTotal) / previousTotal) * 100),
    } : null,
    yearOverYear: lastYearTotal > 0 ? {
      lastYearMonth,
      current: currentTotal,
      previous: lastYearTotal,
      change: currentTotal - lastYearTotal,
      percentage: Math.round(((currentTotal - lastYearTotal) / lastYearTotal) * 100),
    } : null,
    fixedVsDiscretionary,
    savingsSuggestions: savingsSuggestions.map((item) => ({
      ...item,
      reason: item.count >= 4 ? 'Frequent recurring discretionary spend' : 'High discretionary spend this month',
    })),
  };
}

export function getIncomeAnalysis(month?: string, includeDividends = false): {
  month: string;
  includeDividends: boolean;
  totalIncome: number;
  dividendTotal: number;
  rows: Array<{
    id: string;
    date: string;
    source: string;
    accountSource: string;
    accountLabel: string;
    sourceFile: string | null;
    type: string;
    category: string;
    amount: number;
    currency: string;
    included: boolean;
  }>;
  byCategory: Array<{ category: string; amount: number; count: number }>;
  byChannel: Array<{ channel: string; amount: number; count: number }>;
  byAccount: Array<{ accountSource: string; label: string; amount: number; count: number }>;
} {
  dedupeIncomeTransactions();
  const database = getDb();
  const availableMonths = [
    ...new Set([
      ...getSpendingAvailableMonths(),
      ...(database.prepare(`
        SELECT DISTINCT substr(transaction_date, 1, 7) as month
        FROM income_transactions
        WHERE transaction_date IS NOT NULL AND transaction_date != ''
        ORDER BY month ASC
      `).all() as Array<{ month: string }>).map((row) => row.month).filter(Boolean),
    ]),
  ].sort();
  const targetMonth = month || availableMonths[availableMonths.length - 1] || new Date().toISOString().slice(0, 7);

  const baseRows = database.prepare(`
    SELECT *
    FROM income_transactions
    WHERE transaction_date LIKE ?
    ORDER BY transaction_date DESC, amount DESC
  `).all(`${targetMonth}%`) as IncomeTransaction[];

  const rows = baseRows.map((row) => ({
    id: row.id,
    date: row.transaction_date,
    source: row.description,
    accountSource: row.account_source || 'unknown',
    accountLabel: accountSourceLabel(row.account_source),
    sourceFile: row.source_file,
    type: row.type,
    category: row.income_category || 'Other income',
    amount: Number(row.amount || 0),
    currency: row.currency || 'CAD',
    included: true,
  }));

  let dividendTotal = 0;
  if (includeDividends) {
    const dividendRows = database.prepare(`
      SELECT id, occurred_at, ticker, amount, currency, description, raw_data
      FROM wealthsimple_dividends
      WHERE occurred_at LIKE ?
      ORDER BY occurred_at DESC
    `).all(`${targetMonth}%`) as Array<{ id: string; occurred_at: string | null; ticker: string | null; amount: number | null; currency: string | null; description: string | null; raw_data: string | null }>;
    for (const dividend of dividendRows) {
      const amount = Number(dividend.amount || 0);
      if (!amount || !dividend.occurred_at) continue;
      let fxRate = DEFAULT_USD_TO_CAD;
      try {
        const raw = dividend.raw_data ? JSON.parse(dividend.raw_data) as { fxRate?: number } : null;
        if (raw && Number(raw.fxRate) > 0) fxRate = Number(raw.fxRate);
      } catch {
        fxRate = DEFAULT_USD_TO_CAD;
      }
      const cadAmount = (dividend.currency || 'CAD').toUpperCase() === 'USD' ? amount * fxRate : amount;
      dividendTotal += cadAmount;
      rows.push({
        id: `dividend:${dividend.id}`,
        date: dividend.occurred_at,
        source: dividend.ticker || dividend.description || 'Dividend',
        accountSource: 'dividend_actual',
        accountLabel: accountSourceLabel('dividend_actual'),
        sourceFile: 'wealthsimple_dividends',
        type: 'DIVIDEND',
        category: 'Stock dividends',
        amount: Math.round(cadAmount * 100) / 100,
        currency: 'CAD',
        included: true,
      });
    }
  }

  const includedRows = rows.filter((row) => row.included);
  const byCategoryMap = new Map<string, { category: string; amount: number; count: number }>();
  const byAccountMap = new Map<string, { accountSource: string; label: string; amount: number; count: number }>();
  for (const row of includedRows) {
    const current = byCategoryMap.get(row.category) || { category: row.category, amount: 0, count: 0 };
    current.amount += row.amount;
    current.count += 1;
    byCategoryMap.set(row.category, current);

    const account = byAccountMap.get(row.accountSource) || { accountSource: row.accountSource, label: row.accountLabel, amount: 0, count: 0 };
    account.amount += row.amount;
    account.count += 1;
    byAccountMap.set(row.accountSource, account);
  }

  const byCategory = Array.from(byCategoryMap.values())
    .map((item) => ({ ...item, amount: Math.round(item.amount * 100) / 100 }))
    .sort((a, b) => b.amount - a.amount);

  return {
    month: targetMonth,
    includeDividends,
    totalIncome: Math.round(includedRows.reduce((sum, row) => sum + row.amount, 0) * 100) / 100,
    dividendTotal: Math.round(dividendTotal * 100) / 100,
    rows,
    byCategory,
    byChannel: byCategory.map((item) => ({ channel: item.category, amount: item.amount, count: item.count })),
    byAccount: Array.from(byAccountMap.values())
      .map((item) => ({ ...item, amount: Math.round(item.amount * 100) / 100 }))
      .sort((a, b) => b.amount - a.amount),
  };
}

export function clearSpendingTransactions() {
  return getDb().prepare('DELETE FROM spending_transactions').run();
}

export function clearIncomeTransactions() {
  return getDb().prepare('DELETE FROM income_transactions').run();
}
