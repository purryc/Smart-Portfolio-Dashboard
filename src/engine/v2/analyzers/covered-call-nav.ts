import type Database from 'better-sqlite3';
import type { PortfolioHoldingInput } from '../../types.ts';
import { fetchYahooDividendHistory, fetchYahooPriceHistory } from '../../../yahoo-finance.ts';
import { normalizeTicker } from '../universe/default-universe.ts';

export interface CoveredCallNavReport {
  ticker: string;
  category: IncomeFundCategory;
  period: { start: string; end: string };
  avg_cost_per_share: number;
  total_invested: number;
  current_shares: number;
  current_price: number;
  current_market_value: number;
  price_return_pct: number;
  price_return_annualized: number;
  dividend_return_pct: number;
  total_return_pct: number;
  total_return_annualized: number;
  nav_erosion_annual_pct: number;
  headline_yield_pct: number;
  real_yield_pct: number;
  drip_shares: number;
  drip_value: number;
  drip_total_return_pct: number;
  cash_taken_amount: number;
  verdict: 'DRIP recommended' | 'Take cash' | 'Consider selling';
  rationale: string;
  data_quality: 'sufficient' | 'limited';
  data_quality_reason: string;
  yield_source: 'yahoo' | 'statement' | 'mixed' | 'none';
  price_points: number;
  dividend_events: number;
  actual_dividend_events: number;
}

export type IncomeFundCategory = 'covered_call' | 'dividend' | 'bond_cash' | 'gold_commodity' | 'broad_etf' | 'crypto_fund' | 'income_fund' | 'unknown';

export interface IncomeFundUniverseItem {
  ticker: string;
  category: IncomeFundCategory;
  reason: string;
  market_value: number;
  shares: number;
  currency: string;
  account_names: string[];
}

export interface IncomeFundExcludedItem {
  ticker: string;
  reason: 'direct_indexing' | 'pure_crypto' | 'single_stock' | 'empty_position' | 'unclassified';
  account_names: string[];
  market_value: number;
}

export interface IncomeFundCoverage {
  total: number;
  analyzed: number;
  limited: number;
  excluded: number;
}

export interface CoveredCallNavResult {
  reports: CoveredCallNavReport[];
  universe: IncomeFundUniverseItem[];
  excluded: IncomeFundExcludedItem[];
  coverage: IncomeFundCoverage;
}

const COVERED_CALL_TICKERS = new Set(['ETHY', 'UTES', 'HHIS', 'LMAX', 'EIT.UN', 'HHL', 'YTSL', 'BTCY', 'BLOX', 'QQCC', 'QQQI', 'SPYI', 'GPIQ', 'JEPQ', 'GLCC', 'ENCC', 'TXF', 'NXF', 'YGOG', 'YNVD']);
const DIVIDEND_TICKERS = new Set(['XDIV', 'XEI', 'VDY', 'ZDV', 'SCHD', 'VYM', 'DGS', 'LBS', 'LIFE', 'HUTE', 'HUTL', 'HDIV', 'EIT.UN', 'HHL', 'NEHI', 'NIHI']);
const BOND_CASH_TICKERS = new Set(['CASH', 'PSA', 'CBIL', 'JAAA', 'HPR', 'ZPR', 'ZAG', 'XBB', 'TLT']);
const GOLD_COMMODITY_TICKERS = new Set(['CEF', 'CGL', 'CGL.C', 'GLDM', 'IAUI', 'ZGD', 'XMA']);
const BROAD_ETF_TICKERS = new Set(['XEQT', 'XIC', 'XST', 'XLK', 'XLP', 'XBI', 'XLSI', 'QQC', 'CHQQ', 'TEC', 'VOO', 'VGT', 'SMH', 'SPMO', 'NLR', 'VPU', 'ZEB', 'ZRE', 'ZCH']);
const CRYPTO_FUND_TICKERS = new Set(['BTCC.B', 'BTCY', 'ETHY', 'ETHH.B', 'ETHX.B', 'ETHA', 'IBIT', 'BLOX']);
const INCOME_FUND_TICKERS = new Set(['CLSA', 'ECHI', 'CHE.UN', 'STPL']);
const PURE_CRYPTO_TICKERS = new Set(['BTC', 'ETH', 'SOL', 'DOGE', 'ADA', 'XRP', 'USDC', 'USDT']);
const SINGLE_STOCK_TICKERS = new Set(['GOOGL', 'CNQ']);
const USD_LISTED_TICKERS = new Set([
  'BLOX', 'BTCI', 'CONY', 'ETHA', 'GLDM', 'GPIQ', 'IAUI', 'IBIT', 'JAAA', 'JEPI', 'JEPQ',
  'MAGY', 'MSTY', 'NEHI', 'NIHI', 'NLR', 'NVDY', 'QQQI', 'QQQM', 'SCHD', 'SMH', 'SPMO',
  'SPYI', 'TLT', 'ULTY', 'UTG', 'VGT', 'VOO', 'VPU', 'VYM', 'XBI', 'XLK', 'XLP',
  'YBTC', 'YETH',
]);

const CATEGORY_LABELS: Record<IncomeFundCategory, string> = {
  covered_call: 'Covered-call ETF',
  dividend: 'Dividend ETF or income fund',
  bond_cash: 'Bond, preferred-share, or cash ETF',
  gold_commodity: 'Gold or commodity fund',
  broad_etf: 'Broad or sector ETF',
  crypto_fund: 'Listed crypto ETF or income fund',
  income_fund: 'Income fund',
  unknown: 'Unclassified fund',
};

const round = (value: number, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round((Number.isFinite(value) ? value : 0) * factor) / factor;
};

const DEFAULT_USD_TO_CAD = Number(process.env.DEFAULT_USD_TO_CAD || 1.360999);

const daysBetween = (start: string, end: string) => Math.max(1, (new Date(end).getTime() - new Date(start).getTime()) / 86400000);

const annualize = (returnPct: number, start: string, end: string) => {
  const years = daysBetween(start, end) / 365.25;
  return years > 0 ? ((1 + returnPct / 100) ** (1 / years) - 1) * 100 : returnPct;
};

const toYahooTicker = (ticker: string, currency = 'CAD') => {
  const normalized = ticker.toUpperCase();
  if (USD_LISTED_TICKERS.has(normalized)) return normalized;
  if (normalized.endsWith('.TO') || normalized.includes('-')) return normalized;
  if (currency === 'USD') return normalized;
  if (normalized.includes('.')) return `${normalized.replace(/\./g, '-')}.TO`;
  return `${normalized}.TO`;
};

const effectiveCurrency = (ticker: string, currency = 'CAD') => (USD_LISTED_TICKERS.has(normalizeTicker(ticker)) ? 'USD' : currency);

const yahooTickerCandidates = (ticker: string, currency = 'CAD') => {
  const normalized = ticker.toUpperCase();
  const primary = toYahooTicker(normalized, currency);
  if (USD_LISTED_TICKERS.has(normalized) || currency === 'USD') return [primary];
  const neo = normalized.includes('.') ? `${normalized.replace(/\./g, '-')}.NE` : `${normalized}.NE`;
  return Array.from(new Set([primary, neo, normalized]));
};

const parseJsonField = (value: unknown) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const amountToCad = (amount: number, currency?: string | null, fxRate = DEFAULT_USD_TO_CAD) => (
  (currency || 'CAD').toUpperCase() === 'USD' ? amount * fxRate : amount
);

const visiblePosition = (holding: PortfolioHoldingInput) => Number(holding.market_value || 0) > 0 || Number(holding.shares || 0) > 0;
const isDirectIndexing = (holding: PortfolioHoldingInput) => /direct indexing/i.test(String(holding.account_name || ''));

const classifyIncomeFund = (ticker: string): IncomeFundCategory | null => {
  const normalized = normalizeTicker(ticker);
  if (PURE_CRYPTO_TICKERS.has(normalized) || SINGLE_STOCK_TICKERS.has(normalized)) return null;
  if (COVERED_CALL_TICKERS.has(normalized)) return 'covered_call';
  if (DIVIDEND_TICKERS.has(normalized)) return 'dividend';
  if (BOND_CASH_TICKERS.has(normalized)) return 'bond_cash';
  if (GOLD_COMMODITY_TICKERS.has(normalized)) return 'gold_commodity';
  if (CRYPTO_FUND_TICKERS.has(normalized)) return 'crypto_fund';
  if (BROAD_ETF_TICKERS.has(normalized)) return 'broad_etf';
  if (INCOME_FUND_TICKERS.has(normalized)) return 'income_fund';
  if (/(\.UN|\.B|\.C)$/.test(normalized)) return 'income_fund';
  if (/^(X|Z|V|H)[A-Z0-9]{2,5}$/.test(normalized)) return 'broad_etf';
  if (/^(QQ|SPY|JE|GL|BT|ET|UT|LM|HH|NI|NE|CL|DG|LB)[A-Z0-9]{1,5}$/.test(normalized)) return 'income_fund';
  return null;
};

const exclusionReason = (ticker: string, holdings: PortfolioHoldingInput[]): IncomeFundExcludedItem['reason'] => {
  const normalized = normalizeTicker(ticker);
  if (!holdings.some(visiblePosition)) return 'empty_position';
  if (holdings.every(isDirectIndexing)) return 'direct_indexing';
  if (PURE_CRYPTO_TICKERS.has(normalized)) return 'pure_crypto';
  if (SINGLE_STOCK_TICKERS.has(normalized)) return 'single_stock';
  return 'unclassified';
};

const aggregateHoldings = (holdings: PortfolioHoldingInput[]) => {
  const byTicker = new Map<string, PortfolioHoldingInput[]>();
  for (const holding of holdings) {
    const ticker = normalizeTicker(holding.ticker);
    const current = byTicker.get(ticker) || [];
    current.push(holding);
    byTicker.set(ticker, current);
  }
  return byTicker;
};

const summarizeHoldings = (ticker: string, holdings: PortfolioHoldingInput[]) => {
  const visible = holdings.filter(visiblePosition);
  return {
    ticker,
    market_value: round(visible.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0)),
    shares: round(visible.reduce((sum, holding) => sum + Number(holding.shares || 0), 0), 4),
    currency: visible.find((holding) => holding.currency)?.currency || holdings.find((holding) => holding.currency)?.currency || 'CAD',
    account_names: Array.from(new Set(holdings.map((holding) => holding.account_name).filter((value): value is string => Boolean(value)))).sort(),
  };
};

export function buildIncomeFundUniverse(holdings: PortfolioHoldingInput[]) {
  const universe: IncomeFundUniverseItem[] = [];
  const excluded: IncomeFundExcludedItem[] = [];

  for (const [ticker, rows] of aggregateHoldings(holdings)) {
    const summary = summarizeHoldings(ticker, rows);
    const visibleRows = rows.filter(visiblePosition);
    const tradableRows = visibleRows.filter((holding) => !isDirectIndexing(holding));
    const category = tradableRows.length ? classifyIncomeFund(ticker) : null;
    if (category) {
      universe.push({
        ...summary,
        category,
        reason: CATEGORY_LABELS[category],
      });
      continue;
    }

    excluded.push({
      ticker,
      reason: exclusionReason(ticker, rows),
      account_names: summary.account_names,
      market_value: summary.market_value,
    });
  }

  universe.sort((a, b) => b.market_value - a.market_value || a.ticker.localeCompare(b.ticker));
  excluded.sort((a, b) => b.market_value - a.market_value || a.ticker.localeCompare(b.ticker));
  return { universe, excluded };
}

const runLimited = async <T,>(items: T[], limit: number, worker: (item: T) => Promise<void>) => {
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index];
      index += 1;
      await worker(item);
    }
  });
  await Promise.all(runners);
};

export class NavAnalyzer {
  constructor(private readonly db?: Database.Database) {}

  static coveredCallTickers() {
    return [...COVERED_CALL_TICKERS];
  }

  private async fetchYahooHistories(ticker: string, currency: string, start: string, end: string) {
    const candidates = yahooTickerCandidates(ticker, currency);
    let fallback = { yahooTicker: candidates[0], prices: [] as Awaited<ReturnType<typeof fetchYahooPriceHistory>>, dividends: [] as Awaited<ReturnType<typeof fetchYahooDividendHistory>> };
    for (const yahooTicker of candidates) {
      const [prices, dividends] = await Promise.all([
        fetchYahooPriceHistory(yahooTicker, start, end),
        fetchYahooDividendHistory(yahooTicker, start, end),
      ]);
      if (prices.length || dividends.length) return { yahooTicker, prices, dividends };
      fallback = { yahooTicker, prices, dividends };
    }
    return fallback;
  }

  async analyze(ticker: string, holdings: PortfolioHoldingInput[], end = new Date().toISOString().slice(0, 10), category: IncomeFundCategory = classifyIncomeFund(ticker) || 'unknown'): Promise<CoveredCallNavReport> {
    const normalized = normalizeTicker(ticker);
    const startDate = new Date(`${end}T00:00:00.000Z`);
    startDate.setUTCFullYear(startDate.getUTCFullYear() - 1);
    const start = startDate.toISOString().slice(0, 10);
    const matched = holdings.filter((holding) => normalizeTicker(holding.ticker) === normalized);
    const shares = matched.reduce((sum, holding) => sum + Number(holding.shares || 0), 0);
    const costBasis = matched.reduce((sum, holding) => sum + Number(holding.cost_basis || 0), 0);
    const marketValue = matched.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0);
    const currency = effectiveCurrency(normalized, matched.find((holding) => holding.currency)?.currency || 'CAD');
    const { prices, dividends } = await this.fetchYahooHistories(normalized, currency, start, end);
    const actualDividends = this.actualDividendsForTicker(normalized, start, end);
    const firstPrice = prices[0]?.close || prices[0]?.adj_close || 0;
    const currentPrice = prices.at(-1)?.close || prices.at(-1)?.adj_close || (shares > 0 ? marketValue / shares : 0);
    const currentMarketValue = marketValue > 0 ? marketValue : amountToCad(shares * currentPrice, currency);
    const avgCost = costBasis > 0 && shares > 0 ? costBasis / shares : firstPrice || currentPrice;
    const actualCashTaken = actualDividends.reduce((sum, dividend) => sum + dividend.amountCad, 0);
    const yahooCashTaken = amountToCad(dividends.reduce((sum, dividend) => sum + dividend.amount * shares, 0), currency);
    const modeledCashTaken = yahooCashTaken > 0 ? yahooCashTaken : actualCashTaken;
    const dividendPerShare = dividends.reduce((sum, dividend) => sum + dividend.amount, 0);
    const invested = costBasis > 0 ? costBasis : firstPrice > 0 ? amountToCad(firstPrice * shares, currency) : currentMarketValue;
    const priceReturn = avgCost > 0 ? ((currentPrice - avgCost) / avgCost) * 100 : 0;
    const totalReturn = invested > 0 ? ((currentMarketValue + modeledCashTaken - invested) / invested) * 100 : 0;
    const navPriceReturn = firstPrice > 0 ? ((currentPrice - firstPrice) / firstPrice) * 100 : 0;
    const navErosion = firstPrice > 0 && navPriceReturn < 0 ? -annualize(navPriceReturn, start, end) : 0;
    const yahooHeadlineYield = currentPrice > 0 ? (dividendPerShare / currentPrice) * 100 : 0;
    const statementYield = currentMarketValue > 0 ? (actualCashTaken / currentMarketValue) * 100 : 0;
    const headlineYield = yahooHeadlineYield > 0 ? yahooHeadlineYield : statementYield;
    const realYield = headlineYield - navErosion;
    const dripShares = dividends.length ? this.simulateDrip(shares, dividends, prices) : currentPrice > 0 ? shares + (actualCashTaken / currentPrice) : shares;
    const dripValue = amountToCad(dripShares * currentPrice, currency);
    const dripTotalReturn = invested > 0 ? ((dripValue - invested) / invested) * 100 : 0;
    const hasEnoughPrices = prices.length >= 120;
    const hasEnoughDividends = dividends.length >= 2 || actualDividends.length >= 2;
    const hasPositionValue = shares > 0 && currentMarketValue > 0;
    const dataQuality = hasEnoughPrices && hasEnoughDividends && hasPositionValue ? 'sufficient' : 'limited';
    const dataQualityReason = [
      hasEnoughPrices ? `${prices.length} Yahoo price bars` : `Only ${prices.length} Yahoo price bars`,
      dividends.length ? `${dividends.length} Yahoo dividend events` : 'No Yahoo dividend events',
      actualDividends.length ? `${actualDividends.length} statement dividend rows` : 'No statement dividend rows',
      costBasis > 0 ? 'cost basis available' : 'cost basis missing; using trailing 12m price baseline',
    ].join('; ');
    const yieldSource = actualCashTaken > 0 && dividends.length ? 'mixed' : actualCashTaken > 0 ? 'statement' : dividends.length ? 'yahoo' : 'none';
    const verdict = this.verdict(realYield, totalReturn, navErosion);
    const report: CoveredCallNavReport = {
      ticker: normalized,
      category,
      period: { start, end },
      avg_cost_per_share: round(avgCost),
      total_invested: round(invested),
      current_shares: round(shares, 4),
      current_price: round(currentPrice),
      current_market_value: round(currentMarketValue),
      price_return_pct: round(priceReturn),
      price_return_annualized: round(annualize(priceReturn, start, end)),
      dividend_return_pct: round(invested > 0 ? (modeledCashTaken / invested) * 100 : 0),
      total_return_pct: round(totalReturn),
      total_return_annualized: round(annualize(totalReturn, start, end)),
      nav_erosion_annual_pct: round(navErosion),
      headline_yield_pct: round(headlineYield),
      real_yield_pct: round(realYield),
      drip_shares: round(dripShares, 4),
      drip_value: round(dripValue),
      drip_total_return_pct: round(dripTotalReturn),
      cash_taken_amount: round(modeledCashTaken),
      verdict,
      rationale: this.rationale(verdict, realYield, navErosion, totalReturn),
      data_quality: dataQuality,
      data_quality_reason: dataQualityReason,
      yield_source: yieldSource,
      price_points: prices.length,
      dividend_events: dividends.length,
      actual_dividend_events: actualDividends.length,
    };
    this.store(report);
    return report;
  }

  async analyzeAll(holdings: PortfolioHoldingInput[]): Promise<CoveredCallNavReport[]> {
    return (await this.analyzeUniverse(holdings)).reports;
  }

  async analyzeUniverse(holdings: PortfolioHoldingInput[]): Promise<CoveredCallNavResult> {
    const { universe, excluded } = buildIncomeFundUniverse(holdings);
    const reports: CoveredCallNavReport[] = [];

    await runLimited(universe, 6, async (item) => {
      try {
        reports.push(await this.analyze(item.ticker, holdings, new Date().toISOString().slice(0, 10), item.category));
      } catch (error) {
        const fallback = this.limitedReport(item, holdings);
        reports.push(fallback);
        this.store(fallback);
      }
    });

    reports.sort((a, b) => b.current_market_value - a.current_market_value || a.ticker.localeCompare(b.ticker));
    return {
      reports,
      universe,
      excluded,
      coverage: {
        total: universe.length,
        analyzed: reports.filter((report) => report.data_quality === 'sufficient').length,
        limited: reports.filter((report) => report.data_quality === 'limited').length,
        excluded: excluded.length,
      },
    };
  }

  private actualDividendsForTicker(ticker: string, start: string, end: string): Array<{ date: string; amount: number; amountCad: number; currency: string }> {
    if (!this.db) return [];
    const normalized = normalizeTicker(ticker);
    try {
      const rows = this.db.prepare(`
        SELECT occurred_at, amount, currency, raw_data
        FROM wealthsimple_dividends
        WHERE UPPER(REPLACE(COALESCE(ticker, ''), '-', '.')) = ?
          AND occurred_at >= ?
          AND occurred_at <= ?
        ORDER BY occurred_at ASC
      `).all(normalized, start, end) as Array<{ occurred_at: string | null; amount: number | null; currency: string | null; raw_data: string | null }>;
      return rows.flatMap((row) => {
        const amount = Number(row.amount || 0);
        if (!row.occurred_at || !Number.isFinite(amount) || amount <= 0) return [];
        const raw = parseJsonField(row.raw_data || '{}') as { fxRate?: number } | string;
        const fxRate = typeof raw === 'object' && raw !== null && Number(raw.fxRate) > 0 ? Number(raw.fxRate) : DEFAULT_USD_TO_CAD;
        const currency = row.currency || 'CAD';
        return [{
          date: row.occurred_at,
          amount,
          amountCad: amountToCad(amount, currency, fxRate),
          currency,
        }];
      });
    } catch {
      return [];
    }
  }

  private simulateDrip(initialShares: number, dividends: Array<{ date: string; amount: number }>, prices: Array<{ date: string; adj_close: number; close: number }>) {
    let shares = initialShares;
    for (const dividend of dividends) {
      const price = prices.find((bar) => bar.date >= dividend.date)?.close || prices.find((bar) => bar.date >= dividend.date)?.adj_close || 0;
      if (price > 0) shares += (shares * dividend.amount) / price;
    }
    return shares;
  }

  private verdict(realYield: number, totalReturn: number, navErosion: number): CoveredCallNavReport['verdict'] {
    if (totalReturn < -10 || realYield < 0) return 'Consider selling';
    if (navErosion > 8 || realYield < 4) return 'Take cash';
    return 'DRIP recommended';
  }

  private rationale(verdict: CoveredCallNavReport['verdict'], realYield: number, navErosion: number, totalReturn: number) {
    if (verdict === 'Consider selling') return `Real yield is ${round(realYield)}% after NAV erosion and total return is ${round(totalReturn)}%.`;
    if (verdict === 'Take cash') return `NAV erosion is ${round(navErosion)}%, so cash income is preferable to compounding exposure.`;
    return `Real yield remains positive at ${round(realYield)}% after estimated NAV erosion.`;
  }

  private limitedReport(item: IncomeFundUniverseItem, holdings: PortfolioHoldingInput[]): CoveredCallNavReport {
    const normalized = normalizeTicker(item.ticker);
    const matched = holdings.filter((holding) => normalizeTicker(holding.ticker) === normalized);
    const shares = matched.reduce((sum, holding) => sum + Number(holding.shares || 0), 0);
    const costBasis = matched.reduce((sum, holding) => sum + Number(holding.cost_basis || 0), 0);
    const marketValue = matched.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0);
    const end = new Date().toISOString().slice(0, 10);
    const startDate = new Date(`${end}T00:00:00.000Z`);
    startDate.setUTCFullYear(startDate.getUTCFullYear() - 1);
    const start = startDate.toISOString().slice(0, 10);
    return {
      ticker: normalized,
      category: item.category,
      period: { start, end },
      avg_cost_per_share: round(shares > 0 ? costBasis / shares : 0),
      total_invested: round(costBasis),
      current_shares: round(shares, 4),
      current_price: round(shares > 0 ? marketValue / shares : 0),
      current_market_value: round(marketValue),
      price_return_pct: 0,
      price_return_annualized: 0,
      dividend_return_pct: 0,
      total_return_pct: 0,
      total_return_annualized: 0,
      nav_erosion_annual_pct: 0,
      headline_yield_pct: 0,
      real_yield_pct: 0,
      drip_shares: round(shares, 4),
      drip_value: round(marketValue),
      drip_total_return_pct: 0,
      cash_taken_amount: 0,
      verdict: 'Take cash',
      rationale: 'Price or dividend history was not available, so this row is shown as data-limited instead of being hidden.',
      data_quality: 'limited',
      data_quality_reason: 'No usable Yahoo price/dividend history and no matching statement dividend rows were available.',
      yield_source: 'none',
      price_points: 0,
      dividend_events: 0,
      actual_dividend_events: 0,
    };
  }

  private store(report: CoveredCallNavReport): void {
    if (!this.db) return;
    this.db.prepare(`
      INSERT INTO cc_nav_analysis (
        ticker, period_start, period_end, report_json, verdict, real_yield_pct, nav_erosion_annual_pct, data_quality, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(ticker, period_start, period_end) DO UPDATE SET
        report_json = excluded.report_json,
        verdict = excluded.verdict,
        real_yield_pct = excluded.real_yield_pct,
        nav_erosion_annual_pct = excluded.nav_erosion_annual_pct,
        data_quality = excluded.data_quality,
        updated_at = excluded.updated_at
    `).run(
      report.ticker,
      report.period.start,
      report.period.end,
      JSON.stringify(report),
      report.verdict,
      report.real_yield_pct,
      report.nav_erosion_annual_pct,
      report.data_quality,
      new Date().toISOString(),
    );
  }
}
