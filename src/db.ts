import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import os from 'os';

// 数据库文件位置 - 用户目录
const getDbPath = () => {
  const appDataPath = process.env.APP_DATA_DIR || path.join(os.homedir(), '.dividend-dashboard');
  if (!fs.existsSync(appDataPath)) {
    fs.mkdirSync(appDataPath, { recursive: true });
  }
  return path.join(appDataPath, 'dividend.db');
};

let db: Database.Database | null = null;

export function initializeDb() {
  if (db) return db;
  
  const dbPath = getDbPath();
  db = new Database(dbPath);
  
  // 创建表
  db.exec(`
    -- 分红日期表
    CREATE TABLE IF NOT EXISTS dividend_events (
      id TEXT PRIMARY KEY,
      ticker TEXT NOT NULL UNIQUE,
      record_date TEXT,
      ex_dividend_date TEXT NOT NULL,
      payment_date TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'CAD',
      fetched_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- 交易计划表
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

    -- 创建索引以加快查询
    CREATE INDEX IF NOT EXISTS idx_dividend_ticker ON dividend_events(ticker);
    CREATE INDEX IF NOT EXISTS idx_trade_planned_date ON trade_schedules(planned_date);
    CREATE INDEX IF NOT EXISTS idx_trade_status ON trade_schedules(status);
  `);
  
  return db;
}

export function getDb() {
  if (!db) {
    initializeDb();
  }
  return db!;
}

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

// 分红事件操作
export function upsertDividendEvent(event: Omit<DividendEvent, 'fetched_at' | 'updated_at'>) {
  const db = getDb();
  const now = Date.now();
  const stmt = db.prepare(`
    INSERT INTO dividend_events (id, ticker, record_date, ex_dividend_date, payment_date, amount, currency, fetched_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(ticker) DO UPDATE SET
      record_date = excluded.record_date,
      ex_dividend_date = excluded.ex_dividend_date,
      payment_date = excluded.payment_date,
      amount = excluded.amount,
      currency = excluded.currency,
      updated_at = excluded.updated_at
  `);
  
  return stmt.run(
    event.id,
    event.ticker,
    event.record_date,
    event.ex_dividend_date,
    event.payment_date,
    event.amount,
    event.currency,
    now,
    now
  );
}

export function getDividendEvent(ticker: string): DividendEvent | null {
  const db = getDb();
  const stmt = db.prepare('SELECT * FROM dividend_events WHERE ticker = ?');
  return stmt.get(ticker) as DividendEvent | null;
}

export function getAllDividendEvents(): DividendEvent[] {
  const db = getDb();
  const stmt = db.prepare('SELECT * FROM dividend_events ORDER BY payment_date ASC');
  return stmt.all() as DividendEvent[];
}

// 交易计划操作
export function createTradeSchedule(schedule: Omit<TradeSchedule, 'created_at' | 'updated_at'>) {
  const db = getDb();
  const now = Date.now();
  const stmt = db.prepare(`
    INSERT INTO trade_schedules (id, ticker, action, planned_date, quantity, target_price, notes, google_calendar_event_id, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  
  return stmt.run(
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
    now
  );
}

export function getTradeSchedule(id: string): TradeSchedule | null {
  const db = getDb();
  const stmt = db.prepare('SELECT * FROM trade_schedules WHERE id = ?');
  return stmt.get(id) as TradeSchedule | null;
}

export function getAllTradeSchedules(): TradeSchedule[] {
  const db = getDb();
  const stmt = db.prepare('SELECT * FROM trade_schedules ORDER BY planned_date ASC');
  return stmt.all() as TradeSchedule[];
}

export function updateTradeScheduleStatus(id: string, status: 'PENDING' | 'COMPLETED' | 'CANCELLED') {
  const db = getDb();
  const now = Date.now();
  const stmt = db.prepare('UPDATE trade_schedules SET status = ?, updated_at = ? WHERE id = ?');
  return stmt.run(status, now, id);
}

export function updateTradeScheduleCalendarId(id: string, eventId: string) {
  const db = getDb();
  const now = Date.now();
  const stmt = db.prepare('UPDATE trade_schedules SET google_calendar_event_id = ?, updated_at = ? WHERE id = ?');
  return stmt.run(eventId, now, id);
}

export function deleteTradeSchedule(id: string) {
  const db = getDb();
  const stmt = db.prepare('DELETE FROM trade_schedules WHERE id = ?');
  return stmt.run(id);
}
