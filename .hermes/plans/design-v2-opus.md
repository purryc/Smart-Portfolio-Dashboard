# Financial Dashboard v2 -- System Design Document

**Author:** Principal Architect  
**Status:** Draft  
**Date:** 2026-05-05  
**Version:** 2.0-opus  

---

## Table of Contents

1. Architecture Overview  
2. Financial Analysis Engine  
   2.1 Type System (types.ts)  
   2.2 Macro Sensitivity Matrix (macro-matrix.ts)  
   2.3 BFI Calculator (bfi-calculator.ts)  
   2.4 Dividend Window Engine (dividend-window.ts)  
   2.5 Portfolio Health Engine (portfolio-health.ts)  
3. Database Schema  
4. API Endpoints  
5. UI Component Design  
6. Color Palette & Visual Standards  
7. Target Allocation Schema  
8. Implementation Roadmap  

---

## 1. Architecture Overview

### 1.1 System Context

The Financial Dashboard v2 serves as a unified personal finance command center for four portfolio layers spanning public equities, private credit, direct indexing, and self-custodied cryptocurrency. The v2 upgrade introduces a Financial Analysis Engine that converts real-world probability data (sourced from Polymarket) into actionable ETF-specific scores and portfolio-level recommendations.

### 1.2 Directory Structure

```
F:/MyFinanceTool/dividend-dashboard/
├── .hermes/
│   └── plans/
│       └── design-v2-opus.md              # This document
├── server/
│   ├── src/
│   │   ├── server.ts                      # Express entry point, middleware, route mounting
│   │   ├── db.ts                          # better-sqlite3 connection, migrations runner
│   │   ├── routes/
│   │   │   ├── bfi.ts                     # /api/bfi/* routes
│   │   │   ├── macro.ts                   # /api/macro/* routes
│   │   │   ├── dividend.ts                # /api/dividend/* routes
│   │   │   ├── portfolio.ts               # /api/portfolio/* routes
│   │   │   ├── spending.ts                # /api/spending/* routes
│   │   │   └── allocation.ts              # /api/allocation/* routes
│   │   ├── engine/
│   │   │   ├── types.ts                   # All shared type definitions
│   │   │   ├── macro-matrix.ts            # Macro sensitivity coefficient matrix
│   │   │   ├── bfi-calculator.ts          # BFI score computation engine
│   │   │   ├── dividend-window.ts         # Ex-dividend window calculator
│   │   │   └── portfolio-health.ts        # Layer analysis, concentration, TLH
│   │   ├── services/
│   │   │   ├── polymarket.ts              # Polymarket API data ingestion
│   │   │   └── yahoo-finance.ts           # Yahoo Finance dividend data import
│   │   └── migrations/
│   │       └── 002_v2_schema.sql          # v2 database migration
│   └── package.json
├── client/
│   ├── src/
│   │   ├── App.tsx
│   │   ├── components/
│   │   │   ├── DashboardPanel.tsx
│   │   │   ├── BFIAnalysisPanel.tsx
│   │   │   ├── DividendPanel.tsx
│   │   │   ├── SpendingPanel.tsx
│   │   │   └── AllocationPanel.tsx
│   │   ├── hooks/
│   │   │   ├── useBfiScores.ts
│   │   │   ├── useMacroSignals.ts
│   │   │   ├── useDividendWindows.ts
│   │   │   ├── usePortfolioHealth.ts
│   │   │   └── useAllocation.ts
│   │   ├── theme.ts                       # MUI theme with v2 palette
│   │   └── types.ts                       # Shared types (mirrors server types)
│   └── package.json
└── scripts/
    └── seed-macro-matrix.ts               # One-time matrix data loader
```

### 1.3 Data Flow

```
Polymarket API
    │
    ▼
polymarket.ts ──► macro_signals table ──► macro-matrix.ts
    │                                              │
    │                                              ▼
    │                                       bfi-calculator.ts
    │                                              │
    │                                              ▼
    │                                         bfi_scores table
    │                                              │
    └──────────────────────────────────────────────┘
                                                      │
                                                      ▼
                                            Express API routes
                                                      │
                                                      ▼
                                            React UI panels
```

### 1.4 Technology Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Server Runtime | Node.js | 20 LTS |
| Server Framework | Express | 4.x |
| Database | SQLite via better-sqlite3 | 11.x |
| Client Framework | React | 18.x |
| UI Library | MUI (Material-UI) | 6.x |
| State / Data Fetching | React hooks + fetch | -- |
| External Data Source | Polymarket CLOB API | v1 |
| External Data Source | Yahoo Finance (dividends) | -- |

---

## 2. Financial Analysis Engine

### 2.1 Type System (engine/types.ts)

```typescript
// ============================================================
// Macro & BFI Types
// ============================================================

/** Macro factor identifiers used in the sensitivity matrix */
export type MacroFactor =
  | 'interest_rate_hike'
  | 'interest_rate_cut'
  | 'inflation_above_3pct'
  | 'inflation_below_2pct'
  | 'recession_next_quarter'
  | 'gdp_above_3pct'
  | 'gdp_below_1pct'
  | 'volatility_vix_above_25'
  | 'oil_above_85'
  | 'oil_below_60'
  | 'usd_weakens_5pct'
  | 'usd_strengthens_5pct'
  | 'credit_spread_widens'
  | 'credit_spread_narrows'
  | 'tech_sector_correction'
  | 'utilities_outperform'
  | 'crypto_regulation_positive'
  | 'crypto_regulation_negative'
  | 'btc_above_100k'
  | 'btc_below_75k'
  | 'geopolitical_crisis'
  | 'china_stimulus';

/** A single Polymarket-derived probability signal */
export interface MacroSignal {
  id: number;
  factor: MacroFactor;
  probability: number;          // 0.0 to 1.0
  source: string;               // 'polymarket' | 'manual'
  fetched_at: string;           // ISO 8601
  expires_at: string | null;    // ISO 8601
}

/** Sensitivity coefficient for a single ETF / factor pair */
export interface SensitivityCoefficient {
  ticker: string;
  factor: MacroFactor;
  coefficient: number;          // -5 (strongly negative) to +5 (strongly positive)
  rationale: string;            // Brief human-readable justification
}

/** Computed BFI score for a single ETF */
export interface BfiScore {
  ticker: string;
  score: number;                // -10 to +10, float
  raw_sum: number;              // Sum of (probability * coefficient)
  divisor: number;              // Sum of absolute coefficients
  factors_contributing: Array<{
    factor: MacroFactor;
    coefficient: number;
    probability: number;
    contribution: number;
  }>;
  calculated_at: string;        // ISO 8601
}

// ============================================================
// Dividend Window Types
// ============================================================

export interface DividendWindow {
  ticker: string;
  ex_dividend_date: string;     // YYYY-MM-DD
  record_date: string;          // YYYY-MM-DD
  pay_date: string;             // YYYY-MM-DD
  amount: number;               // per share
  buy_opens: string;            // YYYY-MM-DD (ex-div date - 3 business days)
  buy_closes: string;           // YYYY-MM-DD (ex-div date)
  est_total_payout: number;     // amount * shares_held
  recommended_action: 'buy' | 'hold' | 'skip';
}

// ============================================================
// Portfolio Health Types
// ============================================================

export interface LayerSummary {
  layer: 1 | 2 | 3 | 4;
  label: string;                // e.g. "Covered Call ETFs"
  total_value: number;
  count: number;
  pct_of_portfolio: number;
}

export interface SectorConcentration {
  sector: string;
  total_value: number;
  pct_of_portfolio: number;
  pct_of_equity: number;
  is_concentrated: boolean;     // true if > 25% of equity
}

export interface TlhOpportunity {
  ticker: string;
  lots_available: number;
  total_loss: number;           // unrealized loss amount
  estimated_tax_benefit: number;
  swap_ticker: string;          // suggested replacement
}

export interface PortfolioHealth {
  as_of: string;
  layers: LayerSummary[];
  sector_concentrations: SectorConcentration[];
  tlh_opportunities: TlhOpportunity[];
  total_value: number;
  cash_pct: number;
  annual_dividend_income_est: number;
  yield_on_cost: number;
}

// ============================================================
// Allocation Types
// ============================================================

export interface TargetAllocation {
  ticker: string;
  layer: 1 | 2 | 3 | 4;
  target_pct: number;           // 0-100, layer percentages sum to 100
  current_pct: number;          // computed from holdings
  variance: number;             // current_pct - target_pct
  action: 'buy' | 'sell' | 'hold' | 'rebalance';
  priority: number;             // 1 (highest) to N
}
```

### 2.2 Macro Sensitivity Matrix (engine/macro-matrix.ts)

This module defines the sensitivity coefficient matrix linking 22 macro factors to 24+ ETFs. Coefficients range from -5 (strongly negatively sensitive) to +5 (strongly positively sensitive). The matrix is populated as a static TypeScript record and seeded into the database for queryability.

**Design Principles:**

- Coefficients are semi-permanent; they are updated quarterly via a review process, not on every API call.
- Rationale strings are stored alongside coefficients to enable UI tooltips explaining "why this score."
- The matrix covers Layer 1 ETFs (covered call, income) and several Layer 2 / Layer 4 ETFs for cross-layer signal visibility.

**Complete Coefficient Matrix:**

```typescript
// engine/macro-matrix.ts

import { MacroFactor, SensitivityCoefficient } from './types';

export const MACRO_MATRIX: SensitivityCoefficient[] = [
  // --- Layer 1: Covered Call & Income ETFs ---

  // ETHY: Ethereum covered call, crypto-exposed income
  { ticker: 'ETHY',  factor: 'interest_rate_hike',           coefficient: -3, rationale: 'Rate hikes reduce risk appetite for crypto-exposed yield' },
  { ticker: 'ETHY',  factor: 'interest_rate_cut',            coefficient: +4, rationale: 'Rate cuts boost crypto speculation and income demand' },
  { ticker: 'ETHY',  factor: 'inflation_above_3pct',         coefficient: -2, rationale: 'High inflation compresses real yield on covered call strategies' },
  { ticker: 'ETHY',  factor: 'recession_next_quarter',       coefficient: -3, rationale: 'Recession reduces call option premiums' },
  { ticker: 'ETHY',  factor: 'btc_above_100k',               coefficient: +5, rationale: 'Crypto rally boosts ETHY option premiums' },
  { ticker: 'ETHY',  factor: 'crypto_regulation_positive',   coefficient: +4, rationale: 'Favorable regulation lifts crypto income products' },
  { ticker: 'ETHY',  factor: 'crypto_regulation_negative',   coefficient: -5, rationale: 'Regulatory crackdown severely impacts crypto ETFs' },
  { ticker: 'ETHY',  factor: 'volatility_vix_above_25',      coefficient: +3, rationale: 'Higher vol increases option premium income' },

  // UTES: Utility sector covered call
  { ticker: 'UTES',  factor: 'interest_rate_hike',           coefficient: -4, rationale: 'Utilities are rate-sensitive; higher rates reduce appeal' },
  { ticker: 'UTES',  factor: 'interest_rate_cut',            coefficient: +4, rationale: 'Rate cuts benefit utility sector valuations' },
  { ticker: 'UTES',  factor: 'inflation_above_3pct',         coefficient: -2, rationale: 'Input cost pressure on regulated utilities' },
  { ticker: 'UTES',  factor: 'utilities_outperform',         coefficient: +5, rationale: 'Sector tailwind directly lifts UTES' },
  { ticker: 'UTES',  factor: 'recession_next_quarter',       coefficient: +2, rationale: 'Utilities are defensive, benefit from flight to safety' },
  { ticker: 'UTES',  factor: 'volatility_vix_above_25',      coefficient: +3, rationale: 'Higher vol improves option premium collection' },

  // HHIS: Healthcare income covered call
  { ticker: 'HHIS',  factor: 'interest_rate_hike',           coefficient: -2, rationale: 'Moderate rate sensitivity in healthcare' },
  { ticker: 'HHIS',  factor: 'tech_sector_correction',       coefficient: +2, rationale: 'Rotation from tech to defensive healthcare' },
  { ticker: 'HHIS',  factor: 'recession_next_quarter',       coefficient: +3, rationale: 'Healthcare is defensive, resilient in downturns' },
  { ticker: 'HHIS',  factor: 'volatility_vix_above_25',      coefficient: +2, rationale: 'Moderate boost from vol on defensive sector' },
  { ticker: 'HHIS',  factor: 'geopolitical_crisis',          coefficient: +2, rationale: 'Healthcare remains essential during crises' },

  // LMAX: Large cap max-income covered call
  { ticker: 'LMAX',  factor: 'interest_rate_hike',           coefficient: -2, rationale: 'Broad market rate sensitivity' },
  { ticker: 'LMAX',  factor: 'interest_rate_cut',            coefficient: +3, rationale: 'Rate cuts boost equity valuations' },
  { ticker: 'LMAX',  factor: 'gdp_above_3pct',               coefficient: +3, rationale: 'Strong economy supports large cap earnings' },
  { ticker: 'LMAX',  factor: 'recession_next_quarter',       coefficient: -4, rationale: 'Recession severely impacts large cap option premiums' },
  { ticker: 'LMAX',  factor: 'volatility_vix_above_25',      coefficient: +4, rationale: 'High vol dramatically increases option income' },

  // EIT.UN: Canadian energy infrastructure income trust
  { ticker: 'EIT.UN', factor: 'interest_rate_hike',          coefficient: -3, rationale: 'Income trusts are rate sensitive' },
  { ticker: 'EIT.UN', factor: 'oil_above_85',                coefficient: +4, rationale: 'High oil boosts Canadian energy infrastructure' },
  { ticker: 'EIT.UN', factor: 'oil_below_60',                coefficient: -4, rationale: 'Low oil compresses energy trust distributions' },
  { ticker: 'EIT.UN', factor: 'usd_weakens_5pct',            coefficient: +2, rationale: 'Weaker USD benefits CAD-denominated assets' },
  { ticker: 'EIT.UN', factor: 'canada_gdp',                  coefficient: +3, rationale: 'Canadian economic strength supports distributions' },

  // HHL: Healthcare sector covered call (CAD)
  { ticker: 'HHL',   factor: 'interest_rate_hike',           coefficient: -2, rationale: 'Moderate rate sensitivity' },
  { ticker: 'HHL',   factor: 'recession_next_quarter',       coefficient: +3, rationale: 'Healthcare defensive positioning' },
  { ticker: 'HHL',   factor: 'tech_sector_correction',       coefficient: +2, rationale: 'Rotation to healthcare' },
  { ticker: 'HHL',   factor: 'volatility_vix_above_25',      coefficient: +2, rationale: 'Moderate vol benefit' },

  // ENCC: Energy infrastructure covered call
  { ticker: 'ENCC',  factor: 'oil_above_85',                 coefficient: +5, rationale: 'Direct energy infrastructure tailwind' },
  { ticker: 'ENCC',  factor: 'oil_below_60',                 coefficient: -5, rationale: 'Severe headwind from low oil' },
  { ticker: 'ENCC',  factor: 'interest_rate_hike',           coefficient: -2, rationale: 'Moderate rate sensitivity for infrastructure' },
  { ticker: 'ENCC',  factor: 'gdp_above_3pct',               coefficient: +3, rationale: 'Economic growth drives energy demand' },
  { ticker: 'ENCC',  factor: 'recession_next_quarter',       coefficient: -3, rationale: 'Recession reduces energy demand' },

  // JAAA: AAA-rated CLO debt income
  { ticker: 'JAAA',  factor: 'interest_rate_hike',           coefficient: -3, rationale: 'Floating rate but spreads can widen' },
  { ticker: 'JAAA',  factor: 'interest_rate_cut',            coefficient: +3, rationale: 'Floating rate resets down, but price stable' },
  { ticker: 'JAAA',  factor: 'credit_spread_widens',         coefficient: -4, rationale: 'CLO spreads, even AAA, widen in stress' },
  { ticker: 'JAAA',  factor: 'credit_spread_narrows',        coefficient: +3, rationale: 'Tightening spreads boost CLO income' },
  { ticker: 'JAAA',  factor: 'recession_next_quarter',       coefficient: -2, rationale: 'Credit stress even at AAA level' },

  // CANY: Crypto and digital infrastructure income
  { ticker: 'CANY',  factor: 'btc_above_100k',               coefficient: +5, rationale: 'Crypto infrastructure benefits from BTC rally' },
  { ticker: 'CANY',  factor: 'btc_below_75k',                coefficient: -4, rationale: 'BTC decline reduces infrastructure demand' },
  { ticker: 'CANY',  factor: 'crypto_regulation_positive',   coefficient: +4, rationale: 'Regulatory clarity unlocks infrastructure growth' },
  { ticker: 'CANY',  factor: 'crypto_regulation_negative',   coefficient: -5, rationale: 'Regulatory headwind constrains infrastructure' },
  { ticker: 'CANY',  factor: 'interest_rate_hike',           coefficient: -2, rationale: 'Rate hikes reduce speculative infrastructure investing' },
  { ticker: 'CANY',  factor: 'tech_sector_correction',       coefficient: -2, rationale: 'Tech correction drags crypto infrastructure' },

  // VDY: Canadian high dividend value
  { ticker: 'VDY',   factor: 'interest_rate_hike',           coefficient: -3, rationale: 'Dividend stocks compete with bonds' },
  { ticker: 'VDY',   factor: 'interest_rate_cut',            coefficient: +4, rationale: 'Rate cuts make dividends more attractive' },
  { ticker: 'VDY',   factor: 'oil_above_85',                 coefficient: +3, rationale: 'Canadian energy dividend payers benefit' },
  { ticker: 'VDY',   factor: 'usd_weakens_5pct',             coefficient: +2, rationale: 'Weak USD benefits CAD dividends' },
  { ticker: 'VDY',   factor: 'recession_next_quarter',       coefficient: -3, rationale: 'Dividend cuts risk in recession' },

  // XEQT: Global equity allocation
  { ticker: 'XEQT',  factor: 'interest_rate_hike',           coefficient: -3, rationale: 'Broad equity rate sensitivity' },
  { ticker: 'XEQT',  factor: 'interest_rate_cut',            coefficient: +4, rationale: 'Lower rates boost broad equities' },
  { ticker: 'XEQT',  factor: 'gdp_above_3pct',               coefficient: +4, rationale: 'Strong global GDP lifts all-equity' },
  { ticker: 'XEQT',  factor: 'recession_next_quarter',       coefficient: -5, rationale: 'Recession severely impacts global equity' },
  { ticker: 'XEQT',  factor: 'geopolitical_crisis',          coefficient: -3, rationale: 'Geopolitical stress impacts global markets' },

  // BTCY: Bitcoin yield covered call
  { ticker: 'BTCY',  factor: 'btc_above_100k',               coefficient: +5, rationale: 'BTC rally directly boosts option premiums' },
  { ticker: 'BTCY',  factor: 'btc_below_75k',                coefficient: -5, rationale: 'BTC decline crushes option income' },
  { ticker: 'BTCY',  factor: 'volatility_vix_above_25',      coefficient: +4, rationale: 'Higher vol increases BTC option premium' },
  { ticker: 'BTCY',  factor: 'crypto_regulation_positive',   coefficient: +4, rationale: 'Positive regulation supports BTC-based products' },
  { ticker: 'BTCY',  factor: 'crypto_regulation_negative',   coefficient: -5, rationale: 'Negative regulation severely impacts BTC ETFs' },
  { ticker: 'BTCY',  factor: 'interest_rate_cut',            coefficient: +3, rationale: 'Rate cuts boost crypto speculation' },

  // BITO: Bitcoin futures-based ETF
  { ticker: 'BITO',  factor: 'btc_above_100k',               coefficient: +5, rationale: 'Direct BTC futures exposure' },
  { ticker: 'BITO',  factor: 'btc_below_75k',                coefficient: -5, rationale: 'BTC decline directly reduces NAV' },
  { ticker: 'BITO',  factor: 'crypto_regulation_positive',   coefficient: +4, rationale: 'Regulatory clarity for futures ETFs' },
  { ticker: 'BITO',  factor: 'crypto_regulation_negative',   coefficient: -5, rationale: 'Regulatory risk for crypto futures' },
  { ticker: 'BITO',  factor: 'volatility_vix_above_25',      coefficient: +3, rationale: 'Volatility increases futures roll yield' },
  { ticker: 'BITO',  factor: 'interest_rate_hike',           coefficient: -2, rationale: 'Rate hikes reduce speculative appetite' },

  // BLOX: Blockchain equity covered call
  { ticker: 'BLOX',  factor: 'btc_above_100k',               coefficient: +4, rationale: 'Blockchain equities benefit from BTC rally' },
  { ticker: 'BLOX',  factor: 'crypto_regulation_positive',   coefficient: +5, rationale: 'Regulatory clarity is critical for blockchain equities' },
  { ticker: 'BLOX',  factor: 'crypto_regulation_negative',   coefficient: -5, rationale: 'Regulatory risk is existential for blockchain stocks' },
  { ticker: 'BLOX',  factor: 'tech_sector_correction',       coefficient: -3, rationale: 'Blockchain equities are tech-correlated' },
  { ticker: 'BLOX',  factor: 'interest_rate_hike',           coefficient: -3, rationale: 'Rate hikes hit growth/tech valuations' },

  // JEPQ: Nasdaq-100 covered call
  { ticker: 'JEPQ',  factor: 'interest_rate_hike',           coefficient: -3, rationale: 'Tech-heavy Nasdaq is rate sensitive' },
  { ticker: 'JEPQ',  factor: 'interest_rate_cut',            coefficient: +4, rationale: 'Rate cuts strongly benefit Nasdaq' },
  { ticker: 'JEPQ',  factor: 'tech_sector_correction',       coefficient: -4, rationale: 'Tech correction directly impacts Nasdaq holdings' },
  { ticker: 'JEPQ',  factor: 'volatility_vix_above_25',      coefficient: +4, rationale: 'High vol dramatically increases option income on Nasdaq' },
  { ticker: 'JEPQ',  factor: 'gdp_above_3pct',               coefficient: +3, rationale: 'Strong GDP supports tech earnings' },
  { ticker: 'JEPQ',  factor: 'recession_next_quarter',       coefficient: -4, rationale: 'Recession hits tech hard' },

  // QQQI: Nasdaq-100 enhanced income
  { ticker: 'QQQI',  factor: 'interest_rate_hike',           coefficient: -3, rationale: 'Nasdaq rate sensitivity' },
  { ticker: 'QQQI',  factor: 'interest_rate_cut',            coefficient: +4, rationale: 'Rate cuts boost Nasdaq' },
  { ticker: 'QQQI',  factor: 'tech_sector_correction',       coefficient: -4, rationale: 'Tech correction impacts enhanced income strategy' },
  { ticker: 'QQQI',  factor: 'volatility_vix_above_25',      coefficient: +5, rationale: 'Enhanced income strategy thrives on vol' },
  { ticker: 'QQQI',  factor: 'recession_next_quarter',       coefficient: -4, rationale: 'Recession reduces Nasdaq-based premiums' },

  // SPYI: S&P 500 enhanced income
  { ticker: 'SPYI',  factor: 'interest_rate_hike',           coefficient: -3, rationale: 'Broad market rate sensitivity' },
  { ticker: 'SPYI',  factor: 'interest_rate_cut',            coefficient: +3, rationale: 'Rate cuts boost broad market' },
  { ticker: 'SPYI',  factor: 'recession_next_quarter',       coefficient: -5, rationale: 'Recession severely impacts S&P 500 premiums' },
  { ticker: 'SPYI',  factor: 'volatility_vix_above_25',      coefficient: +5, rationale: 'Enhanced income on S&P 500 maximizes vol benefit' },
  { ticker: 'SPYI',  factor: 'gdp_above_3pct',               coefficient: +4, rationale: 'Strong GDP supports S&P 500 earnings' },

  // YTSL: Tesla covered call
  { ticker: 'YTSL',  factor: 'tech_sector_correction',       coefficient: -5, rationale: 'Tesla is highly exposed to tech correction' },
  { ticker: 'YTSL',  factor: 'interest_rate_hike',           coefficient: -4, rationale: 'Tesla is a high-growth stock, very rate sensitive' },
  { ticker: 'YTSL',  factor: 'interest_rate_cut',            coefficient: +4, rationale: 'Rate cuts strongly benefit Tesla' },
  { ticker: 'YTSL',  factor: 'volatility_vix_above_25',      coefficient: +5, rationale: 'Tesla is extremely volatile, premium collection sky-high' },
  { ticker: 'YTSL',  factor: 'gdp_above_3pct',               coefficient: +3, rationale: 'Strong economy supports auto demand' },
  { ticker: 'YTSL',  factor: 'recession_next_quarter',       coefficient: -5, rationale: 'Recession crushes luxury auto demand' },
  { ticker: 'YTSL',  factor: 'oil_above_85',                 coefficient: -2, rationale: 'High oil may shift interest to EVs, but also costs' },

  // LIFE: Life sciences / biotech covered call
  { ticker: 'LIFE',  factor: 'interest_rate_hike',           coefficient: -3, rationale: 'Biotech is long-duration, rate sensitive' },
  { ticker: 'LIFE',  factor: 'interest_rate_cut',            coefficient: +4, rationale: 'Rate cuts boost biotech valuations' },
  { ticker: 'LIFE',  factor: 'recession_next_quarter',       coefficient: +2, rationale: 'Healthcare/biotech partially defensive' },
  { ticker: 'LIFE',  factor: 'tech_sector_correction',       coefficient: -2, rationale: 'Biotech can be dragged by tech selloffs' },
  { ticker: 'LIFE',  factor: 'volatility_vix_above_25',      coefficient: +3, rationale: 'Higher vol lifts option premium' },

  // CDAY: Canadian dividend aristocrats
  { ticker: 'CDAY',  factor: 'interest_rate_hike',           coefficient: -3, rationale: 'Dividend stocks compete with higher bond yields' },
  { ticker: 'CDAY',  factor: 'interest_rate_cut',            coefficient: +4, rationale: 'Rate cuts boost dividend stock appeal' },
  { ticker: 'CDAY',  factor: 'oil_above_85',                 coefficient: +3, rationale: 'Canadian dividend aristocrats include energy' },
  { ticker: 'CDAY',  factor: 'usd_weakens_5pct',             coefficient: +2, rationale: 'Weak USD supports CAD-denominated dividends' },
  { ticker: 'CDAY',  factor: 'recession_next_quarter',       coefficient: -3, rationale: 'Dividend sustainability risk in recession' },
];

/**
 * Returns all sensitivity coefficients for a given ticker.
 */
export function getCoefficientsForTicker(ticker: string): SensitivityCoefficient[] {
  return MACRO_MATRIX.filter((entry) => entry.ticker === ticker.toUpperCase());
}

/**
 * Returns all sensitivity coefficients for a given macro factor.
 */
export function getCoefficientsForFactor(factor: MacroFactor): SensitivityCoefficient[] {
  return MACRO_MATRIX.filter((entry) => entry.factor === factor);
}

/**
 * Returns the set of unique tickers referenced in the matrix.
 */
export function getTrackedTickers(): string[] {
  return [...new Set(MACRO_MATRIX.map((entry) => entry.ticker))].sort();
}
```

### 2.3 BFI Calculator (engine/bfi-calculator.ts)

The Butterfly Effect Index (BFI) measures the sensitivity of each ETF to the current macro environment as expressed by Polymarket probability markets.

**Formula:**

```
BFI = (Sum of (probability_i * coefficient_i for all factors i))
      ---------------------------------------------------------
      (Sum of |coefficient_i| for all factors i)
      * 10

Where:
- probability_i ∈ [0, 1]
- coefficient_i ∈ [-5, +5]
- Result is clamped to [-10, +10]
```

**Properties:**

- A BFI of +10 means all macro factors are aligning perfectly for this ETF (maximal tailwind).
- A BFI of -10 means all macro factors are working against this ETF (maximal headwind).
- A BFI of 0 means macro factors are neutral or cancel each other out.
- The denominator normalizes for ETFs with different numbers of factor entries, ensuring comparability.

```typescript
// engine/bfi-calculator.ts

import { MacroFactor, MacroSignal, BfiScore } from './types';
import { getCoefficientsForTicker, getTrackedTickers } from './macro-matrix';

/**
 * Compute BFI score for a single ticker given current macro signals.
 */
export function calculateBfiForTicker(
  ticker: string,
  signals: Map<MacroFactor, number>
): BfiScore {
  const coefficients = getCoefficientsForTicker(ticker);

  if (coefficients.length === 0) {
    return {
      ticker: ticker.toUpperCase(),
      score: 0,
      raw_sum: 0,
      divisor: 0,
      factors_contributing: [],
      calculated_at: new Date().toISOString(),
    };
  }

  let rawSum = 0;
  let absSum = 0;
  const factorsContributing: BfiScore['factors_contributing'] = [];

  for (const entry of coefficients) {
    const prob = signals.get(entry.factor) ?? 0.5; // default 0.5 if no signal
    const contribution = prob * entry.coefficient;
    rawSum += contribution;
    absSum += Math.abs(entry.coefficient);

    factorsContributing.push({
      factor: entry.factor,
      coefficient: entry.coefficient,
      probability: prob,
      contribution,
    });
  }

  const normalized = absSum > 0 ? (rawSum / absSum) * 10 : 0;
  const score = Math.min(10, Math.max(-10, normalized)); // clamp to [-10, +10]

  return {
    ticker: ticker.toUpperCase(),
    score: Math.round(score * 100) / 100,  // 2 decimal places
    raw_sum: Math.round(rawSum * 100) / 100,
    divisor: absSum,
    factors_contributing,
    calculated_at: new Date().toISOString(),
  };
}

/**
 * Compute BFI scores for all tracked tickers.
 */
export function calculateAllBfiScores(
  signals: Map<MacroFactor, number>
): BfiScore[] {
  const tickers = getTrackedTickers();
  return tickers
    .map((ticker) => calculateBfiForTicker(ticker, signals))
    .sort((a, b) => b.score - a.score); // descending, best first
}

/**
 * Convert raw MacroSignal[] from the database into a Map for computation.
 */
export function signalsToMap(signalArray: MacroSignal[]): Map<MacroFactor, number> {
  const map = new Map<MacroFactor, number>();
  for (const signal of signalArray) {
    map.set(signal.factor, signal.probability);
  }
  return map;
}
```

### 2.4 Dividend Window Engine (engine/dividend-window.ts)

Identifies the optimal buy window for each covered call ETF based on its ex-dividend schedule. The standard strategy is to buy within the 3 business days before the ex-dividend date and sell shortly after.

```typescript
// engine/dividend-window.ts

import { DividendWindow } from './types';

/**
 * Calculate business days before a given date.
 * Skips weekends (Sat/Sun). Does not account for market holidays.
 */
function businessDaysBefore(date: Date, days: number): Date {
  const result = new Date(date);
  let remaining = days;
  while (remaining > 0) {
    result.setDate(result.getDate() - 1);
    const dayOfWeek = result.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      remaining--;
    }
  }
  return result;
}

/**
 * Compute the buy window for a single dividend event.
 */
export function computeDividendWindow(params: {
  ticker: string;
  exDividendDate: string;       // YYYY-MM-DD
  recordDate: string;           // YYYY-MM-DD
  payDate: string;              // YYYY-MM-DD
  amount: number;
  sharesHeld: number;
}): DividendWindow {
  const exDiv = new Date(params.exDividendDate + 'T00:00:00');
  const buyOpen = businessDaysBefore(exDiv, 3);

  // Determine action based on payout vs. amount
  const estTotalPayout = params.amount * params.sharesHeld;
  let recommendedAction: DividendWindow['recommended_action'] = 'skip';

  if (params.amount > 0 && params.sharesHeld > 0) {
    recommendedAction = estTotalPayout > 1.0 ? 'buy' : 'hold';
  }

  return {
    ticker: params.ticker,
    ex_dividend_date: params.exDividendDate,
    record_date: params.recordDate,
    pay_date: params.payDate,
    amount: params.amount,
    buy_opens: buyOpen.toISOString().split('T')[0],
    buy_closes: params.exDividendDate,
    est_total_payout: estTotalPayout,
    recommended_action: recommendedAction,
  };
}

/**
 * Sort dividend windows by buy_opens ascending.
 */
export function sortWindowsByDate(windows: DividendWindow[]): DividendWindow[] {
  return [...windows].sort(
    (a, b) => new Date(a.buy_opens).getTime() - new Date(b.buy_opens).getTime()
  );
}

/**
 * Group dividend windows by calendar month for the bar chart.
 */
export function groupWindowsByMonth(
  windows: DividendWindow[]
): Array<{ month: string; count: number; totalEstPayout: number }> {
  const groups: Record<string, { count: number; totalEstPayout: number }> = {};

  for (const w of windows) {
    const month = w.ex_dividend_date.substring(0, 7); // YYYY-MM
    if (!groups[month]) {
      groups[month] = { count: 0, totalEstPayout: 0 };
    }
    groups[month].count++;
    groups[month].totalEstPayout += w.est_total_payout;
  }

  return Object.entries(groups)
    .map(([month, data]) => ({
      month,
      count: data.count,
      totalEstPayout: Math.round(data.totalEstPayout * 100) / 100,
    }))
    .sort((a, b) => a.month.localeCompare(b.month));
}
```

### 2.5 Portfolio Health Engine (engine/portfolio-health.ts)

Provides aggregate health metrics across the four portfolio layers.

```typescript
// engine/portfolio-health.ts

import { LayerSummary, SectorConcentration, TlhOpportunity, PortfolioHealth } from './types';

/**
 * Compute layer breakdown from raw account holdings data.
 * Holdings must be pre-joined with ticker-to-layer mapping.
 */
export function computeLayerSummaries(
  holdings: Array<{ ticker: string; layer: number; market_value: number }>
): LayerSummary[] {
  const layerLabels: Record<number, string> = {
    1: 'Covered Call ETFs',
    2: 'Direct Indexing',
    3: 'Managed Private Credit & Equity',
    4: 'Crypto Self-Custody',
  };

  const grouped: Record<number, { total: number; count: number }> = {};
  let grandTotal = 0;

  for (const h of holdings) {
    if (!grouped[h.layer]) {
      grouped[h.layer] = { total: 0, count: 0 };
    }
    grouped[h.layer].total += h.market_value;
    grouped[h.layer].count++;
    grandTotal += h.market_value;
  }

  return Object.entries(grouped).map(([layerStr, data]) => {
    const layer = Number(layerStr) as 1 | 2 | 3 | 4;
    return {
      layer,
      label: layerLabels[layer],
      total_value: Math.round(data.total * 100) / 100,
      count: data.count,
      pct_of_portfolio: grandTotal > 0
        ? Math.round((data.total / grandTotal) * 10000) / 100
        : 0,
    };
  });
}

/**
 * Analyze sector concentration within equity holdings (layers 1, 2, 3).
 */
export function computeSectorConcentration(
  equityHoldings: Array<{ ticker: string; sector: string; market_value: number }>,
  totalPortfolioValue: number
): SectorConcentration[] {
  const equityTotal = equityHoldings.reduce((sum, h) => sum + h.market_value, 0);
  const sectorMap: Record<string, number> = {};

  for (const h of equityHoldings) {
    if (!sectorMap[h.sector]) sectorMap[h.sector] = 0;
    sectorMap[h.sector] += h.market_value;
  }

  return Object.entries(sectorMap)
    .map(([sector, value]) => ({
      sector,
      total_value: Math.round(value * 100) / 100,
      pct_of_portfolio: totalPortfolioValue > 0
        ? Math.round((value / totalPortfolioValue) * 10000) / 100
        : 0,
      pct_of_equity: equityTotal > 0
        ? Math.round((value / equityTotal) * 10000) / 100
        : 0,
      is_concentrated: (value / equityTotal) > 0.25,
    }))
    .sort((a, b) => b.pct_of_equity - a.pct_of_equity);
}

/**
 * Identify tax-loss harvesting opportunities from holdings with
 * unrealized losses exceeding a minimum threshold.
 */
export function computeTlhOpportunities(
  lots: Array<{
    ticker: string;
    lots: number;
    cost_basis: number;
    market_price: number;
    swap_ticker: string;
  }>,
  minLossThreshold: number = 100  // minimum $100 loss to consider
): TlhOpportunity[] {
  const opportunities: TlhOpportunity[] = [];

  for (const lot of lots) {
    const lossPerShare = lot.cost_basis - lot.market_price;
    const totalLoss = lossPerShare * lot.lots;

    if (totalLoss > 0 && totalLoss >= minLossThreshold) {
      opportunities.push({
        ticker: lot.ticker,
        lots_available: lot.lots,
        total_loss: Math.round(totalLoss * 100) / 100,
        estimated_tax_benefit: Math.round(totalLoss * 0.25 * 100) / 100, // assume 25% bracket
        swap_ticker: lot.swap_ticker,
      });
    }
  }

  return opportunities.sort((a, b) => b.total_loss - a.total_loss);
}

/**
 * Aggregate portfolio health snapshot.
 */
export function computePortfolioHealth(params: {
  holdings: Array<{ ticker: string; layer: number; market_value: number; sector: string }>;
  lots: Array<{ ticker: string; lots: number; cost_basis: number; market_price: number; swap_ticker: string }>;
  annualDividendIncome: number;
  cashValue: number;
  totalValue: number;
}): PortfolioHealth {
  const layers = computeLayerSummaries(
    params.holdings.map((h) => ({ ticker: h.ticker, layer: h.layer, market_value: h.market_value }))
  );

  const equityHoldings = params.holdings.filter((h) => h.layer !== 4);
  const sectorConcentrations = computeSectorConcentration(equityHoldings, params.totalValue);

  const tlhOpportunities = computeTlhOpportunities(params.lots);

  const totalCost = params.lots.reduce((sum, l) => sum + l.cost_basis * l.lots, 0);
  const yieldOnCost = totalCost > 0
    ? Math.round((params.annualDividendIncome / totalCost) * 10000) / 100
    : 0;

  return {
    as_of: new Date().toISOString(),
    layers,
    sector_concentrations: sectorConcentrations,
    tlh_opportunities: tlhOpportunities,
    total_value: params.totalValue,
    cash_pct: params.totalValue > 0
      ? Math.round((params.cashValue / params.totalValue) * 10000) / 100
      : 0,
    annual_dividend_income_est: params.annualDividendIncome,
    yield_on_cost: yieldOnCost,
  };
}
```

---

## 3. Database Schema

### 3.1 Migration: 002_v2_schema.sql

This migration adds the new v2 tables alongside the existing v1 schema. All existing tables (accounts, holdings, transactions) remain unchanged.

```sql
-- ============================================================
-- Migration 002: v2 Financial Dashboard Schema
-- Applied: 2026-05-05
-- ============================================================

-- -------------------------------------------------------
-- Macro Signals: stores latest Polymarket probabilities
-- -------------------------------------------------------
CREATE TABLE IF NOT EXISTS macro_signals (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  factor          TEXT    NOT NULL UNIQUE,          -- MacroFactor enum value
  probability     REAL    NOT NULL CHECK (probability >= 0 AND probability <= 1),
  source          TEXT    NOT NULL DEFAULT 'polymarket',
  fetched_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  expires_at      TEXT,                             -- NULL means no expiry
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_macro_signals_factor ON macro_signals(factor);

-- -------------------------------------------------------
-- BFI Scores: cached computed scores for all tracked tickers
-- -------------------------------------------------------
CREATE TABLE IF NOT EXISTS bfi_scores (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  ticker          TEXT    NOT NULL,
  score           REAL    NOT NULL,                 -- -10 to +10
  raw_sum         REAL    NOT NULL,
  divisor         REAL    NOT NULL,
  calculated_at   TEXT    NOT NULL,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE(ticker, calculated_at)
);

CREATE INDEX idx_bfi_scores_ticker ON bfi_scores(ticker);
CREATE INDEX idx_bfi_scores_score ON bfi_scores(score DESC);

-- -------------------------------------------------------
-- Dividend Windows: pre-computed monthly windows
-- -------------------------------------------------------
CREATE TABLE IF NOT EXISTS dividend_windows (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  ticker            TEXT    NOT NULL,
  ex_dividend_date  TEXT    NOT NULL,               -- YYYY-MM-DD
  record_date       TEXT    NOT NULL,
  pay_date          TEXT    NOT NULL,
  amount            REAL    NOT NULL,               -- per share
  buy_opens         TEXT    NOT NULL,
  buy_closes        TEXT    NOT NULL,
  est_total_payout  REAL    NOT NULL DEFAULT 0,
  recommended_action TEXT   NOT NULL DEFAULT 'skip',
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE(ticker, ex_dividend_date)
);

CREATE INDEX idx_dividend_windows_date ON dividend_windows(ex_dividend_date);
CREATE INDEX idx_dividend_windows_buy ON dividend_windows(buy_opens);

-- -------------------------------------------------------
-- Cash Pool: tracks cash available for deployment
-- -------------------------------------------------------
CREATE TABLE IF NOT EXISTS cash_pool (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  source          TEXT    NOT NULL,                 -- 'dividend' | 'deposit' | 'sale' | 'interest'
  amount          REAL    NOT NULL,
  currency        TEXT    NOT NULL DEFAULT 'USD',
  recorded_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  allocated_to    TEXT,                             -- ticker if deployed
  allocated_at    TEXT,                             -- when deployed
  notes           TEXT
);

CREATE INDEX idx_cash_pool_recorded ON cash_pool(recorded_at);
CREATE INDEX idx_cash_pool_allocated ON cash_pool(allocated_to);

-- -------------------------------------------------------
-- Target Allocations: desired portfolio weights
-- -------------------------------------------------------
CREATE TABLE IF NOT EXISTS target_allocations (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  ticker          TEXT    NOT NULL,
  layer           INTEGER NOT NULL CHECK (layer BETWEEN 1 AND 4),
  target_pct      REAL    NOT NULL CHECK (target_pct >= 0 AND target_pct <= 100),
  priority        INTEGER NOT NULL DEFAULT 5,       -- 1=highest priority
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE(ticker)
);

-- -------------------------------------------------------
-- ALTER TABLE: Add transfer flag to spending_transactions
-- -------------------------------------------------------
-- This allows distinguishing personal transfers from actual spending.
-- The column is nullable for backward compatibility.
ALTER TABLE spending_transactions ADD COLUMN transfer_flag INTEGER NOT NULL DEFAULT 0;
```

### 3.2 Entity Relationship Summary

```
macro_signals (1) ─────────── (N) bfi_scores        (computed from signals + matrix)
                                     │
                                     │ references ticker
                                     ▼
                              target_allocations (N)
                                     │
                                     │ ticker
                                     ▼
                              dividend_windows (N)
                              cash_pool      (standalone, references ticker nullable)
                              portfolio_health (computed on-the-fly, no table)
```

### 3.3 Database Connection (server/src/db.ts)

```typescript
// server/src/db.ts

import Database from 'better-sqlite3';
import path from 'path';

const DB_PATH = process.env.DB_PATH
  ?? path.join(process.env.APPDATA || process.env.HOME || '', 'dividend-dashboard', 'dividend.db');

let db: Database.Database;

export function getDb(): Database.Database {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

export function runMigrations(): void {
  const database = getDb();
  // Run v1 migrations first, then v2
  database.exec(`
    -- v2 migration (idempotent via IF NOT EXISTS / column check)
    -- See 002_v2_schema.sql
  `);
}
```

---

## 4. API Endpoints

### 4.1 Route Mounting (server/src/server.ts)

```typescript
import express from 'express';
import { bfiRouter } from './routes/bfi';
import { macroRouter } from './routes/macro';
import { dividendRouter } from './routes/dividend';
import { portfolioRouter } from './routes/portfolio';
import { spendingRouter } from './routes/spending';
import { allocationRouter } from './routes/allocation';

const app = express();
app.use(express.json());

app.use('/api/bfi', bfiRouter);
app.use('/api/macro', macroRouter);
app.use('/api/dividend', dividendRouter);
app.use('/api/portfolio', portfolioRouter);
app.use('/api/spending', spendingRouter);
app.use('/api/allocation', allocationRouter);

app.listen(3001, () => console.log('Server listening on port 3001'));
```

### 4.2 Endpoint Specifications

#### GET /api/bfi/scores

Returns current BFI scores for all tracked tickers.

**Response:**
```json
{
  "scores": [
    {
      "ticker": "YTSL",
      "score": 6.42,
      "raw_sum": 12.85,
      "divisor": 20,
      "factors_contributing": [
        { "factor": "tech_sector_correction", "coefficient": -5, "probability": 0.12, "contribution": -0.6 },
        { "factor": "volatility_vix_above_25", "coefficient": 5, "probability": 0.78, "contribution": 3.9 }
      ],
      "calculated_at": "2026-05-05T14:00:00.000Z"
    }
  ],
  "calculated_at": "2026-05-05T14:00:00.000Z"
}
```

**Status Codes:** 200 OK

---

#### GET /api/bfi/etf/:ticker

Returns BFI score and detailed factor breakdown for a single ETF.

**Parameters:**
- `:ticker` -- ETF ticker symbol (e.g., ETHY, UTES)

**Response:**
```json
{
  "ticker": "ETHY",
  "score": 3.15,
  "raw_sum": 5.67,
  "divisor": 18,
  "factors_contributing": [
    { "factor": "interest_rate_hike", "coefficient": -3, "probability": 0.35, "contribution": -1.05 },
    { "factor": "btc_above_100k", "coefficient": 5, "probability": 0.62, "contribution": 3.1 }
  ],
  "calculated_at": "2026-05-05T14:00:00.000Z"
}
```

**Status Codes:** 200 OK, 404 (ticker not found)

---

#### GET /api/macro/signals

Returns current macro factor probabilities.

**Response:**
```json
{
  "signals": [
    { "factor": "interest_rate_hike", "probability": 0.35, "source": "polymarket", "fetched_at": "2026-05-05T13:00:00Z" },
    { "factor": "btc_above_100k", "probability": 0.62, "source": "polymarket", "fetched_at": "2026-05-05T13:00:00Z" }
  ],
  "fetched_at": "2026-05-05T14:00:00.000Z"
}
```

**Status Codes:** 200 OK

---

#### GET /api/dividend/windows

Returns upcoming dividend buy windows.

**Query Parameters:**
- `month` (optional) -- YYYY-MM filter. Defaults to current month.
- `action` (optional) -- filter by recommended_action ('buy', 'hold', 'skip')

**Response:**
```json
{
  "windows": [
    {
      "ticker": "ETHY",
      "ex_dividend_date": "2026-05-21",
      "record_date": "2026-05-22",
      "pay_date": "2026-05-30",
      "amount": 1.05,
      "buy_opens": "2026-05-16",
      "buy_closes": "2026-05-21",
      "est_total_payout": 52.50,
      "recommended_action": "buy"
    }
  ],
  "monthly_summary": [
    { "month": "2026-05", "count": 12, "totalEstPayout": 425.80 }
  ]
}
```

**Status Codes:** 200 OK

---

#### GET /api/portfolio/health

Returns aggregated portfolio health snapshot.

**Response:**
```json
{
  "as_of": "2026-05-05T14:00:00.000Z",
  "layers": [
    { "layer": 1, "label": "Covered Call ETFs", "total_value": 45000.00, "count": 24, "pct_of_portfolio": 45.0 },
    { "layer": 2, "label": "Direct Indexing", "total_value": 30000.00, "count": 280, "pct_of_portfolio": 30.0 },
    { "layer": 3, "label": "Managed Private Credit & Equity", "total_value": 15000.00, "count": 2, "pct_of_portfolio": 15.0 },
    { "layer": 4, "label": "Crypto Self-Custody", "total_value": 10000.00, "count": 3, "pct_of_portfolio": 10.0 }
  ],
  "sector_concentrations": [
    { "sector": "Technology", "total_value": 25000.00, "pct_of_portfolio": 25.0, "pct_of_equity": 27.8, "is_concentrated": true },
    { "sector": "Utilities", "total_value": 12000.00, "pct_of_portfolio": 12.0, "pct_of_equity": 13.3, "is_concentrated": false }
  ],
  "tlh_opportunities": [
    { "ticker": "YTSL", "lots_available": 50, "total_loss": 325.00, "estimated_tax_benefit": 81.25, "swap_ticker": "TSLY" }
  ],
  "total_value": 100000.00,
  "cash_pct": 5.0,
  "annual_dividend_income_est": 8500.00,
  "yield_on_cost": 8.93
}
```

**Status Codes:** 200 OK

---

#### GET /api/portfolio/layers

Returns detailed breakdown of all four layers.

**Response:**
```json
{
  "layers": {
    "1": {
      "label": "Covered Call ETFs",
      "total_value": 45000.00,
      "holdings": [
        { "ticker": "ETHY", "shares": 100, "market_value": 2500.00, "pct_of_layer": 5.56 },
        { "ticker": "UTES", "shares": 200, "market_value": 3200.00, "pct_of_layer": 7.11 }
      ]
    },
    "2": { ... },
    "3": { ... },
    "4": {
      "label": "Crypto Self-Custody",
      "total_value": 10000.00,
      "holdings": [
        { "ticker": "BTC", "units": 0.15, "market_value": 7500.00, "pct_of_layer": 75.0 },
        { "ticker": "ETH", "units": 2.5, "market_value": 2000.00, "pct_of_layer": 20.0 },
        { "ticker": "SOL", "units": 15.0, "market_value": 500.00, "pct_of_layer": 5.0 }
      ]
    }
  }
}
```

**Status Codes:** 200 OK

---

#### GET /api/spending/:category/detail

Returns detailed spending breakdown for a given category.

**Parameters:**
- `:category` -- spending category name (e.g., "Food & Dining", "Transportation")

**Query Parameters:**
- `start_date` (optional) -- ISO date filter start
- `end_date` (optional) -- ISO date filter end
- `limit` (optional, default 50) -- max rows

**Response:**
```json
{
  "category": "Food & Dining",
  "total": 1250.00,
  "avg_monthly": 416.67,
  "pct_of_total_spending": 12.5,
  "transactions": [
    { "id": 1001, "date": "2026-05-01", "description": "Grocery Store", "amount": 85.50, "account": "Chase" },
    { "id": 1002, "date": "2026-05-03", "description": "Restaurant", "amount": 42.00, "account": "Chase" }
  ]
}
```

**Status Codes:** 200 OK, 404 (category not found)

---

#### GET /api/allocation/targets

Returns current allocation vs. targets.

**Response:**
```json
{
  "targets": [
    { "ticker": "ETHY", "layer": 1, "target_pct": 6.0, "current_pct": 4.5, "variance": -1.5, "action": "buy", "priority": 3 },
    { "ticker": "UTES", "layer": 1, "target_pct": 5.0, "current_pct": 5.8, "variance": 0.8, "action": "sell", "priority": 5 },
    { "ticker": "YTSL", "layer": 1, "target_pct": 4.0, "current_pct": 4.0, "variance": 0.0, "action": "hold", "priority": 10 }
  ],
  "summary": {
    "total_variance": 3.2,
    "actions_required": { "buy": 3, "sell": 2, "hold": 15 },
    "rebalance_cost_est": 150.00
  }
}
```

**Status Codes:** 200 OK

---

#### POST /api/allocation/rebalance

Generates a rebalancing plan.

**Request Body:**
```json
{
  "max_trades": 10,
  "min_trade_value": 100.00
}
```

**Response:**
```json
{
  "plan": [
    { "ticker": "ETHY", "action": "buy", "shares": 15, "estimated_cost": 375.00, "reason": "Underweight by 1.5%" },
    { "ticker": "UTES", "action": "sell", "shares": 10, "estimated_proceeds": 160.00, "reason": "Overweight by 0.8%" }
  ],
  "total_cost": 375.00,
  "total_proceeds": 160.00,
  "net_capital_required": 215.00
}
```

**Status Codes:** 200 OK

---

## 5. UI Component Design

### 5.1 DashboardPanel

**Purpose:** Top-level net worth overview with four-layer allocation bar.

**Layout:**
```
┌─────────────────────────────────────────────────────────────┐
│  Net Worth: $100,000.00         Cash: $5,000.00   5.0%     │
│                                                             │
│  [░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░]  │
│  Layer 1 (45.0%)  Layer 2 (30.0%)  Layer 3 (15.0%)  L4(10%)│
│                                                             │
│  Layer 1: Covered Call ETFs        $45,000.00   24 holdings │
│  Layer 2: Direct Indexing          $30,000.00  280 holdings │
│  Layer 3: Private Credit & Equity  $15,000.00    2 holdings │
│  Layer 4: Crypto Self-Custody      $10,000.00    3 holdings │
├─────────────────────────────────────────────────────────────┤
│  Annual Dividend Income (est): $8,500.00    Yield: 8.93%   │
└─────────────────────────────────────────────────────────────┘
```

**States:**
- **Loading:** Skeleton placeholders (MUI Skeleton components) for each layer row. Bar shows indeterminate animation.
- **Empty:** "No holdings data available. Add accounts to get started." Button: "Add Account" linking to settings.
- **Error:** Red alert banner: "Unable to load portfolio data. [Retry]" button.

**Component Props (React):**
```typescript
interface DashboardPanelProps {
  portfolioHealth: PortfolioHealth | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}
```

### 5.2 BFIAnalysisPanel

**Purpose:** Macro factor cards from Polymarket probabilities plus BFI-ranked ETF table.

**Layout:**
```
┌─────────────────────────────────────────────────────────────┐
│  BUTTERFLY EFFECT INDEX                     Last Updated    │
│                                           2026-05-05 14:00  │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐          │
│  │ Rate Cut │ │ BTC 100K│ │ VIX >25 │ │ Recession│         │
│  │  35%     │ │  62%    │ │  78%    │ │  12%    │          │
│  └─────────┘ └─────────┘ └─────────┘ └─────────┘          │
│  [12 more factors ▼]                                       │
├─────────────────────────────────────────────────────────────┤
│  Rank │ Ticker │ Score │ Change │ Top Factor               │
│  1    │ YTSL   │ +6.4  │ ▲ +1.2 │ Volatility VIX >25      │
│  2    │ BTCY   │ +5.8  │ ▼ -0.3 │ BTC >100K               │
│  3    │ JEPQ   │ +4.2  │  —     │ Volatility VIX >25      │
│  4    │ SPYI   │ +3.9  │ ▲ +0.5 │ Volatility VIX >25      │
│  5    │ ETHY   │ +3.2  │ ▲ +0.8 │ BTC >100K               │
│  ...  │ ...    │ ...   │ ...    │ ...                     │
├─────────────────────────────────────────────────────────────┤
│  Click any ticker row to expand detailed factor breakdown.  │
└─────────────────────────────────────────────────────────────┘
```

**States:**
- **Loading:** CircularProgress centered. 4 skeleton cards above skeleton table.
- **Empty (no signals):** "No macro signals loaded. Connect Polymarket data source in Settings."
- **Error:** "Failed to fetch BFI scores. External data source may be unavailable." Retry button.

**Interactions:**
- Click macro card: opens detail tooltip showing all markets for that factor.
- Click table row: expands inline detail showing factor-by-factor contribution breakdown.
- Top factor column: shows the single highest-magnitude contributing factor with its coefficient.

### 5.3 DividendPanel

**Purpose:** Monthly dividend schedule with buy windows and bar chart.

**Layout:**
```
┌─────────────────────────────────────────────────────────────┤
│  DIVIDEND SCHEDULE                  Filter: [Month ▼] [Buy] │
├─────────────────────────────────────────────────────────────┤
│  ┌───────────────────────────────────────────┐              │
│  │  Monthly Estimated Payout Bar Chart       │              │
│  │  ██ ██████ ████ ████████ ██ ███           │              │
│  │  Jan Feb Mar Apr May Jun Jul              │              │
│  └───────────────────────────────────────────┘              │
├─────────────────────────────────────────────────────────────┤
│  Buy Window │ Ticker │ Ex-Div  │ Amount │ Est Payout  │Buy? │
│  May 16-21  │ ETHY   │ May 21  │ $1.05  │ $52.50      │ BUY │
│  May 18-23  │ UTES   │ May 23  │ $0.42  │ $84.00      │ BUY │
│  May 20-25  │ YTSL   │ May 25  │ $0.88  │ $44.00      │ HOLD│
└─────────────────────────────────────────────────────────────┘
```

**States:**
- **Loading:** Skeleton chart + skeleton rows.
- **Empty:** "No upcoming dividend windows. Add dividend-paying ETFs to your portfolio." Link to Layer 1.
- **Error:** "Dividend data unavailable. Yahoo Finance sync may have failed. [Retry]"

### 5.4 SpendingPanel

**Purpose:** Category spending table with click-to-expand transaction drawer.

**Layout:**
```
┌─────────────────────────────────────────────────────────────┐
│  SPENDING ANALYSIS           Month: [May 2026 ▼]            │
├─────────────────────────────────────────────────────────────┤
│  Category            │ Spent │ Budget │ vs Budget │ Actions │
│  Food & Dining      │ $1,250│ $1,000 │  ▲ +25%   │ [▼]    │
│  Transportation     │  $450 │  $500  │  ▼ -10%   │ [▼]    │
│  Housing            │ $2,000│ $2,000 │   0%      │ [▼]    │
│  Entertainment      │  $350 │  $300  │  ▲ +17%   │ [▼]    │
│  Healthcare         │  $200 │  $250  │  ▼ -20%   │ [▼]    │
│  ...                │  ...  │  ...   │  ...      │ [▼]    │
├─────────────────────────────────────────────────────────────┤
│  Total: $4,250 / $4,050 (+4.9%)                             │
└─────────────────────────────────────────────────────────────┘
```

**Drawer (slide from right on [▼] click):**
```
┌──────────────────────────────────────┐
│ Food & Dining ─────── Total: $1,250 │
│──────────────────────────────────────│
│ May 01  Grocery Store     $85.50    │
│ May 03  Restaurant        $42.00    │
│ May 05  Grocery Store     $92.30    │
│ May 08  Coffee Shop       $5.50     │
│ ...                               │
│──────────────────────────────────────│
│ [Export CSV]  [Add Transfer Flag]   │
└──────────────────────────────────────┘
```

**States:**
- **Loading:** Skeleton table. Drawer opens empty with spinner.
- **Empty:** "No spending data for this month. Import transactions from connected accounts."
- **Error:** Banner: "Spending data unavailable." Retry.

**Key Rule:** Transactions with `transfer_flag = 1` are excluded from spending totals but shown in drawer with "(Transfer)" label.

### 5.5 AllocationPanel

**Purpose:** Current vs. target allocation visualization with rebalancing recommendations.

**Layout:**
```
┌─────────────────────────────────────────────────────────────┐
│  ALLOCATION MANAGEMENT                                      │
├─────────────────────────────────────────────────────────────┤
│  Layer 1: Covered Call ETFs     Target: 50%  Actual: 45%   │
│  ┌──────────────────────────────────────────────────────┐   │
│  │ ████████████████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │   │
│  │ Target: 50%  │ Actual: 45%  │ Variance: -5%         │   │
│  └──────────────────────────────────────────────────────┘   │
├─────────────────────────────────────────────────────────────┤
│  Ticker │ Target % │ Current % │ Variance │ Action         │
│  ETHY   │   6.0    │    4.5    │   -1.5   │ BUY  [Execute]│
│  UTES   │   5.0    │    5.8    │   +0.8   │ SELL [Execute]│
│  YTSL   │   4.0    │    4.0    │    0.0   │ HOLD           │
│  ...    │   ...    │    ...    │    ...   │ ...            │
├─────────────────────────────────────────────────────────────┤
│  [Auto Rebalance]     Total Variance: 3.2%                 │
│                        Trades Needed: 5 buy, 2 sell        │
└─────────────────────────────────────────────────────────────┘
```

**States:**
- **Loading:** Skeleton bars + skeleton table.
- **Empty (no targets set):** "No allocation targets configured. Set target percentages to enable rebalancing." Button: "Configure Targets".
- **Perfect alignment:** Green badge: "Portfolio is balanced. No rebalancing needed."
- **Error:** "Allocation data unavailable. Check holdings sync."

---

## 6. Color Palette & Visual Standards

### 6.1 Core Palette

| Token | Hex | Usage |
|-------|-----|-------|
| `bg-primary` | `#0f172a` | Main page background (dark slate) |
| `bg-surface` | `#1e293b` | Card, panel, table row backgrounds |
| `bg-elevated` | `#334155` | Hover states, drawer backgrounds |
| `text-primary` | `#f1f5f9` | Primary text on surfaces |
| `text-secondary` | `#94a3b8` | Secondary text, labels, subtitles |
| `border-default` | `#334155` | Borders, dividers, strokes |
| `buy-positive` | `#22c55e` | Buy signals, positive variance, uptrend |
| `sell-negative` | `#ef4444` | Sell signals, negative variance, downtrend |
| `signal-info` | `#06b6d4` | Macro signals, info badges, BFI score accent |
| `warning-amber` | `#f59e0b` | Warnings, concentration alerts, budget overages |
| `neutral-gray` | `#64748b` | Neutral indicators, hold actions, zero variance |

### 6.2 Visual Standards

- **Zero emoji.** All communication uses plain text, numerical indicators, and icons from MUI's icon library only (e.g., TrendingUp, TrendingDown, Warning, CheckCircle).
- **Typography:** MUI theme default (Roboto). Headlines use `font-weight: 600`, body `font-weight: 400`. Monospace for numbers in financial tables.
- **Cards:** Border radius 12px, background `#1e293b`, subtle border `1px solid #334155`, padding 24px.
- **Data Tables:** Alternating row backgrounds (even rows `#1e293b`, odd rows `#0f172a`). Sticky header. Sortable columns.
- **Charts:** MUI X Charts or Recharts. Single color per metric. No gradients or 3D effects. Grid lines in `#334155`.
- **Loading States:** MUI Skeleton with `#334155` base color, `#475569` wave animation.
- **Error States:** Alert banner with `#ef4444` left border, white text on `#1e293b` background.
- **Buttons:** Contained buttons use `#06b6d4` for primary actions. Text buttons for secondary. Buy buttons `#22c55e`, Sell buttons `#ef4444`.

### 6.3 MUI Theme Configuration (client/src/theme.ts)

```typescript
import { createTheme } from '@mui/material/styles';

export const dashboardTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#06b6d4' },
    secondary: { main: '#22c55e' },
    error: { main: '#ef4444' },
    warning: { main: '#f59e0b' },
    info: { main: '#06b6d4' },
    background: {
      default: '#0f172a',
      paper: '#1e293b',
    },
    text: {
      primary: '#f1f5f9',
      secondary: '#94a3b8',
    },
    divider: '#334155',
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: '"Roboto", "Helvetica", "Arial", sans-serif',
    h4: { fontWeight: 600 },
    h5: { fontWeight: 600 },
    h6: { fontWeight: 600 },
    body2: { color: '#94a3b8' },
  },
  components: {
    MuiCard: {
      styleOverrides: {
        root: {
          border: '1px solid #334155',
          backgroundImage: 'none',
        },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          '&:nth-of-type(even)': { backgroundColor: '#0f172a' },
          '&:nth-of-type(odd)': { backgroundColor: '#1e293b' },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { fontWeight: 600 },
      },
    },
  },
});
```

---

## 7. Target Allocation Schema

### 7.1 Layer 1 Target Allocation (Sum = 100%)

Below is the target allocation breakdown for Layer 1 (Covered Call ETFs). These percentages represent the ideal distribution within Layer 1 only (not total portfolio). When Layer 1 constitutes 50% of the total portfolio, each ticker's percentage of total portfolio is half of the value shown.

| Ticker | Target % of Layer 1 | Priority | Rationale |
|--------|--------------------|----------|-----------|
| ETHY | 8.0 | 1 | High yield, crypto exposure, strong option income |
| UTES | 7.0 | 2 | Utility sector stability, income + defensive |
| HHIS | 5.0 | 3 | Healthcare defensive, moderate income |
| LMAX | 6.0 | 2 | Large cap stability, max income strategy |
| EIT.UN | 5.0 | 3 | Canadian energy infrastructure, CAD diversification |
| HHL | 4.0 | 4 | Healthcare sector, CAD listing |
| ENCC | 5.0 | 3 | Energy infrastructure, high oil sensitivity |
| JAAA | 6.0 | 2 | AAA CLO, low risk, floating rate income |
| CANY | 4.0 | 4 | Crypto infrastructure, thematic allocation |
| VDY | 5.0 | 3 | Canadian dividend value, CAD allocation |
| XEQT | 5.0 | 3 | Global equity core, diversification |
| BTCY | 5.0 | 3 | Bitcoin yield, vol-driven income |
| BITO | 4.0 | 4 | Bitcoin futures, direct BTC exposure |
| BLOX | 3.0 | 5 | Blockchain equity, higher risk, smaller allocation |
| JEPQ | 7.0 | 1 | Nasdaq-100 covered call, high income potential |
| QQQI | 5.0 | 2 | Nasdaq-100 enhanced income, vol beneficiary |
| SPYI | 6.0 | 1 | S&P 500 enhanced income, core holding |
| YTSL | 4.0 | 4 | Single-stock Tesla CC, high vol = high premium |
| LIFE | 3.0 | 5 | Life sciences, niche allocation |
| CDAY | 3.0 | 5 | Canadian dividend aristocrats, CAD allocation |
| **Total** | **100.0** | | |

### 7.2 Layer 2 Target (Direct Indexing)

Layer 2 is managed by fractional share allocation. Targets are 100% weight within Layer 2, allocated by sector:

| Sector | Target % of Layer 2 | Max Individual Position |
|--------|--------------------|------------------------|
| Information Technology | 25.0 | 5.0% per ticker |
| Financials | 15.0 | 3.0% per ticker |
| Healthcare | 15.0 | 3.0% per ticker |
| Consumer Discretionary | 10.0 | 2.0% per ticker |
| Industrials | 10.0 | 2.0% per ticker |
| Consumer Staples | 8.0 | 2.0% per ticker |
| Energy | 7.0 | 2.0% per ticker |
| Utilities | 5.0 | 2.0% per ticker |
| Real Estate | 3.0 | 1.5% per ticker |
| Materials | 2.0 | 1.5% per ticker |
| **Total** | **100.0** | |

### 7.3 Layer 3 Target (Managed)

| Account | Target % of Layer 3 | Type |
|---------|--------------------|------|
| WSE200 | 60.0 | Private credit |
| WSE300 | 40.0 | Private equity |
| **Total** | **100.0** | |

### 7.4 Layer 4 Target (Crypto)

| Asset | Target % of Layer 4 |
|-------|--------------------|
| BTC | 60.0 |
| ETH | 25.0 |
| SOL | 15.0 |
| **Total** | **100.0** |

### 7.5 Overall Portfolio Allocation Target

| Layer | Target % of Total | Current (Example) | Variance |
|-------|------------------|-------------------|----------|
| Layer 1: Covered Call ETFs | 50.0 | 45.0 | -5.0 |
| Layer 2: Direct Indexing | 25.0 | 30.0 | +5.0 |
| Layer 3: Managed Private | 15.0 | 15.0 | 0.0 |
| Layer 4: Crypto | 10.0 | 10.0 | 0.0 |
| **Total** | **100.0** | **100.0** | |

---

## 8. Implementation Roadmap

### 8.1 Phase 1: Foundation (Week 1-2)

**Objective:** Establish database schema, core types, and data ingestion pipeline.

**Deliverables:**

- [ ] Create migration `002_v2_schema.sql` and apply to development database
- [ ] Verify `ALTER TABLE spending_transactions ADD transfer_flag` idempotency
- [ ] Write `engine/types.ts` with all type definitions
- [ ] Write `engine/macro-matrix.ts` with full coefficient matrix
- [ ] Write `engine/bfi-calculator.ts` with BFI formula implementation
- [ ] Write `engine/dividend-window.ts` with buy window computation
- [ ] Write `engine/portfolio-health.ts` with layer/sector/TLH analysis
- [ ] Create `services/polymarket.ts` for Polymarket CLOB API integration
- [ ] Create `services/yahoo-finance.ts` for dividend data import
- [ ] Write `scripts/seed-macro-matrix.ts` to populate the coefficients
- [ ] Unit test each engine module (Vitest, >80% line coverage)
- [ ] Integration test: seed 2 macro signals, compute BFI, verify database persistence

**Risk Mitigation:**
- Polymarket API may require authentication or rate limiting; implement caching with 5-minute TTL.
- Yahoo Finance dividend data format varies; normalize to a standard schema in the service layer.

### 8.2 Phase 2: API & Integration (Week 3-4)

**Objective:** Implement all Express API routes and connect to the engine.

**Deliverables:**

- [ ] Create `routes/bfi.ts` -- GET /api/bfi/scores, GET /api/bfi/etf/:ticker
- [ ] Create `routes/macro.ts` -- GET /api/macro/signals
- [ ] Create `routes/dividend.ts` -- GET /api/dividend/windows
- [ ] Create `routes/portfolio.ts` -- GET /api/portfolio/health, GET /api/portfolio/layers
- [ ] Create `routes/spending.ts` -- GET /api/spending/:category/detail
- [ ] Create `routes/allocation.ts` -- GET /api/allocation/targets, POST /api/allocation/rebalance
- [ ] Mount all routers in `server.ts`
- [ ] Add error handling middleware (404, 500, validation errors)
- [ ] Add request logging middleware (Morgan or custom)
- [ ] Add CORS configuration for local development
- [ ] API integration tests (Supertest, all endpoints)
- [ ] Performance: ensure /api/portfolio/health responds <500ms with 956 holdings
- [ ] Database indexing review; add any missing indexes for query patterns

**Risk Mitigation:**
- The portfolio health endpoint computes TLH across all lots (potentially thousands). Implement pagination or server-side streaming for large datasets.
- Spending detail endpoint must handle the `transfer_flag` filter edge case (transactions without the column on old schema).

### 8.3 Phase 3: UI & Polish (Week 5-6)

**Objective:** Complete React UI panels, dark theme integration, and end-to-end testing.

**Deliverables:**

- [ ] Configure MUI dark theme with v2 palette in `client/src/theme.ts`
- [ ] Implement `DashboardPanel` with net worth + 4-layer bar
- [ ] Implement `BFIAnalysisPanel` with macro cards + BFI ranking table
- [ ] Implement `DividendPanel` with bar chart + window table
- [ ] Implement `SpendingPanel` with category table + expandable drawer
- [ ] Implement `AllocationPanel` with target vs actual + rebalance list
- [ ] Create custom hooks: `useBfiScores`, `useMacroSignals`, `useDividendWindows`, `usePortfolioHealth`, `useAllocation`
- [ ] Add loading skeletons to every panel
- [ ] Add empty states with call-to-action buttons
- [ ] Add error states with retry buttons
- [ ] Implement drawer for spending detail (slide from right, MUI Drawer)
- [ ] Add row click + inline expansion for BFI factor breakdown
- [ ] Responsive layout: panels stack on mobile (<768px), grid on desktop
- [ ] End-to-end test: seed database -> start server -> open UI -> verify all panels render with data
- [ ] Accessibility audit: tab order, ARIA labels on interactive elements, color contrast

**Risk Mitigation:**
- BFI table can show 24+ rows; implement virtual scrolling (MUI Table or react-virtualized) if DOM rendering is slow.
- Spending drawer fetches per-category data; cache responses in hook to avoid refetch on drawer reopen.
- Dark theme consistency: use MUI's `styled()` or `sx` prop exclusively; avoid inline styles.

### 8.4 Post-Launch Considerations

- **Polymarket signal refresh:** Schedule a cron job (server-side setInterval or system cron) every 60 minutes to refresh macro signals and recompute BFI scores.
- **Dividend data refresh:** Daily sync at 02:00 UTC from Yahoo Finance.
- **Schema migrations:** Future migrations should follow the pattern `003_v3_schema.sql` and be applied via the `runMigrations()` function in `db.ts`.
- **Observability:** Add `express-status-monitor` or Prometheus metrics endpoint for server health.
- **Backup:** The SQLite database at `C:/Users/User/AppData/Roaming/dividend-dashboard/dividend.db` should be backed up daily. Consider a WAL checkpoint + `.backup` command via cron.

---

## Appendix A: Polymarket Integration Detail

The `services/polymarket.ts` module should subscribe to the following CLOB markets and map them to `MacroFactor` enum values:

| Polymarket Market Slug | MacroFactor |
|------------------------|-------------|
| `fed-rate-cut-may-2026` | `interest_rate_cut` |
| `fed-rate-hike-may-2026` | `interest_rate_hike` |
| `inflation-above-3-pct` | `inflation_above_3pct` |
| `inflation-below-2-pct` | `inflation_below_2pct` |
| `us-recession-2026` | `recession_next_quarter` |
| `gdp-above-3-pct` | `gdp_above_3pct` |
| `vix-above-25` | `volatility_vix_above_25` |
| `oil-above-85` | `oil_above_85` |
| `oil-below-60` | `oil_below_60` |
| `usd-weakens-5-pct` | `usd_weakens_5pct` |
| `btc-above-100k-jun` | `btc_above_100k` |
| `btc-below-75k-jun` | `btc_below_75k` |
| `crypto-regulation-2026` | `crypto_regulation_positive` |
| `geopolitical-crisis` | `geopolitical_crisis` |

## Appendix B: Testing Strategy

| Layer | Tool | Targets |
|-------|------|---------|
| Engine unit tests | Vitest | All engine functions, edge cases (empty matrix, missing signals, zero division) |
| API integration | Supertest + Vitest | All endpoints with seeded test database |
| Component tests | Vitest + React Testing Library | Each panel: loading, empty, error, data states |
| End-to-end | Playwright | Full user flow: server starts -> UI loads -> data renders -> interaction works |
| Performance | k6 or autocannon | /api/portfolio/health < 500ms, /api/bfi/scores < 200ms |

---

*End of System Design Document v2.0-opus*
