import type { MacroFactor, MacroSignal, SensitivityCoefficient } from './types';

/**
 * @deprecated Engine V2 uses data-driven alpha models. This matrix remains as a
 * compatibility fallback through LegacyMatrixAlphaModel.
 */
export const MACRO_FACTORS: MacroFactor[] = [
  'interest_rate_hike',
  'interest_rate_cut',
  'inflation_above_3pct',
  'inflation_below_2pct',
  'recession_next_quarter',
  'gdp_above_3pct',
  'gdp_below_1pct',
  'volatility_vix_above_25',
  'oil_above_85',
  'oil_below_60',
  'usd_weakens_5pct',
  'usd_strengthens_5pct',
  'credit_spread_widens',
  'credit_spread_narrows',
  'tech_sector_correction',
  'utilities_outperform',
  'crypto_regulation_positive',
  'crypto_regulation_negative',
  'btc_above_100k',
  'btc_below_75k',
  'geopolitical_crisis',
  'china_stimulus',
];

/** @deprecated Use src/engine/v2/universe/default-universe.ts for new V2 code. */
export const MATRIX_TICKERS = [
  'XDIV', 'XEI', 'EIT.UN', 'ECHI', 'VDY', 'ZWC', 'HHL', 'LIFE',
  'ZRE', 'XEG', 'ENCC', 'CASH', 'PSA', 'CBIL', 'CGL.C', 'CEF',
  'BTCC.B', 'BTCY', 'ETHY', 'BLOX', 'TEC', 'QQC', 'CHQQ', 'HXQ',
  'ZAG', 'XBB', 'ZPR', 'XUT',
];

type Bucket =
  | 'income'
  | 'covered_call'
  | 'healthcare'
  | 'reit'
  | 'energy'
  | 'cash'
  | 'gold'
  | 'crypto'
  | 'tech'
  | 'bond'
  | 'preferred'
  | 'utility'
  | 'china';

const tickerBuckets: Record<string, Bucket> = {
  XDIV: 'income',
  XEI: 'income',
  'EIT.UN': 'covered_call',
  ECHI: 'gold',
  VDY: 'income',
  ZWC: 'covered_call',
  HHL: 'healthcare',
  LIFE: 'healthcare',
  ZRE: 'reit',
  XEG: 'energy',
  ENCC: 'energy',
  CASH: 'cash',
  PSA: 'cash',
  CBIL: 'cash',
  'CGL.C': 'gold',
  CEF: 'gold',
  'BTCC.B': 'crypto',
  BTCY: 'crypto',
  ETHY: 'crypto',
  BLOX: 'crypto',
  TEC: 'tech',
  QQC: 'tech',
  CHQQ: 'china',
  HXQ: 'tech',
  ZAG: 'bond',
  XBB: 'bond',
  ZPR: 'preferred',
  XUT: 'utility',
};

const factorWeights: Record<MacroFactor, Partial<Record<Bucket, number>>> = {
  interest_rate_hike: { income: -2, covered_call: -1, healthcare: -1, reit: -4, energy: 1, cash: 3, gold: -1, crypto: -3, tech: -3, bond: -4, preferred: -3, utility: -3, china: -2 },
  interest_rate_cut: { income: 2, covered_call: 1, healthcare: 1, reit: 4, energy: -1, cash: -2, gold: 2, crypto: 3, tech: 3, bond: 4, preferred: 3, utility: 3, china: 2 },
  inflation_above_3pct: { income: -1, covered_call: 0, healthcare: -1, reit: -2, energy: 4, cash: 1, gold: 3, crypto: 1, tech: -2, bond: -3, preferred: -2, utility: -1, china: -1 },
  inflation_below_2pct: { income: 1, covered_call: 1, healthcare: 1, reit: 2, energy: -2, cash: -1, gold: -1, crypto: 0, tech: 2, bond: 3, preferred: 2, utility: 2, china: 1 },
  recession_next_quarter: { income: -2, covered_call: -2, healthcare: 1, reit: -3, energy: -4, cash: 4, gold: 3, crypto: -4, tech: -3, bond: 3, preferred: -3, utility: 1, china: -3 },
  gdp_above_3pct: { income: 2, covered_call: 2, healthcare: 1, reit: 2, energy: 3, cash: -1, gold: -1, crypto: 3, tech: 4, bond: -1, preferred: 1, utility: 0, china: 3 },
  gdp_below_1pct: { income: -1, covered_call: -1, healthcare: 1, reit: -2, energy: -3, cash: 3, gold: 2, crypto: -3, tech: -2, bond: 2, preferred: -2, utility: 1, china: -2 },
  volatility_vix_above_25: { income: -2, covered_call: 2, healthcare: 0, reit: -2, energy: -2, cash: 3, gold: 3, crypto: -4, tech: -3, bond: 2, preferred: -2, utility: 0, china: -3 },
  oil_above_85: { income: 1, covered_call: 1, healthcare: -1, reit: -1, energy: 5, cash: 0, gold: 1, crypto: 0, tech: -1, bond: -1, preferred: 0, utility: -2, china: -2 },
  oil_below_60: { income: 0, covered_call: 0, healthcare: 1, reit: 1, energy: -5, cash: 0, gold: -1, crypto: 0, tech: 1, bond: 1, preferred: 0, utility: 2, china: 2 },
  usd_weakens_5pct: { income: 1, covered_call: 1, healthcare: 0, reit: 1, energy: 2, cash: 0, gold: 3, crypto: 2, tech: 1, bond: 0, preferred: 0, utility: 0, china: 2 },
  usd_strengthens_5pct: { income: -1, covered_call: -1, healthcare: 0, reit: -1, energy: -2, cash: 1, gold: -3, crypto: -2, tech: -1, bond: 1, preferred: 0, utility: 0, china: -2 },
  credit_spread_widens: { income: -3, covered_call: -2, healthcare: 0, reit: -4, energy: -3, cash: 3, gold: 2, crypto: -4, tech: -3, bond: -2, preferred: -4, utility: -1, china: -3 },
  credit_spread_narrows: { income: 2, covered_call: 2, healthcare: 0, reit: 3, energy: 2, cash: -1, gold: -1, crypto: 3, tech: 2, bond: 2, preferred: 4, utility: 1, china: 2 },
  tech_sector_correction: { income: 0, covered_call: 1, healthcare: 1, reit: 0, energy: 1, cash: 2, gold: 2, crypto: -2, tech: -5, bond: 1, preferred: 0, utility: 1, china: -3 },
  utilities_outperform: { income: 1, covered_call: 1, healthcare: 0, reit: 2, energy: -1, cash: 0, gold: 0, crypto: -1, tech: -2, bond: 2, preferred: 2, utility: 5, china: -1 },
  crypto_regulation_positive: { income: 0, covered_call: 0, healthcare: 0, reit: 0, energy: 0, cash: 0, gold: -1, crypto: 5, tech: 1, bond: 0, preferred: 0, utility: 0, china: 0 },
  crypto_regulation_negative: { income: 0, covered_call: 0, healthcare: 0, reit: 0, energy: 0, cash: 1, gold: 1, crypto: -5, tech: -1, bond: 0, preferred: 0, utility: 0, china: 0 },
  btc_above_100k: { income: 0, covered_call: 0, healthcare: 0, reit: 0, energy: 0, cash: -1, gold: 0, crypto: 5, tech: 2, bond: -1, preferred: 0, utility: 0, china: 1 },
  btc_below_75k: { income: 0, covered_call: 0, healthcare: 0, reit: 0, energy: 0, cash: 1, gold: 1, crypto: -5, tech: -1, bond: 1, preferred: 0, utility: 0, china: -1 },
  geopolitical_crisis: { income: -1, covered_call: 0, healthcare: 0, reit: -2, energy: 3, cash: 3, gold: 5, crypto: -2, tech: -2, bond: 2, preferred: -1, utility: 0, china: -2 },
  china_stimulus: { income: 1, covered_call: 1, healthcare: 0, reit: 1, energy: 2, cash: -1, gold: 1, crypto: 1, tech: 2, bond: -1, preferred: 0, utility: 0, china: 5 },
};

const rationales: Partial<Record<MacroFactor, string>> = {
  interest_rate_hike: 'Higher discount rates pressure duration-sensitive assets while lifting cash yields.',
  interest_rate_cut: 'Lower rates support duration-sensitive income, REIT, bond, utility, and growth exposures.',
  recession_next_quarter: 'Defensive cash, gold, healthcare, and bonds tend to hold up better in downturns.',
  oil_above_85: 'Energy producers benefit from higher crude while consumers and rate-sensitive sectors face margin pressure.',
  tech_sector_correction: 'Technology-heavy funds bear direct drawdown risk while defensive sleeves can rotate better.',
  geopolitical_crisis: 'Gold, cash, and energy can benefit from safe-haven and supply-shock flows.',
  china_stimulus: 'China-linked and cyclical exposures benefit most from policy-supported demand.',
};

export const SENSITIVITY_MATRIX: SensitivityCoefficient[] = MATRIX_TICKERS.flatMap((ticker) => {
  const bucket = tickerBuckets[ticker] || 'income';
  return MACRO_FACTORS.map((factor) => ({
    ticker,
    factor,
    coefficient: Math.max(-5, Math.min(5, factorWeights[factor][bucket] ?? 0)),
    rationale: rationales[factor] || `${ticker} is mapped as ${bucket}; coefficient reflects expected relative sensitivity to ${factor}.`,
  }));
});

export function getTickerCoefficients(ticker: string): SensitivityCoefficient[] {
  const normalized = ticker.toUpperCase().replace(/-/g, '.');
  return SENSITIVITY_MATRIX.filter((item) => item.ticker === normalized);
}

export function defaultMacroSignals(): MacroSignal[] {
  const now = Date.now();
  return MACRO_FACTORS.map((factor) => ({
    id: factor,
    signal_type: factor,
    probability: 0.5,
    trend: 'flat',
    source: 'default',
    data: {},
    created_at: now,
  }));
}
