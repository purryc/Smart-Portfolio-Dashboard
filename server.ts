import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { google } from 'googleapis';
import cookieSession from 'cookie-session';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { createHash } from 'crypto';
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
  saveIncomeTransaction,
  dedupeSpendingTransactions,
  dedupeIncomeTransactions,
  getSpendingTransactions,
  getSpendingAnalysis,
  getIncomeAnalysis,
  getSpendingCategoryDetail,
  reclassifySpendingTransaction,
  clearSpendingTransactions,
  clearIncomeTransactions,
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
  saveActualDividend,
  clearStatementDividends,
  getActualDividendRows,
} from './src/db';
import { fetchDividendFromYahoo, fetchDividendsForTickers, fetchYahooDividendHistory } from './src/yahoo-finance';
import { createTradeCalendarEvent, deleteTradeCalendarEvent } from './src/google-calendar';
import { startFileWatcher, stopFileWatcher, getWatcherStatus, manualScanFolder, updateWatchPaths } from './src/file-watcher';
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
import { buildIncomeFundUniverse, NavAnalyzer } from './src/engine/v2/analyzers/covered-call-nav.ts';
import type { Insight, Slice } from './src/engine/v2/core/slice.ts';
import { buildMarketRadarReport, fetchMarketRadarUniverse, type RadarUniverseItem } from './src/engine/market-radar.ts';
const envRoots = [
  process.env.APP_ENV_DIR,
  process.env.PORTABLE_EXECUTABLE_DIR,
  process.env.PORTABLE_EXECUTABLE_FILE ? path.dirname(process.env.PORTABLE_EXECUTABLE_FILE) : undefined,
  process.cwd(),
].filter((value): value is string => Boolean(value));

const envSearchDirs = Array.from(new Set(envRoots.flatMap((directory) => [
  directory,
  path.resolve(directory, '..'),
  path.resolve(directory, '..', '..'),
])));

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
const INVESTMENT_STATEMENT_DIR = process.env.INVESTMENT_STATEMENT_DIR || 'F:/MyFinanceTool/FinanceData/Self Investment account';
const DEFAULT_USD_TO_CAD = Number(process.env.DEFAULT_USD_TO_CAD || 1.360999);
const STATEMENT_IMPORT_VERSION = 2;
const KNOWN_STATEMENT_ACCOUNT_OWNERS = new Map([
  ['H89905840CAD', 'me'],
  ['H899057K5CAD', 'me'],
  ['HQ941GJ02CAD', 'me'],
  ['H89905105CAD', 'spouse'],
  ['H89905345CAD', 'spouse'],
  ['H899052K0CAD', 'spouse'],
  ['HQ8K3FH41CAD', 'spouse'],
] as const);
type WealthsimpleOwner = typeof WEALTHSIMPLE_OWNERS[number];
type StatementOwner = WealthsimpleOwner | 'unknown';
type StatementOwnerSource = 'wealthsimple_account' | 'known_account' | 'path_segment' | 'unknown';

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

const stableSpendingId = (tx: {
  account_type: string;
  account_source?: string | null;
  transaction_date: string;
  post_date: string | null;
  type: string;
  description: string;
  normalized_description?: string | null;
  amount: number;
  currency: string;
  source_file: string | null;
}) => createHash('sha1')
  .update([
    tx.account_type,
    tx.account_source || 'unknown',
    tx.transaction_date,
    tx.post_date || '',
    tx.type,
    tx.normalized_description || normalizeDescription(tx.description),
    Number(tx.amount || 0).toFixed(2),
    tx.currency,
  ].join('|'))
  .digest('hex');

const normalizeDescription = (value: string) => value
  .toUpperCase()
  .replace(/\b\d{6,}\b/g, '#')
  .replace(/\*{2,}[A-Z0-9]+/g, '***')
  .replace(/\s+/g, ' ')
  .trim();

const roundMoney = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

const amountToCad = (amount: number, currency?: string | null, fxRate = DEFAULT_USD_TO_CAD) => (
  (currency || 'CAD').toUpperCase() === 'USD' ? amount * fxRate : amount
);

const parseCsvLine = (line: string) => line
  .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
  .map((value) => value.replace(/^"|"$/g, '').replace(/""/g, '"').trim());

const collectFilesRecursive = (root: string, matcher: (filePath: string) => boolean): string[] => {
  if (!fs.existsSync(root)) return [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursive(fullPath, matcher));
    } else if (entry.isFile() && matcher(fullPath)) {
      files.push(fullPath);
    }
  }
  return files;
};

const investmentStatementAccountId = (filePath: string) => {
  const fileName = path.basename(filePath);
  const accountId = fileName.match(/transactions-([A-Z0-9]+)-\d{4}-\d{2}-\d{2}/i)?.[1];
  if (accountId) return accountId.toUpperCase();
  return fileName.replace(/\.[^.]+$/, '').slice(0, 80);
};

const normalizeStatementAccountNumber = (value: unknown) => String(value || '')
  .toUpperCase()
  .replace(/[^A-Z0-9]/g, '');

const buildStatementAccountOwnerMap = () => {
  const accountOwners = new Map<string, { owner: WealthsimpleOwner; source: StatementOwnerSource }>();

  for (const [accountNumber, owner] of KNOWN_STATEMENT_ACCOUNT_OWNERS.entries()) {
    accountOwners.set(normalizeStatementAccountNumber(accountNumber), { owner, source: 'known_account' });
  }

  const summary = getWealthsimpleSummary() as {
    accounts?: Array<{ number?: string | null; owner?: string | null }>;
  };

  for (const account of summary.accounts || []) {
    const accountNumber = normalizeStatementAccountNumber(account.number);
    if (!accountNumber) continue;
    accountOwners.set(accountNumber, {
      owner: normalizeWealthsimpleOwner(account.owner),
      source: 'wealthsimple_account',
    });
  }

  return accountOwners;
};

const investmentStatementOwner = (
  filePath: string,
  accountId: string,
  accountOwnerMap: Map<string, { owner: WealthsimpleOwner; source: StatementOwnerSource }>,
): { owner: StatementOwner; source: StatementOwnerSource } => {
  const accountOwner = accountOwnerMap.get(normalizeStatementAccountNumber(accountId));
  if (accountOwner) {
    return accountOwner;
  }

  const pathSegments = path.relative(INVESTMENT_STATEMENT_DIR, filePath)
    .split(/[\\/]+/)
    .map((segment) => segment.toLowerCase())
    .filter(Boolean);

  if (pathSegments.includes('shino')) {
    return { owner: 'me', source: 'path_segment' };
  }

  if (pathSegments.includes('ada')) {
    return { owner: 'spouse', source: 'path_segment' };
  }

  return { owner: 'unknown', source: 'unknown' };
};

const investmentStatementTicker = (description: string) => {
  const ticker = description.match(/^([A-Z][A-Z0-9.\-]*)(?:\s+-|\s*:)/)?.[1];
  return ticker ? ticker.toUpperCase().replace(/-/g, '.') : null;
};

const statementFxRate = (description: string) => {
  const value = Number(description.match(/FX Rate:\s*([0-9.]+)/i)?.[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
};

let lastStatementDividendImportAt = 0;
let lastStatementDividendImportResult: {
  scannedFiles: number;
  imported: number;
  dividendRows: number;
  duplicateRows: number;
  duplicateGroups: number;
  unknownOwnerRows: number;
  unknownTickerRows: number;
  usdRows: number;
  usdMissingFxRows: number;
  fxEstimatedRows: number;
  skippedFiles: Array<{ file: string; reason: string }>;
  errors: string[];
} | null = null;

const loadStatementDividends = (rebuild = false) => {
  const result = {
    scannedFiles: 0,
    imported: 0,
    dividendRows: 0,
    duplicateRows: 0,
    duplicateGroups: 0,
    unknownOwnerRows: 0,
    unknownTickerRows: 0,
    usdRows: 0,
    usdMissingFxRows: 0,
    fxEstimatedRows: 0,
    skippedFiles: [] as Array<{ file: string; reason: string }>,
    errors: [] as string[],
  };

  if (!fs.existsSync(INVESTMENT_STATEMENT_DIR)) {
    result.skippedFiles.push({ file: INVESTMENT_STATEMENT_DIR, reason: 'Investment statement folder not found' });
    lastStatementDividendImportAt = Date.now();
    lastStatementDividendImportResult = result;
    return result;
  }

  if (rebuild) {
    clearStatementDividends();
  }

  const files = collectFilesRecursive(
    INVESTMENT_STATEMENT_DIR,
    (filePath) => /\.csv$/i.test(filePath) && /monthly-statement-transactions/i.test(path.basename(filePath)),
  );
  const accountOwnerMap = buildStatementAccountOwnerMap();
  const seenStatementRows = new Set<string>();
  const duplicateStatementRows = new Set<string>();

  for (const filePath of files) {
    result.scannedFiles += 1;
    const fileName = path.basename(filePath);
    try {
      const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).filter((line) => line.trim());
      if (lines.length < 2) {
        result.skippedFiles.push({ file: fileName, reason: 'Empty statement CSV' });
        continue;
      }
      const header = parseCsvLine(lines[0]).map((item) => item.toLowerCase());
      const accountId = investmentStatementAccountId(filePath);
      const ownerResolution = investmentStatementOwner(filePath, accountId, accountOwnerMap);
      const owner = ownerResolution.owner;

      for (const line of lines.slice(1)) {
        const values = parseCsvLine(line);
        const row: Record<string, string> = {};
        header.forEach((key, index) => { row[key] = values[index] || ''; });
        const transaction = (row.transaction || '').toUpperCase();
        const description = row.description || '';
        const amount = Number((row.amount || '0').replace(/[$,\s]/g, ''));
        const occurredAt = row.date;
        const currency = (row.currency || 'CAD').toUpperCase();
        if (transaction !== 'DIV' || !occurredAt || !Number.isFinite(amount) || amount <= 0) continue;

        const ticker = investmentStatementTicker(description);
        const fxRate = statementFxRate(description);
        const fxEstimated = currency === 'USD' && !fxRate;
        const normalizedDescription = normalizeDescription(description);
        const duplicateKey = [
          owner,
          accountId,
          occurredAt,
          normalizedDescription,
          amount.toFixed(2),
          currency,
        ].join('|');
        if (seenStatementRows.has(duplicateKey)) {
          result.duplicateRows += 1;
          duplicateStatementRows.add(duplicateKey);
        } else {
          seenStatementRows.add(duplicateKey);
        }
        if (owner === 'unknown') result.unknownOwnerRows += 1;
        if (!ticker) result.unknownTickerRows += 1;
        if (currency === 'USD') {
          result.usdRows += 1;
          if (!fxRate) result.usdMissingFxRows += 1;
          if (fxEstimated) result.fxEstimatedRows += 1;
        }
        const activityId = `statement:${stableSpendingId({
          account_type: 'dividend',
          account_source: `${owner}:${accountId}`,
          transaction_date: occurredAt,
          post_date: null,
          type: transaction,
          description,
          normalized_description: normalizedDescription,
          amount,
          currency,
          source_file: null,
        })}`;
        const saveResult = saveActualDividend({
          id: activityId,
          activity_id: activityId,
          owner,
          account_id: accountId,
          occurred_at: occurredAt,
          ticker,
          amount,
          currency,
          description,
          raw_data: JSON.stringify({
            statementImportVersion: STATEMENT_IMPORT_VERSION,
            source: 'investment_statement',
            file: fileName,
            fullPath: filePath,
            owner,
            ownerSource: ownerResolution.source,
            accountId,
            transaction,
            fxRate: fxRate || DEFAULT_USD_TO_CAD,
            fxEstimated,
            row,
          }),
        });
        result.imported += saveResult.changes;
        result.dividendRows += 1;
      }
    } catch (error) {
      result.errors.push(`${fileName}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  result.duplicateGroups = duplicateStatementRows.size;
  lastStatementDividendImportAt = Date.now();
  lastStatementDividendImportResult = result;
  return result;
};

const statementDividendsNeedRebuild = () => {
  const statementRows = getActualDividendRows().filter((row) => String(row.activity_id || '').startsWith('statement:'));
  if (!statementRows.length) return false;

  return statementRows.some((row) => {
    const raw = parseJsonField(row.raw_data || '{}') as { statementImportVersion?: number } | string;
    return typeof raw !== 'object' || raw === null || raw.statementImportVersion !== STATEMENT_IMPORT_VERSION;
  });
};

const ensureStatementDividendsLoaded = () => {
  if (Date.now() - lastStatementDividendImportAt < 5 * 60 * 1000 && lastStatementDividendImportResult) {
    return lastStatementDividendImportResult;
  }
  return loadStatementDividends(statementDividendsNeedRebuild());
};

const classifyIncome = (type: string, description: string) => {
  const txType = type.toUpperCase();
  const text = description.toUpperCase();
  if (txType === 'INT' || text.includes('INTEREST EARNED')) {
    return { category: 'Interest', includeDefault: 1 };
  }
  if (txType === 'CASHBACK' || text.includes('CASH BACK') || text.includes('CASHBACK')) {
    return { category: 'Cashback', includeDefault: 1 };
  }
  if (text.includes('PAYROLL') || text.includes('SALARY') || text.includes('HUAWEI') || text.includes('DEPOSIT')) {
    return { category: 'Deposit', includeDefault: 1 };
  }
  if (txType === 'TRFIN' || text.includes('TRANSFER IN') || text.includes('TFR-FR')) {
    return { category: 'Transfer in', includeDefault: 1 };
  }
  if (txType === 'P2P_RECEIVED' || text.includes('CASH RECEIVED') || text.includes('E-TRANSFER')) {
    return { category: 'P2P received', includeDefault: 1 };
  }
  if (txType === 'SPEND_REFUND' || text.includes('REFUND')) {
    return { category: 'Refund', includeDefault: 1 };
  }
  if (txType === 'GIVEAWAY' || text.includes('GIVEAWAY')) {
    return { category: 'Giveaway', includeDefault: 1 };
  }
  return { category: 'Other income', includeDefault: 0 };
};

const median = (values: number[]) => {
  const sorted = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!sorted.length) return 30;
  return sorted[Math.floor(sorted.length / 2)];
};

const dateDiffDays = (from: string, to: string) => Math.max(1, Math.round((new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86400000));

const buildDividendSyncTickers = () => {
  const existing = getDividendTickers();
  if (existing.length) return existing;
  const { universe } = buildIncomeFundUniverse(getPortfolioHoldings());
  return universe.map((item) => item.ticker);
};

const syncDividendEventsForTickers = async (tickers: string[]) => {
  const holdings = getPortfolioHoldings();
  const byTicker = new Map(holdings.map((holding) => [holding.ticker.toUpperCase(), holding]));
  const end = ymd(new Date());
  const start = ymd(new Date(new Date(`${end}T00:00:00`).setMonth(new Date(`${end}T00:00:00`).getMonth() - 18)));
  const synced: string[] = [];

  for (const ticker of Array.from(new Set(tickers.map((item) => item.toUpperCase())))) {
    const holding = byTicker.get(ticker);
    const yahooTicker = toYahooTicker(ticker, holding?.currency || 'CAD');
    const history = await fetchYahooDividendHistory(yahooTicker, start, end);
    if (!history.length) continue;

    for (const event of history) {
      upsertDividendEvent({
        id: stableSpendingId({
          account_type: 'dividend',
          transaction_date: event.date,
          post_date: null,
          type: 'DIVIDEND',
          description: ticker,
          amount: event.amount,
          currency: holding?.currency || 'CAD',
          source_file: 'yahoo',
        }),
        ticker,
        record_date: addDays(event.date, 1),
        ex_dividend_date: event.date,
        payment_date: addDays(event.date, 10),
        amount: event.amount,
        currency: holding?.currency || 'CAD',
      });
    }

    const gaps = history.slice(1).map((event, index) => dateDiffDays(history[index].date, event.date));
    const interval = Math.min(120, Math.max(28, median(gaps)));
    let nextDate = history.at(-1)!.date;
    while (nextDate <= addDays(end, -7)) nextDate = addDays(nextDate, interval);
    const lastAmount = history.at(-1)!.amount;
    upsertDividendEvent({
      id: stableSpendingId({
        account_type: 'dividend',
        transaction_date: nextDate,
        post_date: null,
        type: 'DIVIDEND_FORECAST',
        description: ticker,
        amount: lastAmount,
        currency: holding?.currency || 'CAD',
        source_file: 'yahoo-forecast',
      }),
      ticker,
      record_date: addDays(nextDate, 1),
      ex_dividend_date: nextDate,
      payment_date: addDays(nextDate, 10),
      amount: lastAmount,
      currency: holding?.currency || 'CAD',
    });
    synced.push(ticker);
  }

  return synced;
};

type ProjectionHolding = {
  ticker: string;
  currency: string;
  shares: number;
  marketValue: number;
};

type DividendProjectionRow = ProjectionHolding & {
  yahooTicker: string;
  dividendCurrency: string;
  annualPerShare: number;
  annualCad: number;
  monthlyCad: number;
  frequency: number;
  eventCount: number;
  latestDividendDate: string | null;
  latestDividendAmount: number | null;
  trailingAnnualPerShare: number;
  source: 'statement_recent_actual' | 'yahoo' | 'no_yahoo_dividend_history' | 'error';
  statementMonthlyCad?: number;
  statementAnnualCad?: number;
  statementCoveredMonths?: string[];
  statementMonthsWithPayments?: number;
  statementLatestMonth?: string | null;
  statementLatestMonthCad?: number;
  yahooMonthlyCad?: number;
  yahooAnnualCad?: number;
  projectionMethod?: string;
  confidence?: 'high' | 'medium' | 'low';
  error?: string;
};

type StatementDividendRunRate = {
  ticker: string;
  monthlyCad: number;
  annualCad: number;
  coveredMonths: string[];
  monthsWithPayments: number;
  latestMonth: string | null;
  latestMonthCad: number;
  rowCount: number;
  dominantCurrency: string;
};

const aggregateProjectionHoldings = (): ProjectionHolding[] => {
  const byTicker = new Map<string, ProjectionHolding>();
  for (const holding of portfolioAnalysisHoldings()) {
    const ticker = String(holding.ticker || '').toUpperCase().replace(/-/g, '.');
    const shares = Number(holding.shares || 0);
    if (!ticker || !Number.isFinite(shares) || shares <= 0) continue;
    const currency = (holding.currency || 'CAD').toUpperCase();
    const key = `${ticker}|${currency}`;
    const current = byTicker.get(key) || { ticker, currency, shares: 0, marketValue: 0 };
    current.shares += shares;
    current.marketValue += Number((holding as { market_value?: number | null }).market_value || 0);
    byTicker.set(key, current);
  }
  return Array.from(byTicker.values()).sort((a, b) => b.marketValue - a.marketValue || a.ticker.localeCompare(b.ticker));
};

const dividendFrequency = (history: Array<{ date: string; amount: number }>) => {
  if (history.length <= 1) return 12;
  const gaps = history.slice(1).map((event, index) => dateDiffDays(history[index].date, event.date)).filter((gap) => gap > 0);
  const gap = median(gaps.slice(-8));
  if (gap <= 10) return 52;
  if (gap <= 20) return 24;
  if (gap <= 45) return 12;
  if (gap <= 75) return 6;
  if (gap <= 120) return 4;
  if (gap <= 210) return 2;
  return 1;
};

const normalizeProjectionTicker = (ticker: string | null | undefined) => String(ticker || '')
  .toUpperCase()
  .replace(/-/g, '.')
  .replace(/\.TO$/, '')
  .trim();

const buildStatementDividendRunRates = (): {
  rates: Map<string, StatementDividendRunRate>;
  coveredMonths: string[];
  dividendRows: number;
} => {
  ensureStatementDividendsLoaded();
  const dividends = getActualDividendRows();
  const currentMonth = ymd(new Date()).slice(0, 7);
  const monthlyByTicker = new Map<string, Map<string, number>>();
  const rowCountByTicker = new Map<string, number>();
  const currencyByTicker = new Map<string, Map<string, number>>();
  const months = new Set<string>();

  for (const dividend of dividends) {
    const ticker = normalizeProjectionTicker(dividend.ticker);
    const amount = Number(dividend.amount || 0);
    const occurredAt = String(dividend.occurred_at || '');
    if (!ticker || !amount || !occurredAt) continue;
    const month = occurredAt.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month) || month >= currentMonth) continue;

    const raw = parseJsonField(dividend.raw_data || '{}') as { fxRate?: number } | string;
    const fxRate = typeof raw === 'object' && raw !== null && Number(raw.fxRate) > 0 ? Number(raw.fxRate) : DEFAULT_USD_TO_CAD;
    const currency = (dividend.currency || 'CAD').toUpperCase();
    const cadAmount = amountToCad(amount, currency, fxRate);

    const tickerMonths = monthlyByTicker.get(ticker) || new Map<string, number>();
    tickerMonths.set(month, (tickerMonths.get(month) || 0) + cadAmount);
    monthlyByTicker.set(ticker, tickerMonths);
    rowCountByTicker.set(ticker, (rowCountByTicker.get(ticker) || 0) + 1);

    const currencies = currencyByTicker.get(ticker) || new Map<string, number>();
    currencies.set(currency, (currencies.get(currency) || 0) + 1);
    currencyByTicker.set(ticker, currencies);
    months.add(month);
  }

  const coveredMonths = Array.from(months).sort().slice(-3);
  const denominator = coveredMonths.length || 1;
  const rates = new Map<string, StatementDividendRunRate>();

  for (const [ticker, tickerMonths] of monthlyByTicker.entries()) {
    const totalCad = coveredMonths.reduce((sum, month) => sum + (tickerMonths.get(month) || 0), 0);
    if (totalCad <= 0) continue;
    const monthsWithPayments = coveredMonths.filter((month) => (tickerMonths.get(month) || 0) > 0).length;
    const latestMonth = Array.from(tickerMonths.keys()).filter((month) => coveredMonths.includes(month)).sort().at(-1) || null;
    const currencies = currencyByTicker.get(ticker) || new Map<string, number>();
    const dominantCurrency = Array.from(currencies.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'CAD';
    const monthlyCad = totalCad / denominator;

    rates.set(ticker, {
      ticker,
      monthlyCad: roundMoney(monthlyCad),
      annualCad: roundMoney(monthlyCad * 12),
      coveredMonths,
      monthsWithPayments,
      latestMonth,
      latestMonthCad: roundMoney(latestMonth ? tickerMonths.get(latestMonth) || 0 : 0),
      rowCount: rowCountByTicker.get(ticker) || 0,
      dominantCurrency,
    });
  }

  return { rates, coveredMonths, dividendRows: dividends.length };
};

const mapWithLimit = async <T, R>(items: T[], limit: number, mapper: (item: T, index: number) => Promise<R>) => {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
};

const buildDividendProjection = async (refresh = false) => {
  const holdings = aggregateProjectionHoldings();
  const signature = holdings.map((holding) => `${holding.ticker}:${holding.currency}:${roundMoney(holding.shares)}`).join('|');
  const cacheKey = `dividend-projection:${signature}`;
  if (refresh) responseCache.delete(cacheKey);

  return getCached(cacheKey, 6 * 60 * 60 * 1000, async () => {
    const end = ymd(new Date());
    const start = ymd(new Date(new Date(`${end}T00:00:00`).setMonth(new Date(`${end}T00:00:00`).getMonth() - 18)));
    const trailingStart = addDays(end, -365);
    const statementRunRates = buildStatementDividendRunRates();
    const applyStatementRunRate = (holding: ProjectionHolding, row: DividendProjectionRow): DividendProjectionRow => {
      const statement = statementRunRates.rates.get(normalizeProjectionTicker(holding.ticker));
      if (!statement || statement.monthlyCad <= 0) return row;
      const yahooAnnualCad = row.annualCad;
      const yahooMonthlyCad = row.monthlyCad;
      return {
        ...row,
        annualCad: statement.annualCad,
        monthlyCad: statement.monthlyCad,
        source: 'statement_recent_actual',
        statementMonthlyCad: statement.monthlyCad,
        statementAnnualCad: statement.annualCad,
        statementCoveredMonths: statement.coveredMonths,
        statementMonthsWithPayments: statement.monthsWithPayments,
        statementLatestMonth: statement.latestMonth,
        statementLatestMonthCad: statement.latestMonthCad,
        yahooMonthlyCad,
        yahooAnnualCad,
        projectionMethod: 'recent_actual_3_complete_months',
        confidence: statement.monthsWithPayments >= 2 ? 'high' : 'medium',
      };
    };

    const rows = await mapWithLimit(holdings, 6, async (holding): Promise<DividendProjectionRow> => {
      const statement = statementRunRates.rates.get(normalizeProjectionTicker(holding.ticker));
      const dividendCurrency = statement?.dominantCurrency || holding.currency;
      const yahooTicker = toYahooTicker(holding.ticker, dividendCurrency);
      try {
        const history = await fetchYahooDividendHistory(yahooTicker, start, end);
        if (!history.length) {
          return applyStatementRunRate(holding, {
            ...holding,
            yahooTicker,
            dividendCurrency,
            annualPerShare: 0,
            annualCad: 0,
            monthlyCad: 0,
            frequency: 0,
            eventCount: 0,
            latestDividendDate: null,
            latestDividendAmount: null,
            trailingAnnualPerShare: 0,
            source: 'no_yahoo_dividend_history',
            projectionMethod: 'no_yahoo_dividend_history',
            confidence: 'low',
          });
        }

        for (const event of history) {
          upsertDividendEvent({
            id: stableSpendingId({
              account_type: 'dividend',
              account_source: 'yahoo',
              transaction_date: event.date,
              post_date: null,
              type: 'DIVIDEND',
              description: `${holding.ticker}:${event.date}`,
              amount: event.amount,
              currency: dividendCurrency,
              source_file: null,
            }),
            ticker: holding.ticker,
            record_date: addDays(event.date, 1),
            ex_dividend_date: event.date,
            payment_date: addDays(event.date, 10),
            amount: event.amount,
            currency: dividendCurrency,
          });
        }

        const frequency = dividendFrequency(history);
        const trailing = history.filter((event) => event.date >= trailingStart);
        const sample = (trailing.length ? trailing : history).slice(-Math.max(1, Math.min(frequency || 1, trailing.length || history.length)));
        const averageDividend = average(sample.map((event) => event.amount));
        const annualPerShare = averageDividend * frequency;
        const trailingAnnualPerShare = trailing.reduce((sum, event) => sum + event.amount, 0);
        const latest = history.at(-1)!;
        const annualNative = annualPerShare * holding.shares;
        const annualCad = amountToCad(annualNative, dividendCurrency);

        return applyStatementRunRate(holding, {
          ...holding,
          yahooTicker,
          dividendCurrency,
          annualPerShare: roundMoney(annualPerShare),
          annualCad: roundMoney(annualCad),
          monthlyCad: roundMoney(annualCad / 12),
          frequency,
          eventCount: history.length,
          latestDividendDate: latest.date,
          latestDividendAmount: latest.amount,
          trailingAnnualPerShare: roundMoney(trailingAnnualPerShare),
          source: 'yahoo',
          projectionMethod: 'yahoo_current_shares',
          confidence: 'medium',
        });
      } catch (error) {
        return applyStatementRunRate(holding, {
          ...holding,
          yahooTicker,
          dividendCurrency,
          annualPerShare: 0,
          annualCad: 0,
          monthlyCad: 0,
          frequency: 0,
          eventCount: 0,
          latestDividendDate: null,
          latestDividendAmount: null,
          trailingAnnualPerShare: 0,
          source: 'error',
          projectionMethod: 'yahoo_error',
          confidence: 'low',
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });

    const included = rows.filter((row) => row.annualCad > 0);
    const annualCad = roundMoney(included.reduce((sum, row) => sum + row.annualCad, 0));
    const statementBacked = rows.filter((row) => row.source === 'statement_recent_actual').length;
    const yahooBacked = rows.filter((row) => row.source === 'yahoo').length;
    return {
      source: 'statement_recent_actual+yahoo_current_holdings',
      generatedAt: new Date().toISOString(),
      holdingsCount: holdings.length,
      dividendPayers: included.length,
      statementBacked,
      yahooBacked,
      noData: rows.filter((row) => row.annualCad <= 0).length,
      statementCoveredMonths: statementRunRates.coveredMonths,
      statementDividendRows: statementRunRates.dividendRows,
      annualCad,
      monthlyCad: roundMoney(annualCad / 12),
      rows,
    };
  }, (projection) => projection.holdingsCount === 0 || projection.rows.some((row) => row.annualCad > 0));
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

const buildPortfolioSummary = async (refreshProjection = false) => {
  ensureStatementDividendsLoaded();
  const summary = getWealthsimpleSummary() as {
    holdings: Array<{ ticker: string; shares: number; cost_basis: number | null; market_value: number | null; currency: string }>;
    dividends: Array<{ ticker: string | null; amount: number | null; currency: string | null }>;
    accounts: Array<{ name?: string | null; account_type?: string | null; net_liquidation_value?: number | null; currency?: string | null; owner?: string | null }>;
    netWorth: Array<{ snapshot_date?: string | null; net_liquidation_value?: number | null; net_deposits?: number | null; currency?: string | null }>;
    syncState: unknown;
  };
  const holdings = summary.holdings || [];
  const holdingsMarketValue = holdings.reduce((sum, item) => sum + Number(item.market_value || 0), 0);
  const accountMarketValue = (summary.accounts || []).reduce((sum, item) => sum + Number(item.net_liquidation_value || 0), 0);
  const currentNetWorth = (summary.netWorth || [])
    .filter((item) => item.snapshot_date === 'current')
    .reduce((sum, item) => sum + Number(item.net_liquidation_value || 0), 0);
  const totalMarketValue = holdingsMarketValue || accountMarketValue || currentNetWorth;
  const dividendProjection = await buildDividendProjection(refreshProjection);
  const annualDividendEstimate = dividendProjection.annualCad;
  return {
    ...summary,
    totalMarketValue,
    annualDividendEstimate,
    monthlyDividendEstimate: dividendProjection.monthlyCad,
    dividendProjection,
    passiveIncomeTarget: 8100,
    targetProgress: Math.round((dividendProjection.monthlyCad / 8100) * 1000) / 10,
    allocation: holdings.map((item) => ({
      ...item,
      allocationPct: totalMarketValue > 0 ? Math.round((Number(item.market_value || 0) / totalMarketValue) * 1000) / 10 : 0,
      costVsMarket: item.cost_basis ? Math.round((Number(item.market_value || 0) - Number(item.cost_basis)) * 100) / 100 : null,
    })),
  };
};

const accountLayer = (account: { name?: string | null; account_type?: string | null }) => {
  const value = `${account.name || ''} ${account.account_type || ''}`.toLowerCase();
  if (value.includes('crypto')) return 4;
  if (value.includes('direct_index') || value.includes('direct indexing')) return 2;
  if (value.includes('managed') || value.includes('private')) return 3;
  return 1;
};

const buildPortfolioLayers = () => {
  const summary = getWealthsimpleSummary() as {
    accounts?: Array<{ name?: string | null; account_type?: string | null; net_liquidation_value?: number | null }>;
  };
  const accounts = summary.accounts || [];
  const totalValue = accounts.reduce((sum, account) => sum + Number(account.net_liquidation_value || 0), 0);
  const labels: Record<number, string> = {
    1: 'Public income and ETF core',
    2: 'Direct indexing',
    3: 'Managed strategies and private credit',
    4: 'Crypto',
  };

  return [1, 2, 3, 4].map((layer) => {
    const layerAccounts = accounts.filter((account) => accountLayer(account) === layer);
    const total = layerAccounts.reduce((sum, account) => sum + Number(account.net_liquidation_value || 0), 0);
    return {
      layer,
      label: labels[layer],
      total_value: Math.round(total * 100) / 100,
      count: layerAccounts.length,
      pct_of_portfolio: totalValue > 0 ? Math.round((total / totalValue) * 1000) / 10 : 0,
    };
  });
};

const buildMonthlyDividendSummary = () => {
  const statementImport = ensureStatementDividendsLoaded();
  const dividends = getActualDividendRows();
  const scopes = ['family', 'me', 'spouse', 'unknown'];
  const rowsByScope: Record<string, Map<string, { month: string; cadTotal: number; usdTotal: number; totalCad: number; count: number }>> = {};
  const tickerRowsByScope: Record<string, Map<string, Map<string, number>>> = {};
  const tickerCountsByScope: Record<string, Map<string, Map<string, number>>> = {};
  const qualityByMonth = new Map<string, {
    month: string;
    dividendRows: number;
    unknownOwnerRows: number;
    unknownTickerRows: number;
    usdRows: number;
    usdMissingFxRows: number;
    fxEstimatedRows: number;
    owners: Record<string, { rows: number; totalCad: number }>;
    accounts: Record<string, { owner: string; rows: number; totalCad: number }>;
  }>();

  for (const scope of scopes) {
    rowsByScope[scope] = new Map();
    tickerRowsByScope[scope] = new Map();
    tickerCountsByScope[scope] = new Map();
  }

  const addMonthly = (scope: string, month: string, amount: number, currency: string, cadAmount: number) => {
    const rows = rowsByScope[scope] || rowsByScope.family;
    const current = rows.get(month) || { month, cadTotal: 0, usdTotal: 0, totalCad: 0, count: 0 };
    if (currency === 'USD') {
      current.usdTotal += amount;
    } else {
      current.cadTotal += amount;
    }
    current.totalCad += cadAmount;
    current.count += 1;
    rows.set(month, current);
  };

  const addTicker = (scope: string, month: string, ticker: string, cadAmount: number) => {
    const scopeTickerRows = tickerRowsByScope[scope] || tickerRowsByScope.family;
    const currentTickerRows = scopeTickerRows.get(month) || new Map<string, number>();
    currentTickerRows.set(ticker, (currentTickerRows.get(ticker) || 0) + cadAmount);
    scopeTickerRows.set(month, currentTickerRows);

    const scopeTickerCounts = tickerCountsByScope[scope] || tickerCountsByScope.family;
    const currentTickerCounts = scopeTickerCounts.get(month) || new Map<string, number>();
    currentTickerCounts.set(ticker, (currentTickerCounts.get(ticker) || 0) + 1);
    scopeTickerCounts.set(month, currentTickerCounts);
  };

  const addQuality = (month: string, owner: string, accountId: string, ticker: string, currency: string, cadAmount: number, fxEstimated: boolean) => {
    const current = qualityByMonth.get(month) || {
      month,
      dividendRows: 0,
      unknownOwnerRows: 0,
      unknownTickerRows: 0,
      usdRows: 0,
      usdMissingFxRows: 0,
      fxEstimatedRows: 0,
      owners: {},
      accounts: {},
    };
    current.dividendRows += 1;
    if (owner === 'unknown') current.unknownOwnerRows += 1;
    if (!ticker || ticker === 'UNASSIGNED') current.unknownTickerRows += 1;
    if (currency === 'USD') {
      current.usdRows += 1;
      if (fxEstimated) current.usdMissingFxRows += 1;
    }
    if (fxEstimated) current.fxEstimatedRows += 1;

    const ownerRow = current.owners[owner] || { rows: 0, totalCad: 0 };
    ownerRow.rows += 1;
    ownerRow.totalCad += cadAmount;
    current.owners[owner] = ownerRow;

    const accountKey = accountId || 'unknown-account';
    const accountRow = current.accounts[accountKey] || { owner, rows: 0, totalCad: 0 };
    accountRow.rows += 1;
    accountRow.totalCad += cadAmount;
    current.accounts[accountKey] = accountRow;
    qualityByMonth.set(month, current);
  };

  for (const dividend of dividends) {
    const amount = Number(dividend.amount || 0);
    if (!amount || !dividend.occurred_at) continue;
    const raw = parseJsonField(dividend.raw_data || '{}') as Record<string, unknown> | string;
    const rawObject = typeof raw === 'object' && raw !== null ? raw : {};
    const fxRate = Number(rawObject.fxRate) > 0 ? Number(rawObject.fxRate) : DEFAULT_USD_TO_CAD;
    const month = String(dividend.occurred_at).slice(0, 7);
    const currency = String(dividend.currency || 'CAD').toUpperCase();
    const cadAmount = amountToCad(amount, currency, fxRate);
    const owner = ['me', 'spouse'].includes(String(dividend.owner)) ? String(dividend.owner) : 'unknown';
    const accountId = String(dividend.account_id || rawObject.accountId || '').toUpperCase();
    const ticker = String(dividend.ticker || 'Unassigned').toUpperCase();
    const fxEstimated = Boolean(rawObject.fxEstimated) || (currency === 'USD' && Number(rawObject.statementImportVersion) < STATEMENT_IMPORT_VERSION);
    const activeScopes = ['family', owner];

    for (const scope of activeScopes) {
      addMonthly(scope, month, amount, currency, cadAmount);
      addTicker(scope, month, ticker, cadAmount);
    }
    addQuality(month, owner, accountId, ticker, currency, cadAmount, fxEstimated);
  }

  const toMonthly = (rows: Map<string, { month: string; cadTotal: number; usdTotal: number; totalCad: number; count: number }>) => Array.from(rows.values())
    .map((item) => ({
      ...item,
      cadTotal: roundMoney(item.cadTotal),
      usdTotal: roundMoney(item.usdTotal),
      totalCad: roundMoney(item.totalCad),
    }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const toMonthlyByTicker = (tickerRows: Map<string, Map<string, number>>, tickerCounts: Map<string, Map<string, number>>) => Array.from(tickerRows.entries())
    .map(([month, tickers]) => ({
      month,
      tickers: Array.from(tickers.entries())
        .map(([ticker, totalCad]) => ({
          ticker,
          totalCad: roundMoney(totalCad),
          count: tickerCounts.get(month)?.get(ticker) || 0,
        }))
        .sort((a, b) => b.totalCad - a.totalCad),
    }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const buildInsight = (scope: string) => {
    const monthly = toMonthly(rowsByScope[scope]);
    const tickerRows = tickerRowsByScope[scope];
    const tickerCounts = tickerCountsByScope[scope];
    const latestMonth = monthly.at(-1)?.month || null;
    const previousMonth = monthly.length > 1 ? monthly.at(-2)?.month || null : null;
    const latestTotal = latestMonth ? rowsByScope[scope].get(latestMonth)?.totalCad || 0 : 0;
    const previousTotal = previousMonth ? rowsByScope[scope].get(previousMonth)?.totalCad || 0 : 0;
    const latestTickers = latestMonth ? tickerRows.get(latestMonth) || new Map<string, number>() : new Map<string, number>();
    const previousTickers = previousMonth ? tickerRows.get(previousMonth) || new Map<string, number>() : new Map<string, number>();
    const latestCounts = latestMonth ? tickerCounts.get(latestMonth) || new Map<string, number>() : new Map<string, number>();
    const previousCounts = previousMonth ? tickerCounts.get(previousMonth) || new Map<string, number>() : new Map<string, number>();
    const allTickers = Array.from(new Set([...latestTickers.keys(), ...previousTickers.keys()]));
    const tickerChanges = allTickers
      .map((ticker) => {
        const currentCad = latestTickers.get(ticker) || 0;
        const previousCad = previousTickers.get(ticker) || 0;
        return {
          ticker,
          currentCad: roundMoney(currentCad),
          previousCad: roundMoney(previousCad),
          changeCad: roundMoney(currentCad - previousCad),
        };
      })
      .sort((a, b) => Math.abs(b.changeCad) - Math.abs(a.changeCad));
    const topIncreases = tickerChanges.filter((item) => item.changeCad > 0).sort((a, b) => b.changeCad - a.changeCad).slice(0, 5);
    const topDecreases = tickerChanges.filter((item) => item.changeCad < 0).sort((a, b) => a.changeCad - b.changeCad).slice(0, 5);
    const changeCad = roundMoney(latestTotal - previousTotal);
    const changePct = previousTotal > 0 ? Math.round((changeCad / previousTotal) * 1000) / 10 : null;
    const topTicker = latestTickers.size ? Array.from(latestTickers.entries()).sort((a, b) => b[1] - a[1])[0] : null;
    const topTickerShare = topTicker && latestTotal > 0 ? Math.round((topTicker[1] / latestTotal) * 1000) / 10 : 0;
    const absPct = Math.abs(changePct || 0);
    const status = !previousMonth ? 'insufficient_history' : absPct <= 20 ? 'healthy' : absPct <= 40 ? 'watch' : 'large_move';
    const frequencySignals = allTickers
      .map((ticker) => ({
        ticker,
        currentCount: latestCounts.get(ticker) || 0,
        previousCount: previousCounts.get(ticker) || 0,
      }))
      .filter((item) => item.currentCount !== item.previousCount)
      .sort((a, b) => Math.abs(b.currentCount - b.previousCount) - Math.abs(a.currentCount - a.previousCount))
      .slice(0, 5);
    const quality = latestMonth ? qualityByMonth.get(latestMonth) : null;
    const missingOwners = scope === 'family' && quality
      ? ['me', 'spouse'].filter((owner) => !quality.owners[owner]?.rows)
      : [];
    const anomalies = [
      ...(topTicker && topTickerShare >= 35 ? [`${topTicker[0]} contributes ${topTickerShare}% of the latest month.`] : []),
      ...(topIncreases.filter((item) => item.previousCad === 0 && item.currentCad >= 25).slice(0, 3).map((item) => `${item.ticker} appears this month but was absent last month.`)),
      ...(topDecreases.filter((item) => item.currentCad === 0 && item.previousCad >= 25).slice(0, 3).map((item) => `${item.ticker} paid last month but not this month.`)),
      ...(frequencySignals.slice(0, 2).map((item) => `${item.ticker} payment count changed from ${item.previousCount} to ${item.currentCount}.`)),
      ...(quality?.unknownOwnerRows ? [`${quality.unknownOwnerRows} rows have unknown owner mapping.`] : []),
      ...(quality?.unknownTickerRows ? [`${quality.unknownTickerRows} rows have unknown ticker mapping.`] : []),
      ...(quality?.fxEstimatedRows ? [`${quality.fxEstimatedRows} USD rows use estimated FX.`] : []),
      ...(missingOwners.length ? [`Missing owner data for ${missingOwners.join(', ')} in ${latestMonth}.`] : []),
      ...(status === 'large_move' ? [`Month-over-month move is ${changePct}% and should be checked for timing or one-off payouts.`] : []),
    ];

    return {
      scope,
      latestMonth,
      previousMonth,
      latestTotalCad: roundMoney(latestTotal),
      previousTotalCad: roundMoney(previousTotal),
      changeCad,
      changePct,
      status,
      topIncreases,
      topDecreases,
      frequencySignals,
      anomalies,
    };
  };

  const monthlyByScope = Object.fromEntries(scopes.map((scope) => [scope, toMonthly(rowsByScope[scope])]));
  const monthlyByTickerByScope = Object.fromEntries(scopes.map((scope) => [scope, toMonthlyByTicker(tickerRowsByScope[scope], tickerCountsByScope[scope])]));
  const insightsByScope = Object.fromEntries(scopes.map((scope) => [scope, buildInsight(scope)]));
  const dataQualityByMonth = Array.from(qualityByMonth.values())
    .map((item) => {
      const owners = Object.fromEntries(Object.entries(item.owners).map(([owner, value]) => [owner, { ...value, totalCad: roundMoney(value.totalCad) }]));
      const accounts = Object.fromEntries(Object.entries(item.accounts).map(([account, value]) => [account, { ...value, totalCad: roundMoney(value.totalCad) }]));
      const missingOwners = ['me', 'spouse'].filter((owner) => !item.owners[owner]?.rows);
      return {
        ...item,
        owners,
        accounts,
        ownerCoverageComplete: missingOwners.length === 0,
        missingOwners,
      };
    })
    .sort((a, b) => a.month.localeCompare(b.month));

  return {
    monthly: monthlyByScope.family,
    monthlyByTicker: monthlyByTickerByScope.family,
    insight: insightsByScope.family,
    statementImport,
    ownerLabels: { family: 'Family total', me: 'Shino', spouse: 'Ada', unknown: 'Unknown' },
    defaultScope: 'family',
    monthlyByScope,
    monthlyByTickerByScope,
    insightsByScope,
    dataQualityByMonth,
  };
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

const portfolioMarketRadarUniverse = (): RadarUniverseItem[] => {
  const byTicker = new Map<string, RadarUniverseItem>();
  for (const holding of portfolioAnalysisHoldings()) {
    const ticker = String(holding.ticker || '').toUpperCase();
    const yahooTicker = toYahooTicker(ticker, holding.currency || 'CAD');
    byTicker.set(yahooTicker, {
      ticker: yahooTicker,
      displayTicker: ticker.replace(/\.TO$/, ''),
      name: ticker,
      sector: 'Current holdings',
      industry: holding.account_name || 'Wealthsimple holding',
      region: (holding.currency || 'CAD') === 'USD' ? 'US' : 'CA',
      benchmark: (holding.currency || 'CAD') === 'USD' ? 'SPY' : 'XIU.TO',
      source: 'current holdings',
    });
  }
  return Array.from(byTicker.values());
};

const marketRadarCacheKey = (holdings = portfolioMarketRadarUniverse()) => (
  `market:radar:v1:${holdings.map((item) => item.ticker).sort().join('|')}:${process.env.MARKET_RADAR_WATCHLIST || ''}:${process.env.MARKET_RADAR_MAX_TICKERS || ''}`
);

const loadMarketRadarReport = async (refresh = false) => {
  const holdings = portfolioMarketRadarUniverse();
  const cacheKey = marketRadarCacheKey(holdings);
  if (refresh) responseCache.delete(cacheKey);
  return getCached(
    cacheKey,
    12 * 60 * 60 * 1000,
    () => buildMarketRadarReport(holdings),
    (value) => value.dataQuality.successful > 0,
  );
};

type TickerProfile = {
  ticker: string;
  displayTicker: string;
  companyName: string;
  exchange: string;
  region: 'US' | 'CA' | 'Unknown';
  sector: string;
  industry: string;
  summary: string;
  website: string | null;
  searchUrl: string;
  source: string;
  dataQuality: 'profile' | 'partial' | 'fallback';
};

const tickerSearchUrl = (ticker: string, name?: string) => {
  const query = [ticker, name, 'stock company profile'].filter(Boolean).join(' ');
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
};

const normalizeTickerForProfile = (ticker: string) => {
  const value = String(ticker || '').trim().toUpperCase();
  if (!value) return '';
  if (value.endsWith('.TO')) return value;
  if (value.includes('-')) return value;
  return value.replace(/\.(?=[^.]+$)/, '-');
};

const fetchYahooTickerProfile = async (ticker: string) => {
  const url = new URL(`https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}`);
  url.searchParams.set('modules', 'price,summaryProfile,assetProfile');
  const data = await fetchJson<any>(url.toString());
  const result = data?.quoteSummary?.result?.[0];
  if (!result) {
    const searchUrl = new URL('https://query1.finance.yahoo.com/v1/finance/search');
    searchUrl.searchParams.set('q', ticker);
    searchUrl.searchParams.set('quotesCount', '1');
    searchUrl.searchParams.set('newsCount', '0');
    const searchData = await fetchJson<any>(searchUrl.toString());
    const quote = searchData?.quotes?.[0];
    if (!quote) return null;
    return {
      companyName: quote.longname || quote.shortname || quote.symbol || '',
      exchange: quote.exchDisp || quote.exchange || '',
      region: ticker.endsWith('.TO') ? 'CA' : 'US',
      sector: quote.sector || '',
      industry: quote.industry || '',
      summary: quote.longname || quote.shortname
        ? `${quote.longname || quote.shortname} is listed as ${quote.quoteType || 'a security'} on ${quote.exchDisp || quote.exchange || 'its exchange'}.`
        : '',
      website: null,
    };
  }
  const price = result.price || {};
  const profile = result.summaryProfile || result.assetProfile || {};
  return {
    companyName: price.longName || price.shortName || price.displayName || '',
    exchange: price.exchangeName || price.fullExchangeName || price.exchange || '',
    region: ticker.endsWith('.TO') ? 'CA' : price.marketState ? 'US' : 'Unknown',
    sector: profile.sector || '',
    industry: profile.industry || '',
    summary: profile.longBusinessSummary || '',
    website: profile.website || null,
  };
};

const buildTickerProfile = async (tickerInput: string): Promise<TickerProfile> => {
  const ticker = normalizeTickerForProfile(tickerInput);
  if (!ticker) {
    const searchUrl = tickerSearchUrl('');
    return {
      ticker: '',
      displayTicker: '',
      companyName: 'Unknown ticker',
      exchange: '',
      region: 'Unknown',
      sector: 'Unknown',
      industry: 'Unknown',
      summary: 'No ticker was supplied.',
      website: null,
      searchUrl,
      source: 'fallback',
      dataQuality: 'fallback',
    };
  }

  const holdings = portfolioMarketRadarUniverse();
  const universe = await getCached(
    `market:radar-universe:${holdings.map((item) => item.ticker).sort().join('|')}`,
    12 * 60 * 60 * 1000,
    () => fetchMarketRadarUniverse(holdings),
  );
  const universeHit = universe.find((item) => (
    item.ticker === ticker ||
    item.displayTicker.toUpperCase() === ticker.replace(/-/g, '.').replace(/\.TO$/, '') ||
    item.ticker.replace(/-/g, '.') === ticker.replace(/-/g, '.')
  ));
  const profileTicker = universeHit?.ticker || ticker;
  const displayTicker = universeHit?.displayTicker || profileTicker.replace(/-/g, '.').replace(/\.TO$/, '');
  const yahoo = await getCached(
    `ticker-profile:yahoo:${profileTicker}`,
    24 * 60 * 60 * 1000,
    () => fetchYahooTickerProfile(profileTicker),
    (value) => Boolean(value),
  );
  const companyName = yahoo?.companyName || universeHit?.name || displayTicker || ticker;
  const sector = yahoo?.sector || universeHit?.sector || 'Unknown';
  const industry = yahoo?.industry || universeHit?.industry || 'Unknown';
  const summary = yahoo?.summary || (
    universeHit
      ? `${companyName} is listed in the ${sector} sector and ${industry} industry in this app universe.`
      : 'No company profile is available from the current local data. Open web search to research this ticker.'
  );
  return {
    ticker: profileTicker,
    displayTicker,
    companyName,
    exchange: yahoo?.exchange || (profileTicker.endsWith('.TO') ? 'Toronto Stock Exchange' : ''),
    region: (yahoo?.region as TickerProfile['region']) || universeHit?.region || (profileTicker.endsWith('.TO') ? 'CA' : 'US'),
    sector,
    industry,
    summary,
    website: yahoo?.website || null,
    searchUrl: tickerSearchUrl(displayTicker, companyName),
    source: yahoo?.companyName || yahoo?.summary ? 'Yahoo Finance profile' : universeHit ? universeHit.source : 'fallback search',
    dataQuality: yahoo?.summary ? 'profile' : universeHit ? 'partial' : 'fallback',
  };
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

type AssistantProviderResult = {
  answer: string;
  providerUsed: 'local-help' | 'local-model-proxy' | 'direct-gemini';
  modelUsed: string;
};

type AssistantMode = 'auto' | 'fast' | 'balanced' | 'deep';
type AssistantModelCandidate = {
  provider: 'local-model-proxy' | 'direct-gemini';
  model: string;
};

const LOCAL_MODEL_PROXY_URL = process.env.LOCAL_MODEL_PROXY_URL || process.env.HERMES_MODEL_PROXY_URL || 'http://127.0.0.1:11991/v1/chat/completions';
const LOCAL_MODEL_PROXY_TIMEOUT_MS = Number(process.env.LOCAL_MODEL_PROXY_TIMEOUT_MS || 65000);
const LOCAL_MODEL_PROXY_PRO_TIMEOUT_MS = Number(process.env.LOCAL_MODEL_PROXY_PRO_TIMEOUT_MS || 190000);
const LOCAL_MODEL_PROXY_CODEX_TIMEOUT_MS = Number(process.env.LOCAL_MODEL_PROXY_CODEX_TIMEOUT_MS || 610000);
const ASSISTANT_FAST_MODEL = process.env.ASSISTANT_FAST_MODEL || process.env.LOCAL_MODEL_PROXY_MODEL || process.env.HERMES_MODEL_PROXY_MODEL || 'gemini-3.1-flash-lite';
const ASSISTANT_FAST_DIRECT_MODEL = process.env.ASSISTANT_FAST_DIRECT_MODEL || process.env.ASSISTANT_DIRECT_FAST_MODEL || 'gemini-2.5-flash';
const ASSISTANT_BALANCED_MODEL = process.env.ASSISTANT_BALANCED_MODEL || 'gemini-2.5-pro';
const ASSISTANT_BALANCED_DIRECT_MODEL = process.env.ASSISTANT_BALANCED_DIRECT_MODEL || process.env.ASSISTANT_DIRECT_BALANCED_MODEL || ASSISTANT_BALANCED_MODEL;
const ASSISTANT_DEEP_MODEL = process.env.ASSISTANT_DEEP_MODEL || 'codex-gpt-5.5';
const ASSISTANT_CLAUDE_FALLBACK_MODEL = process.env.ASSISTANT_CLAUDE_FALLBACK_MODEL || 'claude-haiku-4.5';
const ASSISTANT_CLAUDE_DEEP_FALLBACK_MODEL = process.env.ASSISTANT_CLAUDE_DEEP_FALLBACK_MODEL || 'claude-sonnet-4';

const localProxyHealthUrl = () => {
  try {
    const url = new URL(LOCAL_MODEL_PROXY_URL);
    url.pathname = '/health';
    url.search = '';
    return url.toString();
  } catch {
    return 'http://127.0.0.1:11991/health';
  }
};

const assistantTimeoutForModel = (model: string) => {
  if (model.includes('codex')) return LOCAL_MODEL_PROXY_CODEX_TIMEOUT_MS;
  if (model.includes('pro') || model.includes('sonnet') || model.includes('opus')) return LOCAL_MODEL_PROXY_PRO_TIMEOUT_MS;
  return LOCAL_MODEL_PROXY_TIMEOUT_MS;
};

const normalizeAssistantMode = (mode: unknown): AssistantMode => {
  if (mode === 'fast' || mode === 'balanced' || mode === 'deep') return mode;
  return 'auto';
};

const callHermesLocalModelProxy = async (
  prompt: string,
  model: string,
  fallbackChain: string[] = [],
): Promise<AssistantProviderResult | null> => {
  if (String(process.env.LOCAL_MODEL_PROXY_DISABLED || '').toLowerCase() === 'true') {
    fallbackChain.push(`local-model-proxy:${model}:disabled`);
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), assistantTimeoutForModel(model));

  try {
    const response = await fetch(LOCAL_MODEL_PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'You are Jin Xiaobao, an educational assistant inside the GET RICH personal finance dashboard.' },
          { role: 'user', content: prompt },
        ],
        max_tokens: 900,
        temperature: 0.3,
      }),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = typeof payload?.message === 'string' ? payload.message : `HTTP ${response.status}`;
      throw new Error(message);
    }
    const answer = payload?.choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) {
      throw new Error('Local model proxy returned an empty answer.');
    }
    fallbackChain.push(`local-model-proxy:${model}:ok`);
    return {
      answer: answer.trim(),
      providerUsed: 'local-model-proxy',
      modelUsed: model,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fallbackChain.push(`local-model-proxy:${model}:failed:${message}`);
    console.warn('Hermes local model proxy unavailable, falling back if possible:', message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

const callGeminiAssistant = async (
  prompt: string,
  model: string,
  fallbackChain: string[] = [],
): Promise<AssistantProviderResult | null> => {
  const geminiClient = getGeminiClient();
  if (!geminiClient) {
    fallbackChain.push(`direct-gemini:${model}:missing-key`);
    return null;
  }
  if (!model.startsWith('gemini-')) {
    fallbackChain.push(`direct-gemini:${model}:unsupported`);
    return null;
  }

  try {
    const response = await geminiClient.models.generateContent({
      model,
      contents: prompt,
    });
    const answer = response.text?.trim();
    if (!answer) {
      fallbackChain.push(`direct-gemini:${model}:empty`);
      return null;
    }
    fallbackChain.push(`direct-gemini:${model}:ok`);
    return { answer, providerUsed: 'direct-gemini', modelUsed: model };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fallbackChain.push(`direct-gemini:${model}:failed:${message}`);
    console.warn('Direct Gemini assistant call failed:', message);
    return null;
  }
};

const assistantTermHelp: Array<{ keys: string[]; zh: string; en: string }> = [
  {
    keys: ['alpha', '阿尔法'],
    zh: 'Alpha 可以理解成“扣掉大盘/风险因素后，多出来的表现”。如果一个策略涨了，不一定是它厉害，可能只是大盘也涨了；Alpha 想看的就是它有没有真正跑赢该跑赢的基准。',
    en: 'Alpha means the extra return after accounting for the market or risk factors. It asks: did this strategy add value, or did it simply ride the market?',
  },
  {
    keys: ['rsi', '过热'],
    zh: 'RSI 是看短期涨跌速度的温度计。太高通常表示价格已经跑得很急，适合警惕追高；但强趋势里 RSI 可以高位停很久，所以它是风险提示，不是卖出指令。',
    en: 'RSI is a momentum thermometer. A high RSI can warn that price has run too fast, but strong trends can stay hot for a while, so it is a risk flag, not a sell command.',
  },
  {
    keys: ['nav erosion', 'nav 损耗', 'nav损耗'],
    zh: 'NAV 损耗就是基金净值长期被分红、费用、期权策略或资产下跌慢慢吃掉。高分红 ETF 要看“拿到的分红”是否超过“净值掉的部分”，不然表面收益率会误导。',
    en: 'NAV erosion is the fund net asset value being worn down by distributions, fees, option strategy drag, or asset losses. For high-yield ETFs, the key is whether distributions exceed the NAV damage.',
  },
  {
    keys: ['drip'],
    zh: 'DRIP 是把分红自动再买回同一只资产。适合真实收益健康、你还想长期累积的资产；如果 NAV 一直被吃掉，拿现金可能更清醒。',
    en: 'DRIP reinvests dividends into the same asset. It works best when the real yield is healthy and you want to compound; if NAV keeps eroding, taking cash may be cleaner.',
  },
  {
    keys: ['relative strength', '相对强度', '60d relative', '60日相对'],
    zh: '相对强度是“它比大盘强不强”。例如 60 日相对强度为正，说明过去 60 个交易日它跑赢了基准；这是找早期强势股/强势板块的核心线索之一。',
    en: 'Relative strength asks whether it is outperforming the benchmark. Positive 60-day relative strength means it beat the benchmark over roughly the last 60 trading days.',
  },
  {
    keys: ['volume ratio', '放量', '成交量'],
    zh: '放量表示今天/近期成交量明显高于平时。上涨放量常说明有更多资金参与，但也可能是短线情绪冲高，所以要和突破、板块强度、风险位置一起看。',
    en: 'Volume expansion means trading activity is above normal. On an up move it can show broader participation, but it can also be short-term excitement, so pair it with breakout and sector context.',
  },
  {
    keys: ['breakout', '突破', '新高'],
    zh: '突破是价格越过前期关键高点或区间上沿。早期观察里，最有用的是“强板块 + 个股接近/突破新高 + 放量”，但突破后离均线太远就可能过热。',
    en: 'A breakout is price clearing a prior high or range. The useful early pattern is strong sector + stock near/breaking highs + volume, while a move far above moving averages can be overextended.',
  },
  {
    keys: ['rebalance', '再平衡'],
    zh: '再平衡就是把组合拉回目标比例。它不是预测行情，而是防止某类资产涨太多后风险变大，或者跌太多后仓位偏离原计划。',
    en: 'Rebalancing pulls the portfolio back to target weights. It is not a forecast; it keeps risk from drifting too far after some assets rise or fall.',
  },
];

const tryLocalAssistantAnswer = (question: string, language: string): AssistantProviderResult | null => {
  const normalized = question.toLowerCase();
  const asksDefinition = /什么|啥|解释|意思|定义|what|meaning|explain|define/.test(normalized);
  if (!asksDefinition && question.length > 120) return null;
  const match = assistantTermHelp.find((item) => item.keys.some((key) => normalized.includes(key.toLowerCase())));
  if (!match) return null;
  return {
    answer: language === 'zh' ? match.zh : match.en,
    providerUsed: 'local-help',
    modelUsed: 'local-dictionary',
  };
};

const classifyAssistantRoute = (
  question: string,
  pageContext: Record<string, unknown>,
  requestedMode: AssistantMode,
) => {
  if (requestedMode !== 'auto') {
    return {
      routeMode: requestedMode,
      routeReason: requestedMode === 'fast'
        ? 'User selected fast mode for low-cost quick answers through Gemini 3.1 Flash Lite.'
        : requestedMode === 'deep'
          ? 'User selected deep mode, so Codex GPT-5.5 is preferred.'
          : 'User selected balanced mode for Gemini Pro style analysis.',
    };
  }

  const text = question.toLowerCase();
  const activeView = String(pageContext?.activeView || '').toLowerCase();
  const tickers = question.match(/\b[A-Z]{1,6}(?:[.-][A-Z]{1,3})?\b/g) || [];
  const deepPattern = /深度|研究|组合|雷达|板块|风险|策略|量化|早期信号|捕捉|异动|误判|逻辑|market radar|market-radar|sector|portfolio|risk|strategy|quant|early signal|breakout|regime/;
  const balancedPattern = /对比|为什么|异常|总结|收入|分红|多个|持仓|预测|compare|why|summary|income|dividend|holding|forecast|nav|etf/;
  const heavyPageQuestion = ['market-radar', 'quant'].includes(activeView)
    && /研究|组合|板块|风险|策略|量化|早期|捕捉|异动|radar|sector|risk|strategy|quant|early|breakout|signal/.test(text);
  if (deepPattern.test(text) || heavyPageQuestion) {
    return { routeMode: 'deep' as AssistantMode, routeReason: 'Auto detected a research/portfolio/radar question, so Codex GPT-5.5 is preferred.' };
  }
  if (balancedPattern.test(text) || tickers.length > 1 || question.length > 600) {
    return { routeMode: 'balanced' as AssistantMode, routeReason: 'Auto detected a multi-field comparison or finance analysis question, so Gemini Pro is preferred.' };
  }
  return { routeMode: 'fast' as AssistantMode, routeReason: 'Auto detected a short explanation question, so Gemini 3.1 Flash Lite is preferred.' };
};

const assistantModelSequence = (routeMode: AssistantMode): AssistantModelCandidate[] => {
  if (routeMode === 'deep') {
    return [
      { provider: 'local-model-proxy', model: ASSISTANT_DEEP_MODEL },
      { provider: 'local-model-proxy', model: ASSISTANT_BALANCED_MODEL },
      { provider: 'direct-gemini', model: ASSISTANT_BALANCED_DIRECT_MODEL },
      { provider: 'local-model-proxy', model: ASSISTANT_CLAUDE_DEEP_FALLBACK_MODEL },
      { provider: 'local-model-proxy', model: ASSISTANT_FAST_MODEL },
      { provider: 'direct-gemini', model: ASSISTANT_FAST_DIRECT_MODEL },
    ];
  }
  if (routeMode === 'balanced') {
    return [
      { provider: 'local-model-proxy', model: ASSISTANT_BALANCED_MODEL },
      { provider: 'direct-gemini', model: ASSISTANT_BALANCED_DIRECT_MODEL },
      { provider: 'local-model-proxy', model: ASSISTANT_FAST_MODEL },
      { provider: 'direct-gemini', model: ASSISTANT_FAST_DIRECT_MODEL },
      { provider: 'local-model-proxy', model: ASSISTANT_CLAUDE_FALLBACK_MODEL },
    ];
  }
  return [
    { provider: 'local-model-proxy', model: ASSISTANT_FAST_MODEL },
    { provider: 'direct-gemini', model: ASSISTANT_FAST_DIRECT_MODEL },
    { provider: 'local-model-proxy', model: ASSISTANT_CLAUDE_FALLBACK_MODEL },
  ];
};

const callAssistantModels = async (
  prompt: string,
  routeMode: AssistantMode,
  fallbackChain: string[],
): Promise<AssistantProviderResult | null> => {
  for (const candidate of assistantModelSequence(routeMode)) {
    const result = candidate.provider === 'local-model-proxy'
      ? await callHermesLocalModelProxy(prompt, candidate.model, fallbackChain)
      : await callGeminiAssistant(prompt, candidate.model, fallbackChain);
    if (result) return result;
  }
  return null;
};

const getAssistantProviderStatus = async () => {
  let localProxy: Record<string, unknown> = {
    url: localProxyHealthUrl(),
    available: false,
    services: {},
  };

  if (String(process.env.LOCAL_MODEL_PROXY_DISABLED || '').toLowerCase() === 'true') {
    localProxy = { ...localProxy, disabled: true };
  } else {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    try {
      const response = await fetch(localProxyHealthUrl(), { signal: controller.signal });
      const payload = await response.json().catch(() => ({}));
      localProxy = {
        url: localProxyHealthUrl(),
        available: response.ok && payload?.status === 'ok',
        services: payload?.services || {},
        port: payload?.port || null,
      };
    } catch (error) {
      localProxy = {
        ...localProxy,
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    localProxy,
    directGemini: { configured: Boolean(process.env.GEMINI_API_KEY) },
    routes: {
      fast: ASSISTANT_FAST_MODEL,
      fastDirectFallback: ASSISTANT_FAST_DIRECT_MODEL,
      balanced: ASSISTANT_BALANCED_MODEL,
      balancedDirectFallback: ASSISTANT_BALANCED_DIRECT_MODEL,
      deep: ASSISTANT_DEEP_MODEL,
      claudeFallback: ASSISTANT_CLAUDE_FALLBACK_MODEL,
    },
    policy: 'auto uses local help first, then Hermes Gemini 3.1 Flash Lite for cheap quick answers, Gemini Pro for balanced analysis, and Codex GPT-5.5 for deep research questions.',
  };
};

const assistantCad = (value: number, maximumFractionDigits = 0) => new Intl.NumberFormat('en-CA', {
  style: 'currency',
  currency: 'CAD',
  minimumFractionDigits: maximumFractionDigits,
  maximumFractionDigits,
}).format(Number(value || 0));

const assistantNeedsFinanceContext = (question: string, pageContext: Record<string, unknown>) => {
  const text = question.toLowerCase();
  const activeView = String(pageContext?.activeView || '').toLowerCase();
  return /dividend|projection|projected|forecast|target|income|portfolio|holding|net worth|statement|profile|分红|预测|目标|到账|收入|持仓|组合|账户|本地|文件|少|差/.test(text)
    || ['dashboard', 'portfolio', 'spending', 'dividend-windows', 'nav', 'quant'].includes(activeView);
};

const buildAssistantLocalFinanceContext = async (
  question: string,
  pageContext: Record<string, unknown>,
) => {
  if (!assistantNeedsFinanceContext(question, pageContext)) {
    return { used: false, reason: 'Question did not need local finance/profile context.' };
  }

  const [summary, dividendSummary] = await Promise.all([
    buildPortfolioSummary(false),
    Promise.resolve(buildMonthlyDividendSummary()),
  ]);
  const projection = summary.dividendProjection;
  const latestMonth = dividendSummary.insight.latestMonth;
  const latestActual = dividendSummary.insight.latestTotalCad;
  const latestTickerRows = dividendSummary.monthlyByTicker.find((item) => item.month === latestMonth)?.tickers || [];
  const projectionRows = Array.isArray(projection.rows) ? projection.rows : [];
  const projectionByTicker = new Map<string, {
    ticker: string;
    monthlyCad: number;
    source: string;
    confidence?: string;
    statementMonthlyCad?: number;
    yahooMonthlyCad?: number;
  }>();

  for (const row of projectionRows) {
    const ticker = normalizeProjectionTicker(row.ticker);
    if (!ticker) continue;
    const current = projectionByTicker.get(ticker) || {
      ticker,
      monthlyCad: 0,
      source: String(row.source || ''),
      confidence: row.confidence,
      statementMonthlyCad: 0,
      yahooMonthlyCad: 0,
    };
    current.monthlyCad += Number(row.monthlyCad || 0);
    current.statementMonthlyCad = Number(current.statementMonthlyCad || 0) + Number(row.statementMonthlyCad || 0);
    current.yahooMonthlyCad = Number(current.yahooMonthlyCad || 0) + Number(row.yahooMonthlyCad || 0);
    if (row.source === 'statement_recent_actual') current.source = 'statement_recent_actual';
    projectionByTicker.set(ticker, current);
  }

  const comparison = latestTickerRows
    .map((item) => {
      const ticker = normalizeProjectionTicker(item.ticker);
      const projected = projectionByTicker.get(ticker);
      const actualLatestCad = Number(item.totalCad || 0);
      const projectedMonthlyCad = Number(projected?.monthlyCad || 0);
      return {
        ticker,
        actualLatestCad: roundMoney(actualLatestCad),
        projectedMonthlyCad: roundMoney(projectedMonthlyCad),
        actualMinusProjectedCad: roundMoney(actualLatestCad - projectedMonthlyCad),
        currentHoldingProjection: Boolean(projected),
        projectionSource: projected?.source || 'not_in_current_projection',
        confidence: projected?.confidence || null,
      };
    })
    .sort((a, b) => Math.abs(b.actualMinusProjectedCad) - Math.abs(a.actualMinusProjectedCad));

  const topActualAboveProjection = comparison
    .filter((item) => item.actualMinusProjectedCad > 1)
    .sort((a, b) => b.actualMinusProjectedCad - a.actualMinusProjectedCad)
    .slice(0, 10);
  const topProjectionAboveActual = comparison
    .filter((item) => item.actualMinusProjectedCad < -1)
    .sort((a, b) => a.actualMinusProjectedCad - b.actualMinusProjectedCad)
    .slice(0, 10);

  const topProjectedRows = projectionRows
    .filter((row) => Number(row.monthlyCad || 0) > 0)
    .sort((a, b) => Number(b.monthlyCad || 0) - Number(a.monthlyCad || 0))
    .slice(0, 15)
    .map((row) => ({
      ticker: row.ticker,
      monthlyCad: roundMoney(Number(row.monthlyCad || 0)),
      source: row.source,
      confidence: row.confidence || null,
      statementMonthlyCad: row.statementMonthlyCad ?? null,
      yahooMonthlyCad: row.yahooMonthlyCad ?? null,
    }));

  return {
    used: true,
    profileSummary: {
      netWorthCad: roundMoney(Number(summary.totalMarketValue || 0)),
      accountCount: Array.isArray(summary.accounts) ? summary.accounts.length : 0,
      holdingCount: Array.isArray(summary.holdings) ? summary.holdings.length : 0,
      monthlyTargetCad: summary.passiveIncomeTarget,
    },
    dividendProjection: {
      monthlyCad: projection.monthlyCad,
      annualCad: projection.annualCad,
      source: projection.source,
      dividendPayers: projection.dividendPayers,
      holdingsCount: projection.holdingsCount,
      statementBacked: projection.statementBacked,
      yahooBacked: projection.yahooBacked,
      noData: projection.noData,
      statementCoveredMonths: projection.statementCoveredMonths,
      statementDividendRows: projection.statementDividendRows,
      topProjectedRows,
    },
    actualDividends: {
      source: 'local investment statements + synced Wealthsimple dividend rows',
      latestMonth,
      latestTotalCad: roundMoney(Number(latestActual || 0)),
      previousMonth: dividendSummary.insight.previousMonth,
      previousTotalCad: dividendSummary.insight.previousTotalCad,
      changeCad: dividendSummary.insight.changeCad,
      changePct: dividendSummary.insight.changePct,
      topLatestTickers: latestTickerRows.slice(0, 15),
      statementImport: dividendSummary.statementImport,
    },
    dividendGapAnalysis: {
      actualLatestMonth: latestMonth,
      actualLatestCad: roundMoney(Number(latestActual || 0)),
      projectedMonthlyCad: projection.monthlyCad,
      actualMinusProjectedCad: roundMoney(Number(latestActual || 0) - Number(projection.monthlyCad || 0)),
      topActualAboveProjection,
      topProjectionAboveActual,
      explanation: 'Actual monthly dividend is cash received in the latest statement month. Projected monthly dividend is the current-holdings forward run-rate: recent actual statements first, Yahoo fallback only when there is no recent local statement evidence.',
    },
  };
};

const tryLocalFinanceAssistantAnswer = (
  question: string,
  language: string,
  localContext: Awaited<ReturnType<typeof buildAssistantLocalFinanceContext>>,
): AssistantProviderResult | null => {
  if (!localContext.used || !('dividendGapAnalysis' in localContext)) return null;
  const normalized = question.toLowerCase();
  const isDividendGapQuestion = /(分红|dividend).*(预测|project|forecast|target|少|差)|(预测|project|forecast).*(分红|dividend|少|差)|为什么.*少|少在哪里|difference|gap/.test(normalized);
  if (!isDividendGapQuestion) return null;

  const gap = localContext.dividendGapAnalysis;
  const projection = localContext.dividendProjection;
  const actual = localContext.actualDividends;
  const underRows = gap.topActualAboveProjection.slice(0, 6);
  const overRows = gap.topProjectionAboveActual.slice(0, 4);
  const underText = underRows.length
    ? underRows.map((item, index) => `${index + 1}. ${item.ticker}: ${assistantCad(item.actualLatestCad, 2)} actual vs ${assistantCad(item.projectedMonthlyCad, 2)} forecast, gap ${assistantCad(item.actualMinusProjectedCad, 2)}${item.currentHoldingProjection ? '' : ' (not in current-holdings projection)'}`).join('\n')
    : 'No major actual-above-projection ticker gap.';
  const overText = overRows.length
    ? overRows.map((item, index) => `${index + 1}. ${item.ticker}: forecast is ${assistantCad(Math.abs(item.actualMinusProjectedCad), 2)} above latest actual month.`).join('\n')
    : 'No major offsetting projection-above-actual ticker.';

  if (language === 'zh') {
    return {
      providerUsed: 'local-help',
      modelUsed: 'local-profile-context',
      answer: [
        '可以，这个问题应该直接用你的本地 statement 和当前持仓 profile 来回答。',
        '',
        `按现在 GET RICH 的数据：${actual.latestMonth} 实际到账分红是 ${assistantCad(gap.actualLatestCad, 2)}，当前持仓预测月分红是 ${assistantCad(gap.projectedMonthlyCad, 2)}。所以预测比最新实际到账少 ${assistantCad(gap.actualMinusProjectedCad, 2)}。`,
        '',
        `预测口径是：当前持仓 forward run-rate，优先用本地 statement 最近完整月份 ${projection.statementCoveredMonths?.join(', ') || 'N/A'}，再用 Yahoo 补没有本地记录的新持仓。当前 ${projection.statementBacked} 个 ticker 用 statement 支撑，${projection.yahooBacked} 个 ticker 用 Yahoo fallback。`,
        '',
        '具体少在这些地方：',
        underText,
        '',
        '也有一些 ticker 的预测高于最新到账，抵消了一部分差额：',
        overText,
        '',
        '人话版结论：actual 是“这个月现金真的进账了多少”，会包含当月刚到账但你现在可能已经不持有的东西；forecast 是“按当前还持有的资产，未来每月大概能跑多少”。所以两者不应该完全相等。若你想，我可以下一步在首页加一个可切换视图：最新实际到账 vs 当前持仓预测，并把差异 ticker 展开成表。',
      ].join('\n'),
    };
  }

  return {
    providerUsed: 'local-help',
    modelUsed: 'local-profile-context',
    answer: [
      'Yes. This should be answered from your local statements and current holdings profile.',
      '',
      `Current GET RICH data: latest actual received dividend for ${actual.latestMonth} is ${assistantCad(gap.actualLatestCad, 2)}, while current-holdings projected monthly dividend is ${assistantCad(gap.projectedMonthlyCad, 2)}. The forecast is lower by ${assistantCad(gap.actualMinusProjectedCad, 2)}.`,
      '',
      `Forecast method: current-holdings forward run-rate, using local statement months ${projection.statementCoveredMonths?.join(', ') || 'N/A'} first, then Yahoo fallback for holdings without local statement evidence. ${projection.statementBacked} tickers are statement-backed and ${projection.yahooBacked} use Yahoo fallback.`,
      '',
      'Main actual-above-forecast gaps:',
      underText,
      '',
      'Offsetting forecast-above-actual tickers:',
      overText,
      '',
      'Plain-English conclusion: actual is cash received in the latest month; forecast is what the assets you still hold look likely to generate going forward. They should not always match.',
    ].join('\n'),
  };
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
    dataQuality,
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
      `Data quality and owner/account breakdown: ${JSON.stringify(dataQuality ?? currentSummary?.dataQuality ?? null)}`,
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
    const tickers = buildDividendSyncTickers();

    if (tickers.length === 0) {
      return res.status(400).json({ error: 'No dividend ETF tickers found in current holdings.' });
    }

    const synced = await syncDividendEventsForTickers(tickers);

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

app.get('/api/portfolio/summary', async (req, res) => {
  try {
    res.json(await buildPortfolioSummary(Boolean(req.query.refresh)));
  } catch (error) {
    console.error('Error building portfolio summary:', error);
    res.status(500).json({ error: 'Failed to build portfolio summary.' });
  }
});

app.get('/api/dividend/monthly', (req, res) => {
  try {
    const {
      monthly,
      monthlyByTicker,
      insight,
      statementImport,
      ownerLabels,
      defaultScope,
      monthlyByScope,
      monthlyByTickerByScope,
      insightsByScope,
      dataQualityByMonth,
    } = buildMonthlyDividendSummary();
    res.json({
      source: 'actual',
      actualSources: ['investment_statement', 'wealthsimple_sync'],
      needsSync: monthly.length === 0,
      statementImport,
      ownerLabels,
      defaultScope,
      monthly,
      monthlyByTicker,
      monthlyByScope,
      monthlyByTickerByScope,
      insight,
      insightsByScope,
      dataQualityByMonth,
    });
  } catch (error) {
    console.error('Error building monthly dividend summary:', error);
    res.status(500).json({ error: 'Failed to build monthly dividend summary.' });
  }
});

app.post('/api/dividend/statements/load', (req, res) => {
  try {
    const rebuild = Boolean(req.body?.rebuild);
    const result = loadStatementDividends(rebuild);
    res.json({ ok: true, source: 'investment_statement', ...result });
  } catch (error) {
    console.error('Error loading statement dividends:', error);
    res.status(500).json({ error: 'Failed to load statement dividends.' });
  }
});

app.get('/api/dividend/projection', async (req, res) => {
  try {
    const projection = await buildDividendProjection(Boolean(req.query.refresh));
    res.json(projection);
  } catch (error) {
    console.error('Error building dividend projection:', error);
    res.status(500).json({ error: 'Failed to build dividend projection.' });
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

app.get('/api/market/radar', async (req, res) => {
  try {
    res.json(await loadMarketRadarReport(Boolean(req.query.refresh)));
  } catch (error) {
    console.error('Market radar error:', error);
    res.status(500).json({ error: 'Failed to build market radar.' });
  }
});

app.get('/api/ticker/profile', async (req, res) => {
  try {
    const ticker = typeof req.query.ticker === 'string' ? req.query.ticker : '';
    res.json(await buildTickerProfile(ticker));
  } catch (error) {
    console.error('Ticker profile error:', error);
    res.status(500).json({ error: 'Failed to build ticker profile.' });
  }
});

app.get('/api/assistant/providers', async (_req, res) => {
  try {
    res.json(await getAssistantProviderStatus());
  } catch (error) {
    console.error('Assistant provider status error:', error);
    res.status(500).json({ error: 'Failed to inspect assistant providers.' });
  }
});

app.post('/api/assistant/chat', async (req, res) => {
  const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const pageContext = req.body?.pageContext || {};
  const requestedMode = normalizeAssistantMode(req.body?.mode);
  const latestUserMessage = [...messages].reverse().find((message) => message?.role === 'user')?.content;
  if (!latestUserMessage || typeof latestUserMessage !== 'string') {
    return res.status(400).json({ error: 'Missing user question.' });
  }

  const explicitTicker = typeof req.body?.selectedTicker === 'string' ? req.body.selectedTicker : '';
  const inferredTicker = explicitTicker || latestUserMessage.match(/\b[A-Z]{1,6}(?:[.-][A-Z]{1,3})?\b/)?.[0] || '';
  const profile = inferredTicker ? await buildTickerProfile(inferredTicker) : null;
  const radar = ['market-radar', 'quant'].includes(String(pageContext?.activeView || ''))
    ? await loadMarketRadarReport(false)
    : null;
  const compactRadar = radar ? {
    topCandidates: radar.candidates.slice(0, 8).map((item) => ({
      ticker: item.displayTicker,
      company: item.name,
      sector: item.sector,
      stage: item.stage,
      score: item.score,
      relative60d: item.relative60d,
      volumeRatio: item.volumeRatio,
      reasons: item.reasons.slice(0, 2),
      risks: item.risks.slice(0, 2),
    })),
    overextended: radar.overextended.slice(0, 5).map((item) => ({
      ticker: item.displayTicker,
      company: item.name,
      sector: item.sector,
      score: item.score,
      risks: item.risks.slice(0, 2),
    })),
  } : null;

  try {
    const language = pageContext?.language === 'zh' ? 'zh' : 'en';
    const route = classifyAssistantRoute(latestUserMessage, pageContext, requestedMode);
    const fallbackChain: string[] = [];
    const localFinanceContext = await buildAssistantLocalFinanceContext(latestUserMessage, pageContext);
    const localFinanceAnswer = requestedMode !== 'deep'
      ? tryLocalFinanceAssistantAnswer(latestUserMessage, language, localFinanceContext)
      : null;
    if (localFinanceAnswer) {
      fallbackChain.push('local-help:local-profile-context:ok');
      return res.json({
        answer: localFinanceAnswer.answer,
        providerUsed: localFinanceAnswer.providerUsed,
        modelUsed: localFinanceAnswer.modelUsed,
        provider: localFinanceAnswer.providerUsed,
        model: localFinanceAnswer.modelUsed,
        requestedMode,
        routeMode: 'fast',
        routeReason: 'Answered directly from local GET RICH statements, dividend projection rows, and current holdings profile.',
        fallbackChain,
        usedContext: {
          activeView: pageContext?.activeView || null,
          selectedTicker: profile?.displayTicker || null,
          usedRadar: Boolean(compactRadar),
          usedLocalFinanceContext: Boolean(localFinanceContext.used),
        },
        guardrails: [
          'Educational explanation only.',
          'No direct buy/sell instruction.',
          'Uses local statements and app profile context first; open web search for outside facts.',
        ],
      });
    }

    const localAnswer = requestedMode !== 'deep'
      ? tryLocalAssistantAnswer(latestUserMessage, language)
      : null;

    if (localAnswer) {
      fallbackChain.push('local-help:local-dictionary:ok');
      return res.json({
        answer: localAnswer.answer,
        providerUsed: localAnswer.providerUsed,
        modelUsed: localAnswer.modelUsed,
        provider: localAnswer.providerUsed,
        model: localAnswer.modelUsed,
        requestedMode,
        routeMode: 'fast',
        routeReason: 'Matched a built-in beginner glossary term, so no paid model call was needed.',
        fallbackChain,
        usedContext: {
          activeView: pageContext?.activeView || null,
          selectedTicker: profile?.displayTicker || null,
          usedRadar: Boolean(compactRadar),
          usedLocalFinanceContext: Boolean(localFinanceContext.used),
        },
        guardrails: [
          'Educational explanation only.',
          'No direct buy/sell instruction.',
          'Uses app context first; open web search for outside facts.',
        ],
      });
    }

    const prompt = [
      'You are Jin Xiaobao inside the GET RICH personal finance dashboard.',
      'Your job is educational explanation, not investment advice.',
      'Never tell the user to buy, sell, or hold as a directive.',
      'If the user asks for a trade decision, explain the visible signals, risks, and what to research next.',
      'Use only the supplied app context. If outside research is needed, tell the user to open the ticker search link.',
      'Answer in the same language as the user, with plain wording for a beginner.',
      'Keep ordinary answers concise. For deep mode, give a structured learning path and explain uncertainty.',
      '',
      `Requested assistant mode: ${requestedMode}`,
      `Selected route mode: ${route.routeMode}`,
      `Route reason: ${route.routeReason}`,
      `Page context: ${JSON.stringify(pageContext)}`,
      `Selected/inferred ticker profile: ${JSON.stringify(profile)}`,
      `Market radar context: ${JSON.stringify(compactRadar)}`,
      `Local GET RICH finance/profile context: ${JSON.stringify(localFinanceContext)}`,
      `Recent messages: ${JSON.stringify(messages.slice(-8))}`,
      '',
      `User question: ${latestUserMessage}`,
    ].join('\n');

    const modelResult = await callAssistantModels(prompt, route.routeMode, fallbackChain);
    if (!modelResult) {
      return res.status(400).json({
        error: 'No assistant model provider is available.',
        setup: 'Start the Hermes local model proxy on 127.0.0.1:11991 or set GEMINI_API_KEY in .env.local.',
        requestedMode,
        routeMode: route.routeMode,
        routeReason: route.routeReason,
        fallbackChain,
      });
    }
    res.json({
      answer: modelResult.answer,
      providerUsed: modelResult.providerUsed,
      modelUsed: modelResult.modelUsed,
      provider: modelResult.providerUsed,
      model: modelResult.modelUsed,
      requestedMode,
      routeMode: route.routeMode,
      routeReason: route.routeReason,
      fallbackChain,
      usedContext: {
        activeView: pageContext?.activeView || null,
        selectedTicker: profile?.displayTicker || null,
        usedRadar: Boolean(compactRadar),
        usedLocalFinanceContext: Boolean(localFinanceContext.used),
      },
      guardrails: [
        'Educational explanation only.',
        'No direct buy/sell instruction.',
        'Uses local statements and app profile context first when relevant; open web search for outside facts.',
      ],
    });
  } catch (error) {
    console.error('Assistant chat error:', error);
    res.status(500).json({ error: 'Failed to answer with Jin Xiaobao.' });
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

app.get('/api/dividend/windows', async (req, res) => {
  try {
    const holdings = getPortfolioHoldings();
    let events = getAllDividendEvents();
    const syncUniverse = buildDividendSyncTickers();
    if (!events.length || req.query.sync === 'all') {
      await syncDividendEventsForTickers(req.query.sync === 'all' ? syncUniverse : syncUniverse.slice(0, 40));
      events = getAllDividendEvents();
    }
    const today = ymd(new Date());
    const cutoff = addDays(today, -45);
    const statusRank = { open: 0, upcoming: 1, closed: 2 };
    const windows = events.map((event) => {
      const shares = holdingQuantity(holdings, event.ticker);
      const window = buildDividendWindow(event, shares);
      upsertDividendWindow(dividendWindowToRow(window));
      return window;
    })
      .filter((window) => window.ex_div_date >= cutoff)
      .sort((a, b) => statusRank[a.status] - statusRank[b.status] || a.ex_div_date.localeCompare(b.ex_div_date) || a.ticker.localeCompare(b.ticker));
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
    const accountLayers = buildPortfolioLayers();
    const accountLayerTotal = accountLayers.reduce((sum, layer) => sum + Number(layer.total_value || 0), 0);
    res.json({
      asOf: health.as_of,
      totalValue: accountLayerTotal || health.total_value,
      layers: accountLayerTotal > 0 ? accountLayers : health.layers,
    });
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
    res.json({ generatedAt: new Date().toISOString(), ...(await analyzer.analyzeUniverse(holdings)) });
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
type SpendingAccountType = 'credit_card' | 'chequing';
type SpendingTxDraft = {
  id: string;
  account_type: SpendingAccountType;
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
};
type IncomeTxDraft = {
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
};
type StatementSource = {
  accountSource: string;
  sourceKind: string;
  institution: string;
  valid: boolean;
  reason?: string;
};
type PdfRow = { line: string; items: Array<{ x: number; str: string }> };

const SPENDING_DIR = 'F:/MyFinanceTool/FinanceData/Spending';
const STATEMENT_DOWNLOADER_CONFIG_PATH = path.join(APP_DATA_DIR, 'statement-downloader-config.json');

type StatementDownloaderConfig = {
  destinationFolder?: string;
  lastUpdatedAt?: string;
};

const statementKnownFolders = () => [
  {
    id: 'wealthsimple-investment',
    label: 'Wealthsimple investment statements',
    path: INVESTMENT_STATEMENT_DIR,
    kind: 'investment',
    importFlow: 'dividend_statements',
  },
  {
    id: 'spending-credit-card',
    label: 'Spending - credit card statements',
    path: path.join(SPENDING_DIR, 'credit card'),
    kind: 'spending',
    importFlow: 'spending_credit_card',
  },
  {
    id: 'spending-chequing',
    label: 'Spending - chequing statements',
    path: path.join(SPENDING_DIR, 'chequing account'),
    kind: 'spending',
    importFlow: 'spending_chequing',
  },
  {
    id: 'spending-root',
    label: 'Spending root',
    path: SPENDING_DIR,
    kind: 'spending',
    importFlow: 'spending_all',
  },
];

const defaultStatementDownloadFolder = () => {
  const existing = statementKnownFolders().find((item) => {
    try {
      return fs.existsSync(item.path) && fs.statSync(item.path).isDirectory();
    } catch {
      return false;
    }
  });
  if (existing) return existing.path;
  return path.join(process.env.USERPROFILE || process.env.HOME || APP_DATA_DIR, 'Downloads', 'GET RICH Statements');
};

const readStatementDownloaderConfig = (): StatementDownloaderConfig => {
  try {
    const raw = fs.readFileSync(STATEMENT_DOWNLOADER_CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as StatementDownloaderConfig;
    return {
      destinationFolder: typeof parsed.destinationFolder === 'string' ? parsed.destinationFolder : defaultStatementDownloadFolder(),
      lastUpdatedAt: typeof parsed.lastUpdatedAt === 'string' ? parsed.lastUpdatedAt : undefined,
    };
  } catch {
    return { destinationFolder: defaultStatementDownloadFolder() };
  }
};

const saveStatementDownloaderConfig = (config: StatementDownloaderConfig) => {
  const destinationFolder = String(config.destinationFolder || '').trim() || defaultStatementDownloadFolder();
  fs.mkdirSync(destinationFolder, { recursive: true });
  fs.mkdirSync(path.dirname(STATEMENT_DOWNLOADER_CONFIG_PATH), { recursive: true });
  const saved = {
    destinationFolder,
    lastUpdatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(STATEMENT_DOWNLOADER_CONFIG_PATH, JSON.stringify(saved, null, 2), 'utf8');
  return saved;
};

app.get('/api/statement-downloader/config', (_req, res) => {
  try {
    res.json({
      config: readStatementDownloaderConfig(),
      knownFolders: statementKnownFolders(),
      safety: {
        storesPasswords: false,
        loginMode: 'user-controlled',
        twoFactorMode: 'user-controlled',
      },
    });
  } catch (error) {
    console.error('Statement downloader config error:', error);
    res.status(500).json({ error: 'Failed to read statement downloader config.' });
  }
});

app.post('/api/statement-downloader/config', (req, res) => {
  try {
    const destinationFolder = String(req.body?.destinationFolder || '').trim();
    if (!destinationFolder) {
      return res.status(400).json({ error: 'destinationFolder is required.' });
    }
    const saved = saveStatementDownloaderConfig({ destinationFolder });
    res.json({ ok: true, config: saved, knownFolders: statementKnownFolders() });
  } catch (error) {
    console.error('Statement downloader save error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save statement downloader config.' });
  }
});

const MONTH_INDEX: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DEC: 12,
};

const parseMoney = (value: string) => {
  const parsed = Number(value.replace(/\$/g, '').replace(/,/g, '').trim());
  return Number.isFinite(parsed) ? parsed : 0;
};

const sourceForFile = (filePath: string, accountType: SpendingAccountType): StatementSource => {
  const fileName = path.basename(filePath).toLowerCase();
  const ext = path.extname(fileName).replace('.', '').toLowerCase() || 'unknown';
  if (accountType === 'credit_card') {
    if (fileName.startsWith('credit-card-statement-transactions-')) {
      return { accountSource: 'wealthsimple_credit_card', sourceKind: ext, institution: 'wealthsimple', valid: true };
    }
    if (fileName.startsWith('td_first_class_travel_visa_infinite_card_6670')) {
      return { accountSource: 'td_visa_6670', sourceKind: ext, institution: 'td', valid: true };
    }
  }
  if (accountType === 'chequing') {
    if (fileName.startsWith('chequing-monthly-statement-transactions-')) {
      return { accountSource: 'wealthsimple_chequing', sourceKind: ext, institution: 'wealthsimple', valid: true };
    }
    if (fileName.startsWith('td_all-inclusive_banking_plan_1328')) {
      return { accountSource: 'td_chequing_1328', sourceKind: ext, institution: 'td', valid: true };
    }
  }
  return { accountSource: 'unknown', sourceKind: ext, institution: 'unknown', valid: false, reason: 'Not a supported transaction statement' };
};

const sourceLabel = (source: string) => {
  const labels: Record<string, string> = {
    td_visa_6670: 'TD Visa 6670',
    wealthsimple_credit_card: 'Wealthsimple Credit Card',
    wealthsimple_chequing: 'Wealthsimple Chequing',
    td_chequing_1328: 'TD Chequing 1328',
  };
  return labels[source] || source;
};

const isoFromStatementParts = (monthText: string, dayText: string, statementYear: number, statementMonth: number) => {
  const month = MONTH_INDEX[monthText.toUpperCase()];
  const day = Number(dayText);
  if (!month || !Number.isFinite(day)) return '';
  const year = month > statementMonth ? statementYear - 1 : statementYear;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

const extractCreditStatementContext = (text: string, fileName: string) => {
  const match = text.match(/STATEMENT DATE:\s*([A-Za-z]+)\s+\d{1,2},\s+(\d{4})/i);
  if (match) {
    return {
      statementMonth: MONTH_INDEX[match[1].slice(0, 3).toUpperCase()] || 1,
      statementYear: Number(match[2]),
    };
  }
  const fallback = fileName.match(/_([A-Za-z]{3})_\d{1,2}-(\d{4})/);
  return {
    statementMonth: fallback ? MONTH_INDEX[fallback[1].toUpperCase()] || 1 : new Date().getMonth() + 1,
    statementYear: fallback ? Number(fallback[2]) : new Date().getFullYear(),
  };
};

const extractChequingStatementContext = (text: string, fileName: string) => {
  const match = text.match(/[A-Z]{3}\s+\d{1,2}\/\d{2}\s*-\s*([A-Z]{3})\s+\d{1,2}\/(\d{2})/i);
  if (match) {
    return {
      statementMonth: MONTH_INDEX[match[1].toUpperCase()] || 1,
      statementYear: 2000 + Number(match[2]),
    };
  }
  const fallback = fileName.match(/_([A-Za-z]{3})_\d{1,2}-([A-Za-z]{3})_\d{1,2}_(\d{4})/);
  return {
    statementMonth: fallback ? MONTH_INDEX[fallback[2].toUpperCase()] || 1 : new Date().getMonth() + 1,
    statementYear: fallback ? Number(fallback[3]) : new Date().getFullYear(),
  };
};

const extractPdfRows = async (filePath: string): Promise<{ text: string; rows: PdfRow[] }> => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdf = await pdfjs.getDocument({ data, disableWorker: true } as any).promise;
  const rows: PdfRow[] = [];
  const textLines: string[] = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const textContent = await page.getTextContent();
    const pageRows: Array<{ y: number; items: Array<{ x: number; str: string }> }> = [];
    for (const item of textContent.items as Array<{ str?: string; transform?: number[] }>) {
      const str = (item.str || '').trim();
      const transform = item.transform || [];
      if (!str || transform.length < 6) continue;
      const y = Math.round(transform[5]);
      const x = transform[4];
      let row = pageRows.find((candidate) => Math.abs(candidate.y - y) <= 2);
      if (!row) {
        row = { y, items: [] };
        pageRows.push(row);
      }
      row.items.push({ x, str });
    }
    pageRows.sort((a, b) => b.y - a.y);
    for (const row of pageRows) {
      row.items.sort((a, b) => a.x - b.x);
      const line = row.items.map((item) => item.str).join(' ').replace(/\s+/g, ' ').trim();
      if (!line) continue;
      rows.push({ line, items: row.items });
      textLines.push(line);
    }
  }

  return { text: textLines.join('\n'), rows };
};

const buildSpendingTx = (
  accountType: SpendingAccountType,
  tx: Omit<SpendingTxDraft, 'id' | 'account_type' | 'category' | 'merchant' | 'transfer_flag' | 'normalized_description'>,
): SpendingTxDraft => {
  const result = categorizeTransaction(tx.description);
  const draft: SpendingTxDraft = {
    ...tx,
    id: '',
    account_type: accountType,
    normalized_description: normalizeDescription(tx.description),
    category: result.category,
    merchant: result.merchant || tx.description,
    transfer_flag: result.transferFlag,
  };
  draft.id = stableSpendingId(draft);
  return draft;
};

const buildIncomeTx = (
  tx: Omit<IncomeTxDraft, 'id' | 'account_type' | 'income_category' | 'include_default' | 'normalized_description'>,
): IncomeTxDraft => {
  const incomeClass = classifyIncome(tx.type, tx.description);
  const draft: IncomeTxDraft = {
    ...tx,
    id: '',
    account_type: 'chequing',
    normalized_description: normalizeDescription(tx.description),
    income_category: incomeClass.category,
    include_default: incomeClass.includeDefault,
  };
  draft.id = stableSpendingId({
    ...draft,
    account_type: 'income',
    post_date: null,
  });
  return draft;
};

const parseCreditCardPdf = async (filePath: string): Promise<SpendingTxDraft[]> => {
  const { text, rows } = await extractPdfRows(filePath);
  const fileName = path.basename(filePath);
  const source = sourceForFile(filePath, 'credit_card');
  const { statementYear, statementMonth } = extractCreditStatementContext(text, fileName);
  const txs: SpendingTxDraft[] = [];

  for (const { line } of rows) {
    if (/^(TOTAL|NET AMOUNT|PREVIOUS|NEW BALANCE|SUB-TOTAL|FOREIGN CURRENCY|@ EXCHANGE|CONTINUED)/i.test(line)) continue;
    const match = line.match(/^([A-Z]{3})\s+(\d{1,2})\s+([A-Z]{3})\s+(\d{1,2})\s+(.+?)\s+(-?\$[\d,]+\.\d{2})/);
    if (!match) continue;
    const amount = parseMoney(match[6]);
    const description = match[5].trim();
    if (!description || amount <= 0) continue;
    if (/PAYMENT\s*-\s*THANK YOU|TD POINTS REDEMPTION/i.test(description)) continue;
    const transactionDate = isoFromStatementParts(match[1], match[2], statementYear, statementMonth);
    const postDate = isoFromStatementParts(match[3], match[4], statementYear, statementMonth);
    if (!transactionDate) continue;
    txs.push(buildSpendingTx('credit_card', {
      account_source: source.accountSource,
      source_kind: source.sourceKind,
      transaction_date: transactionDate,
      post_date: postDate || null,
      type: /INTEREST/i.test(description) ? 'INTEREST' : 'PURCHASE',
      description,
      amount,
      currency: 'CAD',
      raw_data: JSON.stringify({ source: 'td_credit_card_pdf', line }),
      source_file: fileName,
    }));
  }

  return txs;
};

const parseChequingPdf = async (filePath: string): Promise<{ spending: SpendingTxDraft[]; income: IncomeTxDraft[] }> => {
  const { text, rows } = await extractPdfRows(filePath);
  const fileName = path.basename(filePath);
  const source = sourceForFile(filePath, 'chequing');
  const { statementYear, statementMonth } = extractChequingStatementContext(text, fileName);
  const spending: SpendingTxDraft[] = [];
  const income: IncomeTxDraft[] = [];

  for (const row of rows) {
    if (/^(TOTAL|STARTING BALANCE|BALANCE FORWARD|Description Withdrawals|Account\/Transaction|Fees Paid|ACCOUNT ISSUED)/i.test(row.line)) continue;
    const dateItem = row.items.find((item) => /^[A-Z]{3}\d{2}$/i.test(item.str));
    if (!dateItem) continue;
    const amountItems = [...row.items]
      .filter((item) => item.x < dateItem.x && /^-?[\d,]+\.\d{2}$/.test(item.str))
      .sort((a, b) => b.x - a.x);
    const amountItem = amountItems.find((item) => item.x >= 330) || amountItems.find((item) => item.x < 330);
    if (!amountItem) continue;
    const description = row.items
      .filter((item) => item.x < amountItem.x)
      .map((item) => item.str)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const dateMatch = dateItem.str.match(/^([A-Z]{3})(\d{2})$/i);
    if (!description || !dateMatch) continue;
    const transactionDate = isoFromStatementParts(dateMatch[1], dateMatch[2], statementYear, statementMonth);
    const amount = parseMoney(amountItem.str);
    const type = description.split(/\s+/).slice(-1)[0]?.toUpperCase() || 'WITHDRAWAL';
    if (!transactionDate || amount <= 0) continue;
    if (amountItem.x >= 330) {
      income.push(buildIncomeTx({
        account_source: source.accountSource,
        source_kind: source.sourceKind,
        transaction_date: transactionDate,
        type,
        description,
        amount,
        currency: 'CAD',
        raw_data: JSON.stringify({ source: 'td_chequing_pdf', line: row.line }),
        source_file: fileName,
      }));
      continue;
    }
    if (!isExpense(-amount, type)) continue;
    spending.push(buildSpendingTx('chequing', {
      account_source: source.accountSource,
      source_kind: source.sourceKind,
      transaction_date: transactionDate,
      post_date: null,
      type,
      description,
      amount,
      currency: 'CAD',
      raw_data: JSON.stringify({ source: 'td_chequing_pdf', line: row.line }),
      source_file: fileName,
    }));
  }

  return { spending, income };
};

const parseCsvTransactions = (fullPath: string, accountTypeVal: SpendingAccountType): { spending: SpendingTxDraft[]; income: IncomeTxDraft[] } => {
  const file = path.basename(fullPath);
  const source = sourceForFile(fullPath, accountTypeVal);
  const csvContent = fs.readFileSync(fullPath, 'utf8');
  const rows = csvContent.trim().split('\n');
  const header = rows[0].replace(/"/g, '').split(',').map(h => h.trim().toLowerCase());
  const spending: SpendingTxDraft[] = [];
  const income: IncomeTxDraft[] = [];

  for (let i = 1; i < rows.length; i++) {
    const vals = rows[i].split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(v => v.replace(/"/g, '').trim());
    const row: Record<string, string> = {};
    header.forEach((h, idx) => { row[h] = vals[idx] || ''; });

    if (accountTypeVal === 'credit_card') {
      const amount = parseFloat(row['amount'] || '0');
      const txType = (row['type'] || '').toUpperCase();
      if (!row['transaction_date'] || isNaN(amount) || amount <= 0 || txType === 'PAYMENT') continue;
      spending.push(buildSpendingTx('credit_card', {
        account_source: source.accountSource,
        source_kind: source.sourceKind,
        transaction_date: row['transaction_date'],
        post_date: row['post_date'] || null,
        type: txType,
        description: row['details'] || row['description'] || '',
        amount: Math.abs(amount),
        currency: row['currency'] || 'CAD',
        raw_data: JSON.stringify(row),
        source_file: file,
      }));
    } else {
      const amount = parseFloat(row['amount'] || '0');
      const txType = (row['transaction'] || '').toUpperCase();
      if (!row['date'] || isNaN(amount)) continue;
      if (amount > 0) {
        income.push(buildIncomeTx({
          account_source: source.accountSource,
          source_kind: source.sourceKind,
          transaction_date: row['date'],
          type: txType,
          description: row['description'] || '',
          amount: Math.abs(amount),
          currency: row['currency'] || 'CAD',
          raw_data: JSON.stringify(row),
          source_file: file,
        }));
        continue;
      }
      if (!isExpense(amount, txType)) continue;
      spending.push(buildSpendingTx('chequing', {
        account_source: source.accountSource,
        source_kind: source.sourceKind,
        transaction_date: row['date'],
        post_date: null,
        type: txType,
        description: row['description'] || '',
        amount: Math.abs(amount),
        currency: row['currency'] || 'CAD',
        raw_data: JSON.stringify(row),
        source_file: file,
      }));
    }
  }

  return { spending, income };
};

app.get('/api/spending/csv-list', (req, res) => {
  try {
    const creditCardDir = path.join(SPENDING_DIR, 'credit card');
    const chequingDir = path.join(SPENDING_DIR, 'chequing account');

    const readCsvDir = (dir: string): Array<{ name: string; path: string; date: string; size: number; kind: string }> => {
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir)
        .filter(f => /\.(csv|pdf)$/i.test(f))
        .map(f => {
          const fullPath = path.join(dir, f);
          const stat = fs.statSync(fullPath);
          return { name: f, path: fullPath, date: f.replace(/.*?(\d{4}-\d{2}-\d{2}).*/, '$1'), size: stat.size, kind: path.extname(f).slice(1).toLowerCase() };
        })
        .sort((a, b) => b.date.localeCompare(a.date));
    };

    res.json({
      creditCard: readCsvDir(creditCardDir),
      chequing: readCsvDir(chequingDir),
    });
  } catch (error) {
    console.error('Error listing spending data files:', error);
    res.status(500).json({ error: 'Failed to list spending data files.' });
  }
});

// 加载 Spending 文件夹的所有 CSV
app.post('/api/spending/load', async (req, res) => {
  const { accountType, rebuild } = req.body ?? {}; // 'credit_card', 'chequing', or 'all'

  try {
    if (!fs.existsSync(SPENDING_DIR)) {
      return res.status(400).json({ error: `Spending directory not found: ${SPENDING_DIR}` });
    }

    if (rebuild) {
      clearSpendingTransactions();
      clearIncomeTransactions();
    }

    let importedSpending = 0;
    let importedIncome = 0;
    let scannedFiles = 0;
    const errors: string[] = [];
    const skippedFiles: Array<{ file: string; reason: string }> = [];

    const saveParsed = (parsed: { spending: SpendingTxDraft[]; income: IncomeTxDraft[] }) => {
      for (const tx of parsed.spending) {
        const result = saveSpendingTransaction(tx);
        importedSpending += result.changes;
      }
      for (const tx of parsed.income) {
        const result = saveIncomeTransaction(tx);
        importedIncome += result.changes;
      }
    };

    const processCsv = async (dir: string, accountTypeVal: SpendingAccountType) => {
      if (!fs.existsSync(dir)) return;
      const files = fs.readdirSync(dir).filter(f => /\.(csv|pdf)$/i.test(f));
      for (const file of files) {
        const fullPath = path.join(dir, file);
        const source = sourceForFile(fullPath, accountTypeVal);
        scannedFiles += 1;
        if (!source.valid) {
          skippedFiles.push({ file, reason: source.reason || 'Unsupported statement source' });
          continue;
        }
        try {
          if (file.toLowerCase().endsWith('.csv')) {
            saveParsed(parseCsvTransactions(fullPath, accountTypeVal));
            continue;
          }
          if (accountTypeVal === 'credit_card') {
            saveParsed({ spending: await parseCreditCardPdf(fullPath), income: [] });
          } else {
            saveParsed(await parseChequingPdf(fullPath));
          }
          continue;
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
          const incomeTxs: Array<{
            id: string;
            account_type: 'chequing';
            transaction_date: string;
            type: string;
            description: string;
            amount: number;
            currency: string;
            income_category: string | null;
            include_default: number;
            raw_data: string | null;
            source_file: string | null;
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
                id: '',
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
              tx.id = stableSpendingId(tx as any);
            } else if (accountTypeVal === 'chequing') {
              const amount = parseFloat(row['amount'] || '0');
              const txType = (row['transaction'] || '').toUpperCase();
              if (!row['date']) continue;

              const description = row['description'] || '';
              if (amount > 0) {
                const incomeClass = classifyIncome(txType, description);
                const incomeTx = {
                  id: '',
                  account_type: 'chequing' as const,
                  transaction_date: row['date'],
                  type: txType,
                  description,
                  amount: Math.abs(amount),
                  currency: row['currency'] || 'CAD',
                  income_category: incomeClass.category,
                  include_default: incomeClass.includeDefault,
                  raw_data: JSON.stringify(row),
                  source_file: file,
                };
                incomeTx.id = stableSpendingId({
                  ...incomeTx,
                  account_type: 'income',
                  post_date: null,
                } as any);
                incomeTxs.push(incomeTx);
                continue;
              }

              if (!isExpense(amount, txType)) continue;

              const result = categorizeTransaction(description);
              tx = {
                id: '',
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
              tx.id = stableSpendingId(tx as any);
            }

            if (tx) {
              txs.push(tx);
            }
          }

          // Batch insert
          for (const tx of txs) {
            const result = saveSpendingTransaction(tx as any);
            importedSpending += result.changes;
          }
          for (const tx of incomeTxs) {
            const result = saveIncomeTransaction(tx as any);
            importedIncome += result.changes;
          }
        } catch (err) {
          errors.push(`${file}: ${String(err)}`);
        }
      }
    };

    const creditCardDir = path.join(SPENDING_DIR, 'credit card');
    const chequingDir = path.join(SPENDING_DIR, 'chequing account');

    if (!accountType || accountType === 'all' || accountType === 'credit_card') {
      await processCsv(creditCardDir, 'credit_card');
    }
    if (!accountType || accountType === 'all' || accountType === 'chequing') {
      await processCsv(chequingDir, 'chequing');
    }
    if (!accountType || accountType === 'all') {
      for (const file of fs.readdirSync(SPENDING_DIR).filter(f => /\.(csv|pdf)$/i.test(f))) {
        scannedFiles += 1;
        skippedFiles.push({ file, reason: 'Not in a supported transaction-account folder' });
      }
    }
    const deduped = dedupeSpendingTransactions();
    const incomeDeduped = dedupeIncomeTransactions();

    res.json({
      imported: importedSpending,
      importedSpending,
      importedIncome,
      incomeImported: importedIncome,
      deduped: deduped.changes,
      incomeDeduped: incomeDeduped.changes,
      scannedFiles,
      skippedFiles,
      errors,
      rebuilt: Boolean(rebuild),
    });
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

app.get('/api/income/analysis', (req, res) => {
  try {
    const month = (req.query.month as string) || undefined;
    const includeDividends = String(req.query.includeDividends || 'false') === 'true';
    if (includeDividends) ensureStatementDividendsLoaded();
    res.json(getIncomeAnalysis(month, includeDividends));
  } catch (error) {
    console.error('Error getting income analysis:', error);
    res.status(500).json({ error: 'Failed to get income analysis.' });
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
    clearIncomeTransactions();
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

  app.post('/api/watcher/paths', async (req, res) => {
    try {
      const watchPaths = Array.isArray(req.body?.watchPaths) ? req.body.watchPaths : [];
      res.json(await updateWatchPaths(watchPaths));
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
