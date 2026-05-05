import type Database from 'better-sqlite3';
import type { PortfolioHoldingInput } from '../../types.ts';
import { fetchYahooDividendHistory, fetchYahooPriceHistory } from '../../../yahoo-finance.ts';
import { normalizeTicker } from '../universe/default-universe.ts';

export interface CoveredCallNavReport {
  ticker: string;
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
}

const COVERED_CALL_TICKERS = ['ETHY', 'UTES', 'HHIS', 'LMAX', 'EIT.UN', 'HHL', 'YTSL', 'BTCY', 'BLOX'];

const round = (value: number, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round((Number.isFinite(value) ? value : 0) * factor) / factor;
};

const daysBetween = (start: string, end: string) => Math.max(1, (new Date(end).getTime() - new Date(start).getTime()) / 86400000);

const annualize = (returnPct: number, start: string, end: string) => {
  const years = daysBetween(start, end) / 365.25;
  return years > 0 ? ((1 + returnPct / 100) ** (1 / years) - 1) * 100 : returnPct;
};

const toYahooTicker = (ticker: string, currency = 'CAD') => {
  const normalized = ticker.toUpperCase();
  if (normalized.endsWith('.TO') || normalized.includes('-')) return normalized;
  if (currency === 'USD') return normalized;
  if (normalized.includes('.')) return `${normalized.replace(/\./g, '-')}.TO`;
  return `${normalized}.TO`;
};

export class NavAnalyzer {
  constructor(private readonly db?: Database.Database) {}

  static coveredCallTickers() {
    return [...COVERED_CALL_TICKERS];
  }

  async analyze(ticker: string, holdings: PortfolioHoldingInput[], end = new Date().toISOString().slice(0, 10)): Promise<CoveredCallNavReport> {
    const normalized = normalizeTicker(ticker);
    const startDate = new Date(`${end}T00:00:00.000Z`);
    startDate.setUTCFullYear(startDate.getUTCFullYear() - 1);
    const start = startDate.toISOString().slice(0, 10);
    const matched = holdings.filter((holding) => normalizeTicker(holding.ticker) === normalized);
    const shares = matched.reduce((sum, holding) => sum + Number(holding.shares || 0), 0);
    const costBasis = matched.reduce((sum, holding) => sum + Number(holding.cost_basis || 0), 0);
    const marketValue = matched.reduce((sum, holding) => sum + Number(holding.market_value || 0), 0);
    const currency = matched.find((holding) => holding.currency)?.currency || 'CAD';
    const yahooTicker = toYahooTicker(normalized, currency);
    const [prices, dividends] = await Promise.all([
      fetchYahooPriceHistory(yahooTicker, start, end),
      fetchYahooDividendHistory(yahooTicker, start, end),
    ]);
    const firstPrice = prices[0]?.adj_close || prices[0]?.close || 0;
    const currentPrice = prices.at(-1)?.adj_close || prices.at(-1)?.close || (shares > 0 ? marketValue / shares : 0);
    const avgCost = shares > 0 ? costBasis / shares : currentPrice;
    const currentMarketValue = marketValue > 0 ? marketValue : shares * currentPrice;
    const totalDividends = dividends.reduce((sum, dividend) => sum + dividend.amount * shares, 0);
    const dividendPerShare = dividends.reduce((sum, dividend) => sum + dividend.amount, 0);
    const invested = costBasis > 0 ? costBasis : shares * avgCost;
    const priceReturn = avgCost > 0 ? ((currentPrice - avgCost) / avgCost) * 100 : 0;
    const totalReturn = invested > 0 ? ((currentMarketValue + totalDividends - invested) / invested) * 100 : 0;
    const navErosion = firstPrice > 0 && currentPrice < firstPrice ? -annualize(((currentPrice - firstPrice) / firstPrice) * 100, start, end) : 0;
    const headlineYield = currentPrice > 0 ? (dividendPerShare / currentPrice) * 100 : 0;
    const realYield = headlineYield - navErosion;
    const dripShares = this.simulateDrip(shares, dividends, prices);
    const dripValue = dripShares * currentPrice;
    const dripTotalReturn = invested > 0 ? ((dripValue - invested) / invested) * 100 : 0;
    const dataQuality = prices.length >= 180 && dividends.length >= 3 && invested > 0 ? 'sufficient' : 'limited';
    const verdict = this.verdict(realYield, totalReturn, navErosion);
    const report: CoveredCallNavReport = {
      ticker: normalized,
      period: { start, end },
      avg_cost_per_share: round(avgCost),
      total_invested: round(invested),
      current_shares: round(shares, 4),
      current_price: round(currentPrice),
      current_market_value: round(currentMarketValue),
      price_return_pct: round(priceReturn),
      price_return_annualized: round(annualize(priceReturn, start, end)),
      dividend_return_pct: round(invested > 0 ? (totalDividends / invested) * 100 : 0),
      total_return_pct: round(totalReturn),
      total_return_annualized: round(annualize(totalReturn, start, end)),
      nav_erosion_annual_pct: round(navErosion),
      headline_yield_pct: round(headlineYield),
      real_yield_pct: round(realYield),
      drip_shares: round(dripShares, 4),
      drip_value: round(dripValue),
      drip_total_return_pct: round(dripTotalReturn),
      cash_taken_amount: round(totalDividends),
      verdict,
      rationale: this.rationale(verdict, realYield, navErosion, totalReturn),
      data_quality: dataQuality,
    };
    this.store(report);
    return report;
  }

  async analyzeAll(holdings: PortfolioHoldingInput[]): Promise<CoveredCallNavReport[]> {
    const held = new Set(holdings.map((holding) => normalizeTicker(holding.ticker)));
    const tickers = COVERED_CALL_TICKERS.filter((ticker) => held.has(normalizeTicker(ticker)));
    return Promise.all(tickers.map((ticker) => this.analyze(ticker, holdings)));
  }

  private simulateDrip(initialShares: number, dividends: Array<{ date: string; amount: number }>, prices: Array<{ date: string; adj_close: number; close: number }>) {
    let shares = initialShares;
    for (const dividend of dividends) {
      const price = prices.find((bar) => bar.date >= dividend.date)?.adj_close || prices.find((bar) => bar.date >= dividend.date)?.close || 0;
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

