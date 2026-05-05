import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { google } from 'googleapis';
import cookieSession from 'cookie-session';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { v4 as uuidv4 } from 'uuid';
import {
  initializeDb,
  upsertDividendEvent,
  getAllDividendEvents,
  getDividendTickers,
  createTradeSchedule,
  getAllTradeSchedules,
  updateTradeScheduleCalendarId,
  deleteTradeSchedule,
  updateTradeScheduleStatus,
  seedDefaultCategories,
  getSpendingCategories,
  upsertSpendingCategory,
  deleteSpendingCategory,
  saveSpendingTransaction,
  getSpendingTransactions,
  getSpendingAnalysis,
  getSpendingCategoryDetail,
  reclassifySpendingTransaction,
  clearSpendingTransactions,
  getPortfolioHoldings,
  getMacroSignals,
  upsertMacroSignal,
  upsertBfiScore,
  getBfiScore,
  getDividendWindows,
  upsertDividendWindow,
  getTargetAllocations,
  upsertTargetAllocation,
  getWealthsimpleSummary,
  saveWealthsimpleSnapshot,
  saveWealthsimpleSyncError,
} from './src/db';
import { fetchDividendFromYahoo, fetchDividendsForTickers } from './src/yahoo-finance';
import { createTradeCalendarEvent, deleteTradeCalendarEvent } from './src/google-calendar';
import { startFileWatcher, stopFileWatcher, getWatcherStatus, manualScanFolder } from './src/file-watcher';
import { categorizeTransaction, extractMerchant, isExpense, invalidateCache as invalidateCategorizerCache } from './src/spending-categorizer';
import { calculateBfiForTicker, calculateBfiScores, calculateBfiScoresV2, bfiScoreToRow } from './src/engine/bfi-calculator';
import { defaultMacroSignals, MACRO_FACTORS, MATRIX_TICKERS } from './src/engine/macro-matrix';
import { buildDividendWindow, dividendWindowToRow } from './src/engine/dividend-window';
import { analyzePortfolioHealth, buildRebalancePlan } from './src/engine/portfolio-health';
import type { MacroFactor, MacroSignal, TargetAllocation } from './src/engine/types';
import { DEFAULT_FACTORS } from './src/engine/v2/factors/library.ts';
import { LegacyMatrixAlphaModel } from './src/engine/v2/alpha/legacy-matrix.ts';
import { MacroRegressionAlphaModel } from './src/engine/v2/alpha/macro-regression.ts';
import { MomentumAlphaModel } from './src/engine/v2/alpha/momentum.ts';
import { LayeredBudgetConstruction } from './src/engine/v2/portfolio/layered-budget.ts';
import { LayeredRiskManager } from './src/engine/v2/risk/manager.ts';
import { MaxPositionRule } from './src/engine/v2/risk/rules/max-position.ts';
import { SectorCapRule } from './src/engine/v2/risk/rules/sector-cap.ts';
import { LayerBudgetRule } from './src/engine/v2/risk/rules/layer-budget.ts';
import { VolatilityTargetRule } from './src/engine/v2/risk/rules/vol-target.ts';
import { DrawdownCircuitBreakerRule } from './src/engine/v2/risk/rules/drawdown.ts';
import { TaxLossHarvestingRule } from './src/engine/v2/risk/rules/tlh.ts';
import { TargetRebalanceExecution } from './src/engine/v2/execution/target-rebalance.ts';
import { toLegacyAllocation } from './src/engine/v2/adapters/allocation.ts';
import { NavAnalyzer } from './src/engine/v2/analyzers/covered-call-nav.ts';
import type { Insight, Slice } from './src/engine/v2/core/slice.ts';
const envSearchDirs = [
  process.env.APP_ENV_DIR,
  process.env.PORTABLE_EXECUTABLE_DIR,
  process.env.PORTABLE_EXECUTABLE_FILE ? path.dirname(process.env.PORTABLE_EXECUTABLE_FILE) : undefined,
  process.cwd(),
].filter((value): value is string => Boolean(value));

for (const directory of envSearchDirs) {
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.join(directory, filename);
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
    }
  }
}

const app = express();
const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET=process.env.SESSION_SECRET || 'dividend-dashboard-local-session-secret';
const DRIVE_FILE_FIELDS = 'files(id, name, createdTime, size, mimeType)';
const DIST_DIR = process.env.APP_DIST_DIR || path.join(process.cwd(), 'dist');
const APP_DATA_DIR = process.env.APP_DATA_DIR || path.join(process.env.HOME || process.cwd(), '.dividend-dashboard');
const WEALTHSIMPLE_SESSION_FILE = process.env.WEALTHSIMPLE_SESSION_FILE || path.join(APP_DATA_DIR, 'wealthsimple-session.json');
const APP_BASE_DIR = process.env.APP_ENV_DIR || process.cwd();
const WEALTHSIMPLE_BRIDGE = [
  process.env.WEALTHSIMPLE_BRIDGE,
  path.join(APP_BASE_DIR, 'scripts', 'wealthsimple_bridge.py'),
  path.join(APP_BASE_DIR, 'resources', 'scripts', 'wealthsimple_bridge.py'),
  path.join(process.cwd(), 'scripts', 'wealthsimple_bridge.py'),
].find((candidate): candidate is string => Boolean(candidate && fs.existsSync(candidate))) || path.join(APP_BASE_DIR, 'scripts', 'wealthsimple_bridge.py');
const DEFAULT_ANALYSIS_TICKERS = ['XDIV.TO', 'XEI.TO', 'EIT-UN.TO', 'ECHI.TO', 'GOOGL'];
const WEALTHSIMPLE_OWNERS = ['me', 'spouse'] as const;
type WealthsimpleOwner = typeof WEALTHSIMPLE_OWNERS[number];

const normalizeWealthsimpleOwner = (value: unknown): WealthsimpleOwner => {
  return value === 'spouse' ? 'spouse' : 'me';
};

const wealthsimpleSessionFile = (owner: WealthsimpleOwner) => {
  if (owner === 'me') return WEALTHSIMPLE_SESSION_FILE;
  return path.join(APP_DATA_DIR, `wealthsimple-session-${owner}.json`);
};

type PythonBridgeResult = {
  ok?: boolean;
  code?: string;
  error?: string;
  message?: string;
  [key: string]: unknown;
};

const runPythonBridge = (args: string[], timeoutMs = 120000): Promise<PythonBridgeResult> => {
  return new Promise((resolve) => {
    const pythonBin = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'py' : 'python3');
    const child = spawn(pythonBin, [WEALTHSIMPLE_BRIDGE, ...args], {
      cwd: process.cwd(),
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      resolve({ ok: false, code: 'timeout', error: 'Wealthsimple bridge timed out.' });
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ ok: false, code: 'bridge_error', error: error.message });
    });
    child.on('close', () => {
      clearTimeout(timer);
      const text = stdout.trim();
      if (!text) {
        resolve({ ok: false, code: 'empty_response', error: stderr.trim() || 'Wealthsimple bridge returned no output.' });
        return;
      }
      try {
        resolve(JSON.parse(text) as PythonBridgeResult);
      } catch {
        resolve({ ok: false, code: 'invalid_json', error: stderr.trim() || text });
      }
    });
  });
};

const parseJsonField = (value: unknown) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const toPercent = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 1000) / 10 : null;
};

const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 dividend-dashboard/2.1',
  Accept: 'application/json,text/plain,*/*',
};

const fetchJson = async <T>(url: string): Promise<T | null> => {
  try {
    const response = await fetch(url, { headers: FETCH_HEADERS });
    if (!response.ok) return null;
    return await response.json() as T;
  } catch {
    return null;
  }
};

const fetchText = async (url: string): Promise<string | null> => {
  try {
    const response = await fetch(url, { headers: FETCH_HEADERS });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
};

const portfolioTickers = () => Array.from(new Set(portfolioAnalysisHoldings().map((holding) => String(holding.ticker || '').toUpperCase()).filter(Boolean)));

const macroImpactForTicker = (label: string, ticker: string): string => {
  const t = ticker.toUpperCase();
  const oilPositive = new Set(['XEG', 'ENCC', 'ENB', 'CNQ', 'SU', 'CVE', 'IMO', 'TOU', 'TRP', 'PPL']);
  const goldPositive = new Set(['ECHI', 'CEF', 'CGL', 'CGL.C', 'ABX', 'AEM', 'AGI', 'BTO', 'WPM', 'K']);
  const bitcoinPositive = new Set(['BTCC.B', 'BTCX.B', 'BTCY', 'BTCI', 'ETHY', 'BLOX', 'HUT', 'HUTE', 'COIN']);
  const rateSensitiveNegative = new Set(['XDIV', 'XEI', 'EIT.UN', 'VDY', 'HHL', 'LIFE', 'ZRE', 'REIT', 'BCE', 'T', 'FTS', 'EMA', 'AQN', 'PPL', 'PSA']);
  const defensiveNeutral = new Set(['PSA', 'CASH', 'CBIL', 'ZMMK']);
  const techNegative = new Set(['GOOGL', 'AAPL', 'MSFT', 'NVDA', 'QQC', 'TEC', 'CHQQ', 'BASE', 'PATH']);

  if (label === 'Oil shock') {
    if (oilPositive.has(t)) return 'positive';
    if (['ECHI', 'GOOGL', 'AAPL', 'CHQQ', 'QQC', 'TEC'].includes(t)) return 'negative';
    return 'neutral';
  }
  if (label === 'Fed rates') {
    if (defensiveNeutral.has(t)) return 'neutral';
    if (rateSensitiveNegative.has(t) || techNegative.has(t)) return 'negative';
    return 'neutral';
  }
  if (label === 'Recession') {
    if (defensiveNeutral.has(t) || goldPositive.has(t)) return 'neutral';
    return 'negative';
  }
  if (label === 'Gold') {
    if (goldPositive.has(t)) return 'positive';
    if (bitcoinPositive.has(t)) return 'neutral';
    return 'neutral';
  }
  if (label === 'Geopolitical') {
    if (goldPositive.has(t) || oilPositive.has(t)) return 'positive';
    if (techNegative.has(t)) return 'negative';
    return 'neutral';
  }
  if (label === 'Bitcoin') {
    if (bitcoinPositive.has(t)) return 'positive';
    if (techNegative.has(t)) return 'positive';
    return 'neutral';
  }
  return 'neutral';
};

const portfolioImpactForSignal = (label: string) => {
  const tickers = portfolioTickers();
  const entries = tickers.map((ticker) => [ticker, macroImpactForTicker(label, ticker)] as const);
  return Object.fromEntries(entries.sort((a, b) => {
    const score = (impact: string) => impact === 'negative' ? 0 : impact === 'positive' ? 1 : 2;
    return score(a[1]) - score(b[1]) || a[0].localeCompare(b[0]);
  }).slice(0, 18));
};

const openPolymarketMarkets = (data: { events?: Array<{ title?: string; markets?: any[] }> } | null) => {
  return (data?.events || [])
    .flatMap((event) => (event.markets || []).map((market) => ({ ...market, eventTitle: event.title })))
    .filter((market) => !market.closed && market.active !== false);
};

const fetchPolymarketSignal = async (label: string, query: string) => {
  const url = `https://gamma-api.polymarket.com/public-search?q=${encodeURIComponent(query)}`;
  const data = await fetchJson<{ events?: Array<{ title?: string; markets?: any[] }> }>(url);
  const markets = openPolymarketMarkets(data);
  const market = markets.find((item) => Array.isArray(parseJsonField(item.outcomePrices)));
  const prices = parseJsonField(market?.outcomePrices) as unknown[];
  const outcomes = parseJsonField(market?.outcomes) as unknown[];
  const yesIndex = Array.isArray(outcomes) ? outcomes.findIndex((item) => String(item).toLowerCase() === 'yes') : 0;
  const probability = Array.isArray(prices) ? toPercent(prices[yesIndex >= 0 ? yesIndex : 0]) : null;
  const change24hRaw = Number(market?.oneDayPriceChange || market?.priceChange24h || market?.change24h || 0);
  const change24h = Number.isFinite(change24hRaw) ? Math.round(change24hRaw * 1000) / 10 : 0;

  return {
    label,
    query,
    probability,
    change24h,
    trend: change24h > 0 ? 'up' : change24h < 0 ? 'down' : 'flat',
    question: market?.question || market?.eventTitle || query,
    volume: Number(market?.volume || 0),
    portfolioImpact: portfolioImpactForSignal(label),
  };
};

const ema = (values: number[], period: number) => {
  const multiplier = 2 / (period + 1);
  return values.reduce<number[]>((acc, value, index) => {
    if (index === 0) return [value];
    acc.push((value - acc[index - 1]) * multiplier + acc[index - 1]);
    return acc;
  }, []);
};

const calculateRsi = (closes: number[], period = 14) => {
  if (closes.length <= period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    if (change >= 0) gains += change;
    else losses -= change;
  }
  if (losses === 0) return 100;
  const rs = gains / losses;
  return Math.round((100 - 100 / (1 + rs)) * 10) / 10;
};

const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

const fetchTechnicalSignal = async (ticker: string) => {
  const yahooTicker = ticker.toUpperCase();
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooTicker)}?range=6mo&interval=1d`;
  const data = await fetchJson<any>(url);
  const result = data?.chart?.result?.[0];
  const closes = (result?.indicators?.quote?.[0]?.close || []).filter((value: unknown) => Number.isFinite(Number(value))).map(Number);
  const last = closes.at(-1) || null;
  const sma20 = closes.length >= 20 ? average(closes.slice(-20)) : null;
  const sma50 = closes.length >= 50 ? average(closes.slice(-50)) : null;
  const macdLine = closes.length >= 26 ? (ema(closes, 12).at(-1) || 0) - (ema(closes, 26).at(-1) || 0) : null;
  const quote = result?.meta || {};
  return {
    ticker: yahooTicker,
    price: last,
    currency: quote.currency || 'CAD',
    rsi: calculateRsi(closes),
    sma20: sma20 ? Math.round(sma20 * 100) / 100 : null,
    sma50: sma50 ? Math.round(sma50 * 100) / 100 : null,
    macd: macdLine === null ? null : Math.round(macdLine * 1000) / 1000,
    trend: last && sma50 ? (last >= sma50 ? 'above_50d' : 'below_50d') : 'unknown',
  };
};

const extractRssItems = (xml: string, source: string) => {
  return Array.from(xml.matchAll(/<item>[\s\S]*?<\/item>/g)).slice(0, 6).map((match) => {
    const item = match[0];
    const read = (tag: string) => {
      const value = item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'))?.[1] || '';
      return value.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim();
    };
    return {
      source,
      title: read('title'),
      link: read('link'),
      publishedAt: read('pubDate'),
    };
  }).filter((item) => item.title);
};

const fetchEconomicNews = async () => {
  const feeds = [
    { source: 'Reuters Business', url: 'https://feeds.reuters.com/reuters/businessNews' },
    { source: 'Bank of Canada', url: 'https://www.bankofcanada.ca/content_type/press-releases/feed/' },
    { source: 'Yahoo Finance Canada', url: 'https://ca.finance.yahoo.com/news/rssindex' },
  ];
  const results = await Promise.all(feeds.map(async (feed) => {
    const text = await fetchText(feed.url);
    return text ? extractRssItems(text, feed.source) : [];
  }));
  return results.flat().slice(0, 12);
};

type CacheEntry<T> = { expiresAt: number; value: T };
const responseCache = new Map<string, CacheEntry<unknown>>();
const getCached = async <T>(key: string, ttlMs: number, loader: () => Promise<T>, shouldCache: (value: T) => boolean = () => true): Promise<T> => {
  const hit = responseCache.get(key) as CacheEntry<T> | undefined;
  if (hit && hit.expiresAt > Date.now()) {
    return hit.value;
  }
  const value = await loader();
  if (shouldCache(value)) {
    responseCache.set(key, { value, expiresAt: Date.now() + ttlMs });
  }
  return value;
};

const ymd = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (date: string, days: number) => {
  const value = new Date(`${date}T00:00:00`);
  value.setDate(value.getDate() + days);
  return ymd(value);
};

const getMonthBounds = (monthInput?: string) => {
  const month = /^\d{4}-\d{2}$/.test(monthInput || '') ? monthInput! : new Date().toISOString().slice(0, 7);
  const [year, monthNumber] = month.split('-').map(Number);
  const start = new Date(year, monthNumber - 1, 1);
  const end = new Date(year, monthNumber, 0);
  return { month, start: ymd(start), end: ymd(end), year, monthNumber };
};

const holdingQuantity = (holdings: ReturnType<typeof getPortfolioHoldings>, ticker: string) => {
  const normalized = ticker.toUpperCase().replace(/\.TO$/, '').replace(/-/g, '.');
  const holding = holdings.find((item) => {
    const candidate = item.ticker.toUpperCase().replace(/\.TO$/, '').replace(/-/g, '.');
    return candidate === normalized;
  });
  return holding?.shares || 0;
};

type StrategyItem = {
  date: string;
  endDate?: string;
  type: string;
  label: string;
  eventId: string;
  ticker: string;
  amount: number;
  currency: string;
  quantity: number;
  estimatedIncome: number | null;
  exDividendDate: string;
  recordDate: string | null;
  paymentDate: string;
};

const buildStrategyItems = (startDate: string, endDate: string) => {
  const dividends = getAllDividendEvents();
  const holdings = getPortfolioHoldings();
  return dividends.flatMap((event) => {
    const quantity = holdingQuantity(holdings, event.ticker);
    const estimatedIncome = quantity > 0 ? Math.round(quantity * event.amount * 100) / 100 : null;
    const base = {
      eventId: event.id,
      ticker: event.ticker,
      amount: event.amount,
      currency: event.currency,
      quantity,
      estimatedIncome,
      exDividendDate: event.ex_dividend_date,
      recordDate: event.record_date,
      paymentDate: event.payment_date,
    };
    const items: StrategyItem[] = [
      { ...base, date: addDays(event.ex_dividend_date, -5), endDate: addDays(event.ex_dividend_date, -3), type: 'buy_window', label: 'Buy window' },
      { ...base, date: event.ex_dividend_date, type: 'ex_date', label: 'Ex-Date' },
      ...(event.record_date ? [{ ...base, date: event.record_date, type: 'record_date', label: 'Record Date' }] : []),
      { ...base, date: event.payment_date, type: 'payment_date', label: 'Payment Date' },
      { ...base, date: addDays(event.payment_date, 1), endDate: addDays(event.payment_date, 3), type: 'sell_window', label: 'Sell window' },
    ];

    return items.filter((item) => {
      const itemEnd = item.endDate || item.date;
      return item.date <= endDate && itemEnd >= startDate;
    });
  });
};

const buildCalendarDays = (monthInput?: string) => {
  const bounds = getMonthBounds(monthInput);
  const firstCell = new Date(bounds.year, bounds.monthNumber - 1, 1);
  firstCell.setDate(firstCell.getDate() - firstCell.getDay());
  const lastCell = new Date(bounds.year, bounds.monthNumber, 0);
  lastCell.setDate(lastCell.getDate() + (6 - lastCell.getDay()));
  const gridStart = ymd(firstCell);
  const gridEnd = ymd(lastCell);
  const strategyItems = buildStrategyItems(gridStart, gridEnd);
  const days = [];
  for (let cursor = new Date(firstCell); cursor <= lastCell; cursor.setDate(cursor.getDate() + 1)) {
    const date = ymd(cursor);
    days.push({
      date,
      inMonth: date.startsWith(bounds.month),
      items: strategyItems.filter((item) => item.date <= date && (item.endDate || item.date) >= date),
    });
  }
  return { ...bounds, gridStart, gridEnd, days, items: strategyItems };
};

const buildPortfolioSummary = () => {
  const summary = getWealthsimpleSummary() as {
    holdings: Array<{ ticker: string; shares: number; cost_basis: number | null; market_value: number | null; currency: string }>;
    dividends: Array<{ ticker: string | null; amount: number | null; currency: string | null }>;
    accounts: unknown[];
    netWorth: unknown[];
    syncState: unknown;
  };
  const holdings = summary.holdings || [];
  const totalMarketValue = holdings.reduce((sum, item) => sum + Number(item.market_value || 0), 0);
  const annualDividendEstimate = getAllDividendEvents().reduce((sum, event) => {
    const shares = holdingQuantity(holdings as ReturnType<typeof getPortfolioHoldings>, event.ticker);
    return sum + shares * event.amount;
  }, 0);
  return {
    ...summary,
    totalMarketValue,
    annualDividendEstimate,
    monthlyDividendEstimate: annualDividendEstimate / 12,
    passiveIncomeTarget: 8100,
    targetProgress: Math.round(((annualDividendEstimate / 12) / 8100) * 1000) / 10,
    allocation: holdings.map((item) => ({
      ...item,
      allocationPct: totalMarketValue > 0 ? Math.round((Number(item.market_value || 0) / totalMarketValue) * 1000) / 10 : 0,
      costVsMarket: item.cost_basis ? Math.round((Number(item.market_value || 0) - Number(item.cost_basis)) * 100) / 100 : null,
    })),
  };
};

const buildMonthlyDividendSummary = () => {
  const summary = getWealthsimpleSummary() as {
    dividends: Array<{ occurred_at?: string | null; amount: number | null; currency: string | null }>;
  };
  const rows = new Map<string, { month: string; cadTotal: number; usdTotal: number; totalCad: number; count: number }>();
  const add = (month: string, amount: number, currency: string | null | undefined, fxRate = 1.35) => {
    if (!month) return;
    const current = rows.get(month) || { month, cadTotal: 0, usdTotal: 0, totalCad: 0, count: 0 };
    if ((currency || 'CAD').toUpperCase() === 'USD') {
      current.usdTotal += amount;
      current.totalCad += amount * fxRate;
    } else {
      current.cadTotal += amount;
      current.totalCad += amount;
    }
    current.count += 1;
    rows.set(month, current);
  };

  for (const dividend of summary.dividends || []) {
    const amount = Number(dividend.amount || 0);
    if (!amount || !dividend.occurred_at) continue;
    add(String(dividend.occurred_at).slice(0, 7), amount, dividend.currency);
  }

  if (!rows.size) {
    const holdings = getPortfolioHoldings();
    for (const event of getAllDividendEvents()) {
      const amount = holdingQuantity(holdings, event.ticker) * Number(event.amount || 0);
      if (!amount) continue;
      add(String(event.payment_date || event.ex_dividend_date).slice(0, 7), amount, event.currency);
    }
  }

  return Array.from(rows.values())
    .map((item) => ({
      ...item,
      cadTotal: Math.round(item.cadTotal * 100) / 100,
      usdTotal: Math.round(item.usdTotal * 100) / 100,
      totalCad: Math.round(item.totalCad * 100) / 100,
    }))
    .sort((a, b) => a.month.localeCompare(b.month));
};

const macroSignals = () => {
  const key = `analysis:macro-signals:${portfolioTickers().join('|')}`;
  return getCached(key, 30 * 60 * 1000, async () => Promise.all([
    fetchPolymarketSignal('Oil shock', 'oil 2026 wti'),
    fetchPolymarketSignal('Fed rates', 'Fed no rate cuts this year'),
    fetchPolymarketSignal('Recession', 'US recession Canada recession'),
    fetchPolymarketSignal('Gold', 'gold end of 2026'),
    fetchPolymarketSignal('Geopolitical', 'Russia Ukraine ceasefire 2026'),
    fetchPolymarketSignal('Bitcoin', 'What price will Bitcoin hit in 2026'),
  ]), (signals) => signals.some((signal) => typeof signal.probability === 'number'));
};

const parseMacroSignalRow = (row: ReturnType<typeof getMacroSignals>[number]): MacroSignal => {
  const parsedData = parseJsonField(row.data || '{}');
  return {
    id: row.id,
    signal_type: row.signal_type as MacroFactor,
    probability: Number(row.probability || 0),
    trend: row.trend === 'up' || row.trend === 'down' ? row.trend : 'flat',
    source: row.source,
    data: typeof parsedData === 'object' && parsedData !== null ? parsedData as Record<string, unknown> : { value: parsedData },
    created_at: row.created_at,
  };
};

const getPhase1MacroSignals = (): MacroSignal[] => {
  const latestByFactor = new Map<MacroFactor, MacroSignal>();
  for (const row of getMacroSignals()) {
    const factor = row.signal_type as MacroFactor;
    if (!MACRO_FACTORS.includes(factor) || latestByFactor.has(factor)) continue;
    latestByFactor.set(factor, parseMacroSignalRow(row));
  }

  return defaultMacroSignals().map((signal) => latestByFactor.get(signal.signal_type) || signal);
};

const syncPhase1MacroSignals = async () => {
  const marketQueries: Partial<Record<MacroFactor, { label: string; query: string }>> = {
    oil_above_85: { label: 'Oil shock', query: 'oil 2026 wti' },
    interest_rate_cut: { label: 'Fed rates', query: 'Fed rate cuts 2026' },
    recession_next_quarter: { label: 'Recession', query: 'US recession Canada recession' },
    geopolitical_crisis: { label: 'Geopolitical', query: 'Russia Ukraine ceasefire 2026' },
    btc_above_100k: { label: 'Bitcoin', query: 'What price will Bitcoin hit in 2026' },
  };

  const now = Date.now();
  const synced: MacroSignal[] = [];
  for (const factor of MACRO_FACTORS) {
    const query = marketQueries[factor];
    let probability = 0.5;
    let trend: MacroSignal['trend'] = 'flat';
    let source = 'manual-default';
    let data: Record<string, unknown> = {};

    if (query) {
      try {
        const signal = await fetchPolymarketSignal(query.label, query.query);
        if (typeof signal.probability === 'number') probability = Math.max(0, Math.min(1, signal.probability / 100));
        trend = signal.trend === 'up' || signal.trend === 'down' ? signal.trend : 'flat';
        source = 'polymarket';
        data = signal as unknown as Record<string, unknown>;
      } catch (error) {
        data = { error: error instanceof Error ? error.message : String(error) };
      }
    }

    const macroSignal: MacroSignal = {
      id: factor,
      signal_type: factor,
      probability,
      trend,
      source,
      data,
      created_at: now,
    };
    upsertMacroSignal({
      id: macroSignal.id,
      signal_type: macroSignal.signal_type,
      probability: macroSignal.probability,
      trend: macroSignal.trend,
      source: macroSignal.source,
      data: JSON.stringify(macroSignal.data),
    });
    synced.push(macroSignal);
  }
  return synced;
};

const portfolioAnalysisHoldings = () => {
  const summary = getWealthsimpleSummary() as {
    holdings?: Array<{ ticker: string; shares: number; currency: string; account_name?: string | null; source?: string }>;
  };
  return (summary.holdings || []).filter((holding) => {
    const ticker = String(holding.ticker || '').toUpperCase();
    if (!ticker || ticker.startsWith('SEC-')) return false;
    if (['BTC', 'ETH', 'SOL'].includes(ticker)) return false;
    if (/^WSE\d+$/i.test(ticker)) return false;
    return Number(holding.shares || 0) > 0;
  });
};

const toYahooTicker = (ticker: string, currency?: string) => {
  const normalized = ticker.toUpperCase();
  if (normalized.endsWith('.TO')) return normalized.replace(/\.(?=[^.]+\.TO$)/, '-');
  if (normalized.includes('-')) return normalized;
  if (currency === 'USD') return normalized;
  if (normalized.includes('.')) return `${normalized.replace(/\./g, '-')}.TO`;
  return `${normalized}.TO`;
};

const portfolioTechnicalTickers = () => {
  const byTicker = new Map<string, { ticker: string; currency: string; shares: number }>();
  for (const holding of portfolioAnalysisHoldings()) {
    const ticker = String(holding.ticker || '').toUpperCase();
    const existing = byTicker.get(ticker);
    byTicker.set(ticker, {
      ticker,
      currency: holding.currency || 'CAD',
      shares: (existing?.shares || 0) + Number(holding.shares || 0),
    });
  }
  const tickers = Array.from(byTicker.values())
    .sort((a, b) => b.shares - a.shares)
    .map((item) => toYahooTicker(item.ticker, item.currency));
  return Array.from(new Set(tickers));
};

const technicalSignals = async () => {
  const tickers = portfolioTechnicalTickers();
  const fallback = DEFAULT_ANALYSIS_TICKERS;
  const selected = (tickers.length ? tickers : fallback).slice(0, 36);
  return getCached(
    `analysis:technical:${selected.join('|')}`,
    30 * 60 * 1000,
    async () => {
      const technicals = await Promise.all(selected.map(fetchTechnicalSignal));
      const priced = technicals.filter((item) => item.price !== null);
      return (priced.length ? priced : technicals).slice(0, 24);
    },
    (technicals) => technicals.some((item) => item.price !== null),
  );
};

const butterflyRecommendations = (signals: Awaited<ReturnType<typeof macroSignals>>, technicals: Awaited<ReturnType<typeof technicalSignals>>) => {
  const risks = signals
    .filter((signal) => typeof signal.probability === 'number' && signal.probability >= 45)
    .map((signal) => `${signal.label}: ${signal.probability}%`);
  const below50 = technicals.filter((item) => item.trend === 'below_50d').map((item) => item.ticker).slice(0, 6);
  const lowRsi = technicals.filter((item) => typeof item.rsi === 'number' && item.rsi <= 35).map((item) => `${item.ticker} RSI ${item.rsi}`).slice(0, 6);
  const highRsi = technicals.filter((item) => typeof item.rsi === 'number' && item.rsi >= 70).map((item) => `${item.ticker} RSI ${item.rsi}`).slice(0, 6);

  return [
    `Portfolio universe: ${portfolioTechnicalTickers().length || DEFAULT_ANALYSIS_TICKERS.length} non-Direct-Indexing stock/ETF tickers from your Wealthsimple accounts.`,
    risks.length ? `Macro watch: ${risks.join('; ')}.` : 'Macro probabilities are below the watch threshold.',
    lowRsi.length ? `Potential pullback watchlist: ${lowRsi.join(', ')}.` : below50.length ? `Below 50-day trend watchlist: ${below50.join(', ')}.` : 'No major technical pullback watchlist from current holdings.',
    highRsi.length ? `Trim or wait list: ${highRsi.join(', ')}.` : 'No current holding is flashing a strong RSI overextension signal.',
  ];
};

const economicNews = () => getCached('analysis:news', 30 * 60 * 1000, fetchEconomicNews);

const syncWealthsimpleIfDue = async () => {
  try {
    const summary = getWealthsimpleSummary() as { syncState?: { last_synced_at?: number } | null };
    const lastSyncedAt = Number(summary.syncState?.last_synced_at || 0);
    if (Date.now() - lastSyncedAt < 24 * 60 * 60 * 1000) {
      return;
    }

    for (const owner of WEALTHSIMPLE_OWNERS) {
      const sessionFile = wealthsimpleSessionFile(owner);
      if (!fs.existsSync(sessionFile)) continue;
      const result = await runPythonBridge(['sync', '--session-file', sessionFile], 180000);
      if (result.ok) {
        saveWealthsimpleSnapshot({ ...result, owner });
      } else {
        saveWealthsimpleSyncError(result.error || 'Scheduled Wealthsimple sync failed.', result, owner);
      }
    }
  } catch (error) {
    console.error('Scheduled Wealthsimple sync error:', error);
  }
};

// 初始化数据库
initializeDb();

const collectCsvFiles = async (folderPath: string): Promise<string[]> => {
  const entries = await fs.promises.readdir(folderPath, { withFileTypes: true });
  const nestedFiles = await Promise.all(entries.map(async (entry) => {
    const fullPath = path.join(folderPath, entry.name);
    if (entry.isDirectory()) {
      return collectCsvFiles(fullPath);
    }

    if (entry.isFile() && entry.name.toLowerCase().endsWith('.csv')) {
      return [fullPath];
    }

    return [];
  }));

  return nestedFiles.flat();
};

app.set('trust proxy', 1);
app.use(express.json());
app.use(cookieSession({
  name: 'session',
  keys: [SESSION_SECRET],
  maxAge: 24 * 60 * 60 * 1000,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  httpOnly: true,
}));

const hasGoogleOAuthConfig = () => {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
};

const getGeminiClient = () => {
  if (!process.env.GEMINI_API_KEY) {
    return null;
  }

  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
};

const getBaseUrl = (req: express.Request) => {
  return process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
};

const getOAuthClient = (req: express.Request) => {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    `${getBaseUrl(req)}/auth/callback`
  );
};

const extractFolderId = (input?: string) => {
  const value = input?.trim();
  if (!value) {
    return undefined;
  }

  if (/^[a-zA-Z0-9_-]{10,}$/.test(value)) {
    return value;
  }

  const folderPatterns = [
    /\/folders\/([a-zA-Z0-9_-]+)/,
    /[?&]id=([a-zA-Z0-9_-]+)/,
  ];

  for (const pattern of folderPatterns) {
    const match = value.match(pattern);
    if (match) {
      return match[1];
    }
  }

  return undefined;
};

const getDriveListOptions = (query: string) => ({
  q: query,
  fields: DRIVE_FILE_FIELDS,
  orderBy: 'createdTime desc',
  pageSize: 100,
  includeItemsFromAllDrives: true,
  supportsAllDrives: true,
  spaces: 'drive' as const,
});

app.get('/api/auth/url', (req, res) => {
  try {
    if (!hasGoogleOAuthConfig()) {
      return res.status(400).json({ error: 'Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET.' });
    }

    const oauth2Client = getOAuthClient(req);
    const url = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: ['https://www.googleapis.com/auth/drive.readonly'],
      prompt: 'consent',
    });
    res.json({ url });
  } catch (error) {
    console.error('Error generating auth URL:', error);
    res.status(500).json({ error: 'Failed to generate auth URL' });
  }
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const { code } = req.query;

  try {
    if (!hasGoogleOAuthConfig()) {
      return res.status(400).send('Google OAuth is not configured.');
    }

    const oauth2Client = getOAuthClient(req);
    const { tokens } = await oauth2Client.getToken(code as string);
    req.session!.tokens = tokens;
    const baseUrl = getBaseUrl(req);

    res.send(`
      <html>
        <body>
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS' }, ${JSON.stringify(baseUrl)});
              window.close();
            } else {
              window.location.href = '/';
            }
          </script>
          <p>Authentication successful. This window should close automatically.</p>
        </body>
      </html>
    `);
  } catch (error) {
    console.error('OAuth callback error:', error);
    res.status(500).send('Authentication failed');
  }
});

app.get('/api/auth/status', (req, res) => {
  res.json({
    isAuthenticated: !!req.session?.tokens,
    isConfigured: hasGoogleOAuthConfig(),
  });
});

app.post('/api/auth/logout', (req, res) => {
  req.session = null;
  res.json({ success: true });
});

app.post('/api/local-folder/import', async (req, res) => {
  const { folderPath } = req.body ?? {};
  const normalizedFolderPath = typeof folderPath === 'string' ? folderPath.trim() : '';

  if (!normalizedFolderPath) {
    return res.status(400).json({ error: 'Missing folderPath.' });
  }

  try {
    const stats = await fs.promises.stat(normalizedFolderPath);
    if (!stats.isDirectory()) {
      return res.status(400).json({ error: 'The provided path is not a folder.' });
    }

    const csvFilePaths = await collectCsvFiles(normalizedFolderPath);
    if (csvFilePaths.length === 0) {
      return res.json({ files: [], contents: [], folderPath: normalizedFolderPath });
    }

    const files = await Promise.all(csvFilePaths.map(async (filePath) => {
      const fileStats = await fs.promises.stat(filePath);
      return {
        id: filePath,
        name: path.relative(normalizedFolderPath, filePath) || path.basename(filePath),
        size: String(fileStats.size),
        fullPath: filePath,
      };
    }));

    const contents = await Promise.all(csvFilePaths.map((filePath) => {
      return fs.promises.readFile(filePath, 'utf8');
    }));

    res.json({
      files,
      contents,
      folderPath: normalizedFolderPath,
    });
  } catch (error) {
    console.error('Local folder import error:', error);
    res.status(500).json({ error: 'Failed to read CSV files from the local folder.' });
  }
});

app.post('/api/insights', async (req, res) => {
  const geminiClient = getGeminiClient();
  if (!geminiClient) {
    return res.status(400).json({ error: 'Missing GEMINI_API_KEY.' });
  }

  const {
    selectedMonth,
    previousMonth,
    currentSummary,
    previousSummary,
    topPositiveChanges,
    topNegativeChanges,
    frequencySignals,
  } = req.body ?? {};

  if (!selectedMonth || !currentSummary) {
    return res.status(400).json({ error: 'Missing selected month insight payload.' });
  }

  try {
    const prompt = [
      'You are a dividend portfolio analyst.',
      'Explain why dividend income changed for the selected month compared with the previous month.',
      'Use only the supplied data. Do not invent macro news, company events, or unsupported facts.',
      'If a reason is an inference from the data, phrase it as likely/probably.',
      'Keep the answer concise and practical for a retail investor.',
      'Return valid JSON only with this shape:',
      '{"headline":"string","summary":"string","increaseDrivers":["string"],"decreaseDrivers":["string"],"watchlist":["string"]}',
      '',
      `Selected month: ${selectedMonth}`,
      `Previous month: ${previousMonth || 'none'}`,
      `Current month summary: ${JSON.stringify(currentSummary)}`,
      `Previous month summary: ${JSON.stringify(previousSummary ?? null)}`,
      `Top positive ticker changes in CAD terms: ${JSON.stringify(topPositiveChanges ?? [])}`,
      `Top negative ticker changes in CAD terms: ${JSON.stringify(topNegativeChanges ?? [])}`,
      `Possible payout frequency changes: ${JSON.stringify(frequencySignals ?? [])}`,
    ].join('\n');

    const response = await geminiClient.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const text = response.text?.trim() || '{}';
    let parsed: Record<string, unknown>;

    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = {
        headline: `Dividend changes for ${selectedMonth}`,
        summary: text,
        increaseDrivers: [],
        decreaseDrivers: [],
        watchlist: [],
      };
    }

    res.json({ insights: parsed });
  } catch (error) {
    console.error('Insights generation error:', error);
    res.status(500).json({ error: 'Failed to generate dividend insights.' });
  }
});

app.get('/api/drive/csv-files', async (req, res) => {
  if (!req.session?.tokens) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const oauth2Client = getOAuthClient(req);
  oauth2Client.setCredentials(req.session.tokens);
  const drive = google.drive({ version: 'v3', auth: oauth2Client });

  try {
    const folderReference = (req.query.folder ?? req.query.folderId ?? req.query.folderUrl) as string | undefined;
    const folderId = extractFolderId(folderReference);

    if (folderReference && !folderId) {
      return res.status(400).json({ error: 'Invalid Google Drive folder link or ID.' });
    }

    let q = "(mimeType='text/csv' or mimeType='application/vnd.ms-excel' or name contains '.csv' or name contains '.CSV') and trashed=false";
    if (folderId) {
      q += ` and '${folderId}' in parents`;
    }

    const response = await drive.files.list(getDriveListOptions(q));
    const files = (response.data.files || []).filter((file) => file.name?.toLowerCase().endsWith('.csv'));

    res.json({
      files,
      folderId: folderId || null,
    });
  } catch (error) {
    console.error('Drive list error:', error);
    res.status(500).json({ error: 'Failed to fetch files from Drive' });
  }
});

app.post('/api/drive/read', async (req, res) => {
  if (!req.session?.tokens) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { fileIds } = req.body;
  if (!fileIds || !Array.isArray(fileIds)) {
    return res.status(400).json({ error: 'Invalid fileIds' });
  }

  const oauth2Client = getOAuthClient(req);
  oauth2Client.setCredentials(req.session.tokens);
  const drive = google.drive({ version: 'v3', auth: oauth2Client });

  try {
    const fileContents = await Promise.all(
      fileIds.map(async (id) => {
        const response = await drive.files.get(
          { fileId: id, alt: 'media', supportsAllDrives: true },
          { responseType: 'text' }
        );
        return typeof response.data === 'string' ? response.data : String(response.data ?? '');
      })
    );

    res.json({ contents: fileContents });
  } catch (error) {
    console.error('Drive read error:', error);
    res.status(500).json({ error: 'Failed to read files from Drive' });
  }
});

// ===== 分红日期相关 API =====

app.post('/api/dividends/sync/:ticker', async (req, res) => {
  const { ticker } = req.params;

  if (!ticker) {
    return res.status(400).json({ error: 'Missing ticker parameter.' });
  }

  try {
    const dividendData = await fetchDividendFromYahoo(ticker.toUpperCase());

    if (!dividendData) {
      return res.status(404).json({ error: `No dividend data found for ${ticker}` });
    }

    // 保存到数据库
    const event = {
      id: uuidv4(),
      ticker: ticker.toUpperCase(),
      record_date: dividendData.recordDate,
      ex_dividend_date: dividendData.exDividendDate,
      payment_date: dividendData.paymentDate,
      amount: dividendData.dividends,
      currency: 'CAD',
    };

    upsertDividendEvent(event);

    res.json({ success: true, dividend: event });
  } catch (error) {
    console.error('Error syncing dividend:', error);
    res.status(500).json({ error: 'Failed to sync dividend data.' });
  }
});

app.post('/api/dividends/sync-all', async (req, res) => {
  try {
    // 获取所有已有的分红日期表中的 ticker
    const tickers = getDividendTickers();

    if (tickers.length === 0) {
      return res.status(400).json({ error: 'No tickers found in dividend events.' });
    }

    const results = await fetchDividendsForTickers(tickers);

    const synced = [];
    for (const [ticker, dividendData] of Object.entries(results)) {
      if (dividendData) {
        const event = {
          id: uuidv4(),
          ticker,
          record_date: dividendData.recordDate,
          ex_dividend_date: dividendData.exDividendDate,
          payment_date: dividendData.paymentDate,
          amount: dividendData.dividends,
          currency: 'CAD',
        };
        upsertDividendEvent(event);
        synced.push(ticker);
      }
    }

    res.json({ success: true, synced, total: tickers.length });
  } catch (error) {
    console.error('Error syncing all dividends:', error);
    res.status(500).json({ error: 'Failed to sync dividend data.' });
  }
});

app.get('/api/dividends', (req, res) => {
  try {
    const dividends = getAllDividendEvents();
    const holdings = getPortfolioHoldings();
    res.json({ dividends, holdings });
  } catch (error) {
    console.error('Error fetching dividends:', error);
    res.status(500).json({ error: 'Failed to fetch dividend data.' });
  }
});

app.get('/api/strategy/calendar', (req, res) => {
  try {
    res.json(buildCalendarDays(req.query.month as string | undefined));
  } catch (error) {
    console.error('Error building strategy calendar:', error);
    res.status(500).json({ error: 'Failed to build strategy calendar.' });
  }
});

app.get('/api/strategy/upcoming', (req, res) => {
  try {
    const start = ymd(new Date());
    const end = addDays(start, 30);
    const items = buildStrategyItems(start, end).sort((a, b) => a.date.localeCompare(b.date));
    res.json({ start, end, items });
  } catch (error) {
    console.error('Error building upcoming strategy windows:', error);
    res.status(500).json({ error: 'Failed to build upcoming strategy windows.' });
  }
});

app.get('/api/strategy/yield-comparison', (req, res) => {
  try {
    const holdings = getPortfolioHoldings();
    const events = getAllDividendEvents();
    const rows = holdings.map((holding) => {
      const tickerEvents = events.filter((event) => event.ticker.toUpperCase().replace(/\.TO$/, '') === holding.ticker.toUpperCase().replace(/\.TO$/, ''));
      const annualDividendPerShare = tickerEvents.reduce((sum, event) => sum + event.amount, 0);
      const estimatedIncome = annualDividendPerShare * holding.shares;
      const yieldOnMarket = holding.market_value ? (estimatedIncome / holding.market_value) * 100 : null;
      const yieldOnCost = holding.cost_basis ? (estimatedIncome / holding.cost_basis) * 100 : null;
      return {
        ticker: holding.ticker,
        shares: holding.shares,
        marketValue: holding.market_value,
        annualDividendPerShare,
        estimatedIncome,
        yieldOnMarket: yieldOnMarket === null ? null : Math.round(yieldOnMarket * 10) / 10,
        yieldOnCost: yieldOnCost === null ? null : Math.round(yieldOnCost * 10) / 10,
      };
    });
    res.json({ rows });
  } catch (error) {
    console.error('Error building yield comparison:', error);
    res.status(500).json({ error: 'Failed to build yield comparison.' });
  }
});

app.get('/api/portfolio/holdings', (req, res) => {
  try {
    res.json({ holdings: getPortfolioHoldings() });
  } catch (error) {
    console.error('Error fetching holdings:', error);
    res.status(500).json({ error: 'Failed to fetch portfolio holdings.' });
  }
});

app.get('/api/wealthsimple/holdings', (req, res) => {
  try {
    res.json({ holdings: getPortfolioHoldings() });
  } catch (error) {
    console.error('Error fetching Wealthsimple holdings:', error);
    res.status(500).json({ error: 'Failed to fetch Wealthsimple holdings.' });
  }
});

app.get('/api/portfolio/summary', (req, res) => {
  try {
    res.json(buildPortfolioSummary());
  } catch (error) {
    console.error('Error building portfolio summary:', error);
    res.status(500).json({ error: 'Failed to build portfolio summary.' });
  }
});

app.get('/api/dividend/monthly', (req, res) => {
  try {
    res.json({ monthly: buildMonthlyDividendSummary() });
  } catch (error) {
    console.error('Error building monthly dividend summary:', error);
    res.status(500).json({ error: 'Failed to build monthly dividend summary.' });
  }
});

app.get('/api/wealthsimple/summary', (req, res) => {
  try {
    res.json(getWealthsimpleSummary());
  } catch (error) {
    console.error('Error fetching Wealthsimple summary:', error);
    res.status(500).json({ error: 'Failed to fetch Wealthsimple summary.' });
  }
});

app.post('/api/wealthsimple/login', async (req, res) => {
  const { username, password, otp } = req.body ?? {};
  const owner = normalizeWealthsimpleOwner(req.body?.owner);
  if (!username || !password) {
    return res.status(400).json({ error: 'username and password are required.' });
  }

  try {
    await fs.promises.mkdir(APP_DATA_DIR, { recursive: true });
    const args = [
      'login',
      '--username', String(username),
      '--password', String(password),
      '--session-file', wealthsimpleSessionFile(owner),
    ];
    if (otp) {
      args.push('--otp', String(otp));
    }
    const result = await runPythonBridge(args, 120000);
    if (!result.ok) {
      saveWealthsimpleSyncError(result.error || 'Wealthsimple login failed.', result, owner);
      return res.status(result.code === 'otp_required' ? 409 : 400).json(result);
    }
    res.json({ ...result, owner });
  } catch (error) {
    console.error('Wealthsimple login error:', error);
    res.status(500).json({ error: 'Failed to run Wealthsimple login.' });
  }
});

app.post('/api/wealthsimple/connect', async (req, res) => {
  const { username, password, otp } = req.body ?? {};
  const owner = normalizeWealthsimpleOwner(req.body?.owner);
  if (!username || !password) {
    return res.status(400).json({ error: 'username and password are required.' });
  }

  try {
    await fs.promises.mkdir(APP_DATA_DIR, { recursive: true });
    const args = [
      'login',
      '--username', String(username),
      '--password', String(password),
      '--session-file', wealthsimpleSessionFile(owner),
    ];
    if (otp) args.push('--otp', String(otp));
    const result = await runPythonBridge(args, 120000);
    if (!result.ok) {
      saveWealthsimpleSyncError(result.error || 'Wealthsimple connect failed.', result, owner);
      return res.status(result.code === 'otp_required' ? 409 : 400).json(result);
    }
    res.json({ ...result, owner });
  } catch (error) {
    console.error('Wealthsimple connect error:', error);
    res.status(500).json({ error: 'Failed to connect Wealthsimple.' });
  }
});

app.post('/api/wealthsimple/sync', async (req, res) => {
  try {
    await fs.promises.mkdir(APP_DATA_DIR, { recursive: true });
    const requestedOwner = req.body?.owner ? normalizeWealthsimpleOwner(req.body.owner) : null;
    const owners = requestedOwner ? [requestedOwner] : WEALTHSIMPLE_OWNERS;
    const results = [];
    const errors = [];

    for (const owner of owners) {
      const sessionFile = wealthsimpleSessionFile(owner);
      if (!fs.existsSync(sessionFile)) {
        errors.push({ owner, ok: false, code: 'missing_session', error: `No Wealthsimple session for ${owner}. Log in first.` });
        continue;
      }
      const result = await runPythonBridge(['sync', '--session-file', sessionFile], 180000);
      if (!result.ok) {
        saveWealthsimpleSyncError(result.error || 'Wealthsimple sync failed.', result, owner);
        errors.push({ ...result, owner });
        continue;
      }

      saveWealthsimpleSnapshot({ ...result, owner });
      results.push({ ...result, owner });
    }

    if (!results.length && errors.length) {
      return res.status(400).json({ ok: false, results, errors, error: errors[0].error || 'Wealthsimple sync failed.' });
    }

    res.json({
      ok: true,
      results,
      errors,
      message: results.length > 1 ? 'Family Wealthsimple accounts synced.' : (results[0]?.message || 'Wealthsimple sync completed.'),
      summary: getWealthsimpleSummary(),
    });
  } catch (error) {
    console.error('Wealthsimple sync error:', error);
    res.status(500).json({ error: 'Failed to sync Wealthsimple data.' });
  }
});

app.get('/api/analysis/macro-signals', async (req, res) => {
  try {
    if (req.query.refresh) responseCache.clear();
    res.json({ generatedAt: new Date().toISOString(), signals: await macroSignals() });
  } catch (error) {
    console.error('Macro signal error:', error);
    res.json({ generatedAt: new Date().toISOString(), signals: [], error: 'Macro signals are temporarily unavailable.' });
  }
});

app.get('/api/analysis/technical', async (req, res) => {
  try {
    if (req.query.refresh) responseCache.clear();
    res.json({ generatedAt: new Date().toISOString(), technicals: await technicalSignals() });
  } catch (error) {
    console.error('Technical analysis error:', error);
    res.json({ generatedAt: new Date().toISOString(), technicals: [], error: 'Technical indicators are temporarily unavailable.' });
  }
});

app.get('/api/analysis/news', async (req, res) => {
  try {
    if (req.query.refresh) responseCache.clear();
    res.json({ generatedAt: new Date().toISOString(), news: await economicNews() });
  } catch (error) {
    console.error('Economic news error:', error);
    res.json({ generatedAt: new Date().toISOString(), news: [], error: 'Economic news is temporarily unavailable.' });
  }
});

app.get('/api/analysis/overview', async (req, res) => {
  try {
    if (req.query.refresh) responseCache.clear();
    const [signals, technicals, news] = await Promise.all([macroSignals(), technicalSignals(), economicNews()]);
    res.json({
      generatedAt: new Date().toISOString(),
      holdings: (getWealthsimpleSummary() as { holdings?: unknown[] }).holdings || [],
      signals,
      technicals,
      news,
      chain: butterflyRecommendations(signals, technicals),
    });
  } catch (error) {
    console.error('Analysis overview error:', error);
    res.json({ generatedAt: new Date().toISOString(), holdings: (getWealthsimpleSummary() as { holdings?: unknown[] }).holdings || [], signals: [], technicals: [], news: [], chain: ['Analysis feeds are temporarily unavailable.'] });
  }
});

app.get('/api/butterfly-analysis', async (req, res) => {
  try {
    if (req.query.refresh) responseCache.clear();
    const [signals, technicals, news] = await Promise.all([
      macroSignals(),
      technicalSignals(),
      economicNews(),
    ]);

    res.json({
      generatedAt: new Date().toISOString(),
      holdings: (getWealthsimpleSummary() as { holdings?: unknown[] }).holdings || [],
      signals,
      technicals,
      news,
      recommendations: butterflyRecommendations(signals, technicals),
    });
  } catch (error) {
    console.error('Butterfly analysis error:', error);
    res.status(500).json({ error: 'Failed to generate butterfly analysis.' });
  }
});

app.get('/api/bfi/scores', (req, res) => {
  try {
    const holdings = getPortfolioHoldings();
    const holdingTickers = holdings.map((holding) => holding.ticker.toUpperCase());
    const tickers = Array.from(new Set([...MATRIX_TICKERS, ...holdingTickers]));
    const scores = calculateBfiScores(getPhase1MacroSignals(), tickers);
    for (const score of scores) {
      upsertBfiScore(bfiScoreToRow(score));
    }
    res.json({ generatedAt: new Date().toISOString(), scores });
  } catch (error) {
    console.error('BFI scores error:', error);
    res.status(500).json({ error: 'Failed to calculate BFI scores.' });
  }
});

app.get('/api/bfi/etf/:ticker', (req, res) => {
  try {
    const ticker = req.params.ticker.toUpperCase().replace(/-/g, '.');
    const score = calculateBfiForTicker(ticker, getPhase1MacroSignals());
    upsertBfiScore(bfiScoreToRow(score));
    res.json({ score, stored: getBfiScore(ticker) });
  } catch (error) {
    console.error('BFI ETF error:', error);
    res.status(500).json({ error: 'Failed to calculate ETF BFI score.' });
  }
});

app.get('/api/macro/signals', (req, res) => {
  try {
    res.json({ generatedAt: new Date().toISOString(), signals: getPhase1MacroSignals() });
  } catch (error) {
    console.error('Macro signals v2 error:', error);
    res.status(500).json({ error: 'Failed to fetch macro signals.' });
  }
});

app.post('/api/macro/sync', async (req, res) => {
  try {
    const signals = await syncPhase1MacroSignals();
    const scores = calculateBfiScores(signals);
    for (const score of scores) {
      upsertBfiScore(bfiScoreToRow(score));
    }
    res.json({ success: true, synced: signals.length, signals, scores });
  } catch (error) {
    console.error('Macro sync error:', error);
    res.status(500).json({ error: 'Failed to sync macro signals.' });
  }
});

app.get('/api/dividend/windows', (req, res) => {
  try {
    const holdings = getPortfolioHoldings();
    const events = getAllDividendEvents();
    const windows = events.map((event) => {
      const shares = holdingQuantity(holdings, event.ticker);
      const window = buildDividendWindow(event, shares);
      upsertDividendWindow(dividendWindowToRow(window));
      return window;
    });
    res.json({ generatedAt: new Date().toISOString(), windows, stored: getDividendWindows() });
  } catch (error) {
    console.error('Dividend windows error:', error);
    res.status(500).json({ error: 'Failed to calculate dividend windows.' });
  }
});

app.get('/api/portfolio/health', (req, res) => {
  try {
    res.json(analyzePortfolioHealth(getPortfolioHoldings()));
  } catch (error) {
    console.error('Portfolio health error:', error);
    res.status(500).json({ error: 'Failed to analyze portfolio health.' });
  }
});

app.get('/api/portfolio/layers', (req, res) => {
  try {
    const health = analyzePortfolioHealth(getPortfolioHoldings());
    res.json({ asOf: health.as_of, totalValue: health.total_value, layers: health.layers });
  } catch (error) {
    console.error('Portfolio layers error:', error);
    res.status(500).json({ error: 'Failed to analyze portfolio layers.' });
  }
});

app.get('/api/spending/:category/detail', (req, res) => {
  try {
    const category = decodeURIComponent(req.params.category);
    const month = (req.query.month as string) || undefined;
    res.json(getSpendingCategoryDetail(category, month));
  } catch (error) {
    console.error('Spending category detail error:', error);
    res.status(500).json({ error: 'Failed to fetch spending category detail.' });
  }
});

app.post('/api/spending/reclassify', (req, res) => {
  try {
    const { id, category, transferFlag } = req.body ?? {};
    if (!id || !category) {
      return res.status(400).json({ error: 'id and category are required.' });
    }
    const result = reclassifySpendingTransaction(String(id), String(category), transferFlag === undefined ? undefined : Number(transferFlag) ? 1 : 0);
    res.json({ success: result.changes > 0, changes: result.changes });
  } catch (error) {
    console.error('Spending reclassify error:', error);
    res.status(500).json({ error: 'Failed to reclassify spending transaction.' });
  }
});

const allocationTargets = (): TargetAllocation[] => {
  const stored = getTargetAllocations();
  if (stored.length) return stored;

  return getPortfolioHoldings()
    .filter((holding) => typeof holding.allocation_target === 'number')
    .map((holding) => ({
      ticker: holding.ticker.toUpperCase(),
      target_pct: Number(holding.allocation_target),
      min_pct: Math.max(0, Number(holding.allocation_target) - 5),
      max_pct: Number(holding.allocation_target) + 5,
      rebalance_threshold: 5,
      strategy: 'seeded from portfolio target',
    }));
};

const buildV2Slice = (): Slice => ({
  as_of: new Date().toISOString().slice(0, 10),
  frequency: 'monthly',
  prices: new Map(),
  macro: new Map(),
  fundamentals: new Map(),
  factors: new Map(),
});

const generateV2Insights = async (tickers: string[]): Promise<Insight[]> => {
  const slice = buildV2Slice();
  const models = [new LegacyMatrixAlphaModel(), new MacroRegressionAlphaModel(), new MomentumAlphaModel()];
  return (await Promise.all(models.map((model) => model.generate(slice, tickers)))).flat();
};

const buildV2Targets = async () => {
  const holdings = getPortfolioHoldings();
  const holdingTickers = holdings.map((holding) => holding.ticker.toUpperCase());
  const tickers = Array.from(new Set([...MATRIX_TICKERS, ...holdingTickers]));
  const slice = buildV2Slice();
  const insights = await generateV2Insights(tickers);
  const constructed = await new LayeredBudgetConstruction().build(insights, holdings, slice);
  const adjusted = await new LayeredRiskManager([
    new MaxPositionRule(0.12),
    new SectorCapRule(),
    new LayerBudgetRule(),
    new VolatilityTargetRule(0.15, 0.16),
    new DrawdownCircuitBreakerRule(),
    new TaxLossHarvestingRule(),
  ]).adjust(constructed, holdings, slice);
  return { holdings, tickers, slice, insights, constructed, adjusted };
};

app.get('/api/v2/factors', (req, res) => {
  try {
    res.json({ generatedAt: new Date().toISOString(), factors: DEFAULT_FACTORS });
  } catch (error) {
    console.error('V2 factors error:', error);
    res.status(500).json({ error: 'Failed to fetch V2 factors.' });
  }
});

app.get('/api/v2/insights', async (req, res) => {
  try {
    const requested = typeof req.query.ticker === 'string' ? [req.query.ticker.toUpperCase().replace(/-/g, '.')] : [];
    const holdingTickers = getPortfolioHoldings().map((holding) => holding.ticker.toUpperCase());
    const tickers = requested.length ? requested : Array.from(new Set([...MATRIX_TICKERS, ...holdingTickers]));
    res.json({ generatedAt: new Date().toISOString(), insights: await generateV2Insights(tickers) });
  } catch (error) {
    console.error('V2 insights error:', error);
    res.status(500).json({ error: 'Failed to generate V2 insights.' });
  }
});

app.get('/api/v2/bfi/scores', async (req, res) => {
  try {
    const holdings = getPortfolioHoldings();
    const holdingTickers = holdings.map((holding) => holding.ticker.toUpperCase());
    const tickers = Array.from(new Set([...MATRIX_TICKERS, ...holdingTickers]));
    const scores = await calculateBfiScoresV2(getPhase1MacroSignals(), tickers, holdings);
    res.json({ generatedAt: new Date().toISOString(), scores });
  } catch (error) {
    console.error('V2 BFI scores error:', error);
    res.status(500).json({ error: 'Failed to calculate V2 BFI scores.' });
  }
});

app.get('/api/v2/allocation/targets', async (req, res) => {
  try {
    const { adjusted } = await buildV2Targets();
    res.json({ generatedAt: new Date().toISOString(), targets: toLegacyAllocation(adjusted) });
  } catch (error) {
    console.error('V2 allocation targets error:', error);
    res.status(500).json({ error: 'Failed to build V2 allocation targets.' });
  }
});

app.get('/api/v2/allocation/rebalance', async (req, res) => {
  try {
    const { holdings, adjusted } = await buildV2Targets();
    const rebalance = await new TargetRebalanceExecution().plan(adjusted, holdings);
    res.json({
      generatedAt: new Date().toISOString(),
      totalMarketValue: holdings.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0),
      targets: toLegacyAllocation(adjusted),
      rebalance,
    });
  } catch (error) {
    console.error('V2 allocation rebalance error:', error);
    res.status(500).json({ error: 'Failed to build V2 rebalance plan.' });
  }
});

app.get('/api/v2/cc-nav', async (req, res) => {
  try {
    const analyzer = new NavAnalyzer(initializeDb());
    const holdings = getPortfolioHoldings();
    const ticker = typeof req.query.ticker === 'string' ? req.query.ticker : '';
    if (ticker) {
      return res.json({ generatedAt: new Date().toISOString(), report: await analyzer.analyze(ticker, holdings) });
    }
    res.json({ generatedAt: new Date().toISOString(), reports: await analyzer.analyzeAll(holdings) });
  } catch (error) {
    console.error('CC NAV analysis error:', error);
    res.status(500).json({ error: 'Failed to analyze covered-call NAV.' });
  }
});

app.get('/api/allocation/targets', (req, res) => {
  try {
    res.json({ targets: allocationTargets() });
  } catch (error) {
    console.error('Allocation targets error:', error);
    res.status(500).json({ error: 'Failed to fetch allocation targets.' });
  }
});

app.post('/api/allocation/targets', (req, res) => {
  try {
    const targets = Array.isArray(req.body?.targets) ? req.body.targets : [req.body];
    const saved: TargetAllocation[] = [];
    for (const raw of targets) {
      if (!raw?.ticker || !Number.isFinite(Number(raw.target_pct))) continue;
      const target: TargetAllocation = {
        ticker: String(raw.ticker).toUpperCase(),
        target_pct: Number(raw.target_pct),
        min_pct: raw.min_pct === undefined || raw.min_pct === null ? null : Number(raw.min_pct),
        max_pct: raw.max_pct === undefined || raw.max_pct === null ? null : Number(raw.max_pct),
        rebalance_threshold: Number(raw.rebalance_threshold ?? 5),
        strategy: raw.strategy ? String(raw.strategy) : null,
      };
      upsertTargetAllocation(target);
      saved.push(target);
    }
    res.json({ success: true, saved, targets: allocationTargets() });
  } catch (error) {
    console.error('Save allocation targets error:', error);
    res.status(500).json({ error: 'Failed to save allocation targets.' });
  }
});

app.get('/api/allocation/rebalance', (req, res) => {
  try {
    const holdings = getPortfolioHoldings();
    const targets = allocationTargets();
    res.json({
      generatedAt: new Date().toISOString(),
      totalMarketValue: holdings.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0),
      targets,
      rebalance: buildRebalancePlan(holdings, targets),
    });
  } catch (error) {
    console.error('Allocation rebalance error:', error);
    res.status(500).json({ error: 'Failed to build rebalance plan.' });
  }
});

// ===== 交易计划相关 API =====

app.post('/api/trade-schedules', async (req, res) => {
  const { ticker, action, plannedDate, quantity, targetPrice, notes, syncToCalendar } = req.body;

  if (!ticker || !action || !plannedDate || !quantity) {
    return res.status(400).json({ error: 'Missing required fields.' });
  }

  try {
    const scheduleId = uuidv4();
    let calendarEventId: string | null = null;

    // 如果选择同步到日历
    if (syncToCalendar && req.session?.tokens) {
      const oauth2Client = getOAuthClient(req);
      oauth2Client.setCredentials(req.session.tokens);

      const calendarEvent = await createTradeCalendarEvent(oauth2Client, {
        ticker,
        action: action as 'BUY' | 'SELL',
        quantity,
        targetPrice,
        plannedDate,
        notes,
      });

      if (calendarEvent) {
        calendarEventId = calendarEvent.id;
      }
    }

    // 保存到数据库
    const schedule = {
      id: scheduleId,
      ticker,
      action,
      planned_date: plannedDate,
      quantity,
      target_price: targetPrice || null,
      notes: notes || null,
      google_calendar_event_id: calendarEventId,
      status: 'PENDING' as const,
    };

    createTradeSchedule(schedule);

    res.json({ success: true, schedule });
  } catch (error) {
    console.error('Error creating trade schedule:', error);
    res.status(500).json({ error: 'Failed to create trade schedule.' });
  }
});

app.get('/api/trade-schedules', (req, res) => {
  try {
    const schedules = getAllTradeSchedules();
    res.json({ schedules });
  } catch (error) {
    console.error('Error fetching trade schedules:', error);
    res.status(500).json({ error: 'Failed to fetch trade schedules.' });
  }
});

app.patch('/api/trade-schedules/:id/status', (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!status || !['PENDING', 'COMPLETED', 'CANCELLED'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' });
  }

  try {
    updateTradeScheduleStatus(id, status);
    res.json({ success: true });
  } catch (error) {
    console.error('Error updating trade schedule status:', error);
    res.status(500).json({ error: 'Failed to update trade schedule.' });
  }
});

app.delete('/api/trade-schedules/:id', async (req, res) => {
  const { id } = req.params;

  try {
    // 如果有关联的日历事件，删除它
    const schedule = getAllTradeSchedules().find((s) => s.id === id);
    if (schedule?.google_calendar_event_id && req.session?.tokens) {
      const oauth2Client = getOAuthClient(req);
      oauth2Client.setCredentials(req.session.tokens);
      await deleteTradeCalendarEvent(oauth2Client, schedule.google_calendar_event_id);
    }

    deleteTradeSchedule(id);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting trade schedule:', error);
    res.status(500).json({ error: 'Failed to delete trade schedule.' });
  }
}); // end of delete trade schedule

// ===== 支出分析 API =====

// 列出 Spending 文件夹中的 CSV 文件
app.get('/api/spending/csv-list', (req, res) => {
  const spendingDir = 'F:/MyFinanceTool/FinanceData/Spending';
  try {
    const creditCardDir = path.join(spendingDir, 'credit card');
    const chequingDir = path.join(spendingDir, 'chequing account');

    const readCsvDir = (dir: string): Array<{ name: string; path: string; date: string; size: number }> => {
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir)
        .filter(f => f.toLowerCase().endsWith('.csv'))
        .map(f => {
          const fullPath = path.join(dir, f);
          const stat = fs.statSync(fullPath);
          return { name: f, path: fullPath, date: f.replace(/.*?(\d{4}-\d{2}-\d{2}).*/, '$1'), size: stat.size };
        })
        .sort((a, b) => b.date.localeCompare(a.date));
    };

    res.json({
      creditCard: readCsvDir(creditCardDir),
      chequing: readCsvDir(chequingDir),
    });
  } catch (error) {
    console.error('Error listing spending CSV files:', error);
    res.status(500).json({ error: 'Failed to list spending CSV files.' });
  }
});

// 加载 Spending 文件夹的所有 CSV
app.post('/api/spending/load', async (req, res) => {
  const spendingDir = 'F:/MyFinanceTool/FinanceData/Spending';
  const { accountType } = req.body ?? {}; // 'credit_card', 'chequing', or 'all'

  try {
    if (!fs.existsSync(spendingDir)) {
      return res.status(400).json({ error: `Spending directory not found: ${spendingDir}` });
    }

    let imported = 0;
    const errors: string[] = [];

    const processCsv = async (dir: string, accountTypeVal: 'credit_card' | 'chequing') => {
      if (!fs.existsSync(dir)) return;
      const files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.csv'));
      for (const file of files) {
        try {
          const fullPath = path.join(dir, file);
          const csvContent = fs.readFileSync(fullPath, 'utf8');
          const rows = csvContent.trim().split('\n');

          // 解析表头
          const header = rows[0].replace(/"/g, '').split(',').map(h => h.trim().toLowerCase());
          const txs: Array<{
            id: string; account_type: 'credit_card' | 'chequing';
            transaction_date: string; post_date: string | null;
            type: string; description: string;
            amount: number; currency: string;
            category: string | null; merchant: string | null;
            raw_data: string | null; source_file: string | null;
            transfer_flag: number;
          }> = [];

          for (let i = 1; i < rows.length; i++) {
            // Simple CSV parser (enough for known format)
            const vals = rows[i].split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(v => v.replace(/"/g, '').trim());
            const row: Record<string, string> = {};
            header.forEach((h, idx) => { row[h] = vals[idx] || ''; });

            let tx: typeof txs[0] | null = null;

            if (accountTypeVal === 'credit_card') {
              const amount = parseFloat(row['amount'] || '0');
              const txType = (row['type'] || '').toUpperCase();
              if (!row['transaction_date'] || isNaN(amount)) continue;
              if (txType === 'PAYMENT') continue; // skip payments (credit card bill payments)

              const description = row['details'] || row['description'] || '';
              const result = categorizeTransaction(description);
              tx = {
                id: uuidv4(),
                account_type: 'credit_card',
                transaction_date: row['transaction_date'],
                post_date: row['post_date'] || null,
                type: txType,
                description,
                amount: Math.abs(amount),  // store positive for expenses
                currency: row['currency'] || 'CAD',
                category: result.category,
                merchant: result.merchant || description,
                raw_data: JSON.stringify(row),
                source_file: file,
                transfer_flag: result.transferFlag,
              };
            } else if (accountTypeVal === 'chequing') {
              const amount = parseFloat(row['amount'] || '0');
              const txType = (row['transaction'] || '').toUpperCase();
              if (!row['date']) continue;

              // Skip non-expense transactions (INT, EFT deposits)
              if (!isExpense(amount, txType)) continue;

              const description = row['description'] || '';
              const result = categorizeTransaction(description);
              tx = {
                id: uuidv4(),
                account_type: 'chequing',
                transaction_date: row['date'],
                post_date: null,
                type: txType,
                description,
                amount: Math.abs(amount),
                currency: row['currency'] || 'CAD',
                category: result.category,
                merchant: result.merchant || description,
                raw_data: JSON.stringify(row),
                source_file: file,
                transfer_flag: result.transferFlag,
              };
            }

            if (tx) {
              txs.push(tx);
            }
          }

          // Batch insert
          for (const tx of txs) {
            saveSpendingTransaction(tx);
          }
          imported += txs.length;
        } catch (err) {
          errors.push(`${file}: ${String(err)}`);
        }
      }
    };

    const creditCardDir = path.join(spendingDir, 'credit card');
    const chequingDir = path.join(spendingDir, 'chequing account');

    if (!accountType || accountType === 'all' || accountType === 'credit_card') {
      await processCsv(creditCardDir, 'credit_card');
    }
    if (!accountType || accountType === 'all' || accountType === 'chequing') {
      await processCsv(chequingDir, 'chequing');
    }

    res.json({ imported, errors });
  } catch (error) {
    console.error('Spending load error:', error);
    res.status(500).json({ error: 'Failed to load spending data.' });
  }
});

// 获取交易列表
app.get('/api/spending/transactions', (req, res) => {
  try {
    const result = getSpendingTransactions({
      month: req.query.month as string | undefined,
      account_type: req.query.account_type as string | undefined,
      category: req.query.category as string | undefined,
      page: req.query.page ? parseInt(req.query.page as string) : undefined,
      limit: req.query.limit ? parseInt(req.query.limit as string) : undefined,
    });
    res.json(result);
  } catch (error) {
    console.error('Error fetching spending transactions:', error);
    res.status(500).json({ error: 'Failed to fetch spending transactions.' });
  }
});

// 获取支出分析
app.get('/api/spending/analysis', (req, res) => {
  try {
    const month = (req.query.month as string) || undefined;
    const analysis = getSpendingAnalysis(month);
    res.json(analysis);
  } catch (error) {
    console.error('Error getting spending analysis:', error);
    res.status(500).json({ error: 'Failed to get spending analysis.' });
  }
});

// 获取支出分类列表
app.get('/api/spending/categories', (req, res) => {
  try {
    const categories = getSpendingCategories();
    res.json({ categories });
  } catch (error) {
    console.error('Error fetching spending categories:', error);
    res.status(500).json({ error: 'Failed to fetch spending categories.' });
  }
});

// 新增/更新支出分类
app.post('/api/spending/categories', (req, res) => {
  try {
    const { id, category_name, emoji, keywords, monthly_budget, color, expense_kind, is_active } = req.body;
    if (!category_name) return res.status(400).json({ error: 'category_name is required.' });

    const savedId = upsertSpendingCategory({
      id, category_name, emoji: emoji || '📦',
      keywords: typeof keywords === 'string' ? keywords : JSON.stringify(keywords || []),
      monthly_budget,
      color: color || '#64748b',
      expense_kind: expense_kind === 'fixed' ? 'fixed' : 'discretionary',
      is_active,
    });

    invalidateCategorizerCache(); // refresh categorizer rules
    res.json({ success: true, id: savedId });
  } catch (error) {
    console.error('Error saving spending category:', error);
    res.status(500).json({ error: 'Failed to save spending category.' });
  }
});

// 删除支出分类
app.delete('/api/spending/categories/:id', (req, res) => {
  try {
    deleteSpendingCategory(req.params.id);
    invalidateCategorizerCache();
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting spending category:', error);
    res.status(500).json({ error: 'Failed to delete spending category.' });
  }
});

// 清空所有支出数据
app.post('/api/spending/clear', (req, res) => {
  try {
    clearSpendingTransactions();
    res.json({ success: true });
  } catch (error) {
    console.error('Error clearing spending data:', error);
    res.status(500).json({ error: 'Failed to clear spending data.' });
  }
});

export async function startServer() {
  if (process.env.NODE_ENV === 'development') {
    const { createServer: createViteServer } = await import('vite');
    const react = (await import('@vitejs/plugin-react')).default;
    const tailwindcss = (await import('@tailwindcss/vite')).default;
    const vite = await createViteServer({
      configFile: false,
      root: process.cwd(),
      plugins: [react(), tailwindcss()],
      define: {
        'process.env.GEMINI_API_KEY': JSON.stringify(process.env.GEMINI_API_KEY),
      },
      resolve: {
        alias: {
          '@': process.cwd(),
        },
      },
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
  }

  // ===== 启动文件监听系统 =====
  console.log('📂 Initializing Wealthsimple Statement File Watcher...');
  startFileWatcher();
  void syncWealthsimpleIfDue();
  setInterval(() => void syncWealthsimpleIfDue(), 60 * 60 * 1000);

  // ===== 文件监听 API 端点 =====
  // 获取文件监听状态
  app.get('/api/watcher/status', (req, res) => {
    res.json(getWatcherStatus());
  });

  // 手动扫描文件夹
  app.post('/api/watcher/scan', async (req, res) => {
    try {
      const { folderPath } = req.body;
      if (!folderPath) {
        return res.status(400).json({ error: 'folderPath is required' });
      }

      const count = await manualScanFolder(folderPath);
      res.json({ success: true, imported: count });
    } catch (error) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ Server running on http://localhost:${PORT}`);
  });

  // 优雅关闭
  process.on('SIGINT', async () => {
    console.log('\n🛑 Shutting down...');
    await stopFileWatcher();
    process.exit(0);
  });
}

startServer();
