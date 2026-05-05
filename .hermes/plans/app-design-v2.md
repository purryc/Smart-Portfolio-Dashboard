# Dividend Dashboard v2.0 — System Design Document

## 1. System Architecture Overview

### 1.1 Current State (v1.x)

```
Electron Main Process
  ├── Express Server (server.ts, ~1600 lines)
  │     ├── REST API endpoints
  │     ├── SQLite via better-sqlite3 (db.ts, ~1075 lines)
  │     └── Wealthsimple Bridge (Python subprocess)
  ├── React Frontend (Vite + MUI)
  │     ├── Dashboard.tsx
  │     ├── ButterflyAnalysisPanel.tsx
  │     ├── DividendCalendar.tsx
  │     ├── SpendingDashboard.tsx
  │     ├── WealthsimplePanel.tsx
  │     └── TradeScheduleManager.tsx
  └── Data Layer
        ├── DB: /mnt/c/Users/User/AppData/Roaming/dividend-dashboard/dividend.db
        └── Cache: wealthsimple-security-cache.json
```

### 1.2 Target Architecture (v2.0)

```
Electron Main Process
  ├── Express Server
  │     ├── REST API (existing + new endpoints)
  │     ├── Financial Analysis Engine (new module)
  │     │     ├── macro-matrix.ts      — ETF macro sensitivity mapping
  │     │     ├── bfi-calculator.ts    — Butterfly Effect Index scoring
  │     │     ├── dividend-window.ts   — Dividend capture timing
  │     │     ├── portfolio-health.ts  — Concentration & TLH monitoring
  │     │     └── allocation-engine.ts — Cash pool allocation
  │     ├── SQLite (extended schema)
  │     ├── Wealthsimple Bridge (unchanged)
  │     └── Polymarket Integration (enhanced)
  ├── React Frontend
  │     ├── DashboardPanel.tsx         — 4-layer portfolio overview
  │     ├── BFIAnalysisPanel.tsx       — Macro signals + BFI scores
  │     ├── DividendPanel.tsx          — Calendar + trade windows
  │     ├── SpendingPanel.tsx          — Fixed categorization + drill-down
  │     ├── AllocationPanel.tsx        — Target config + rebalancing
  │     └── StrategyPanel.tsx          — Monthly overview & recommendations
  └── Data Layer (enhanced)
        └── DB schema extended with macro_signals, dividend_windows, cash_pool tables
```

### 1.3 Data Flow

```
Wealthsimple API  ──→  Sync Bridge  ──→  portfolio_holdings (DB)
                                             │
Polymarket API    ──→  macro-matrix.ts  ──→  macro_signals (DB)
                                             │
Macro Signals + Holdings  ──→  bfi-calculator.ts  ──→  BFI scores (DB)
                                             │
BFI Scores + Dividend Calendar  ──→  dividend-window.ts  ──→  Trade windows (DB)
                                             │
All Data  ──→  REST API  ──→  React Frontend
```

---

## 2. Financial Analysis Engine Design

### 2.1 Module Structure

```
src/financial-engine/
  ├── index.ts                — Module exports
  ├── types.ts                — Shared type definitions
  ├── macro-matrix.ts         — ETF macro sensitivity mapping
  ├── bfi-calculator.ts       — BFI scoring algorithm
  ├── dividend-window.ts      — Dividend capture timing
  ├── portfolio-health.ts     — Portfolio health metrics
  └── allocation-engine.ts    — Cash pool allocation
```

### 2.2 Type Definitions (types.ts)

```typescript
// Macro signal categories
type MacroSignalType = 'oil' | 'interest_rate' | 'recession' | 'gold' | 'healthcare_policy' | 'inflation';
type SignalTrend = 'rising' | 'falling' | 'stable';

interface MacroSignal {
  type: MacroSignalType;
  probability: number;       // 0.0 to 1.0
  trend: SignalTrend;
  source: string;            // 'polymarket' | 'yahoo_finance' | 'fed'
  description: string;
  updatedAt: number;
}

// ETF sensitivity factor
interface SectorSensitivity {
  macroType: MacroSignalType;
  coefficient: number;       // -1.0 to 1.0 (negative = inverse correlation)
  description: string;
}

// BFI score for a single ETF
interface BFIScore {
  ticker: string;
  overallScore: number;      // -10.0 to +10.0
  breakdown: Array<{
    macroType: MacroSignalType;
    signalValue: number;
    sensitivity: number;
    contribution: number;
  }>;
  technicalScore: number;    // RSI/SMA/MACD composite
  updatedAt: number;
}

// Dividend trade window
interface DividendWindow {
  ticker: string;
  exDivDate: string;          // ISO date
  recordDate: string;
  paymentDate: string;
  estimatedAmount: number;
  buyWindowOpen: string;      // Best buy date
  buyWindowClose: string;     // Last buy date for next dividend
  dividendDrop: number;       // Expected ex-div price drop
  status: 'open' | 'upcoming' | 'closed';
}

// Portfolio health
interface PortfolioHealth {
  layerBreakdown: Record<string, number>;      // Layer name -> percentage
  sectorConcentration: Array<{ sector: string; percentage: number; threshold: number; flag: 'warning' | 'danger' | 'ok' }>;
  topConcentration: number;                     // % in top 5 holdings
  TLHOpportunities: Array<{ ticker: string; loss: number; recommendation: string }>;
  monthlyIncome: number;
  annualizedYield: number;
}
```

### 2.3 Macro Sensitivity Matrix (macro-matrix.ts)

Each Layer 1 ETF is mapped against macro signals with a sensitivity coefficient (-1.0 to +1.0):

```typescript
const MACRO_SENSITIVITY_MATRIX: Record<string, SectorSensitivity[]> = {
  'ETHY':  [{ macroType: 'oil', coefficient: -0.1, description: 'negligible crypto correlation' },
            { macroType: 'interest_rate', coefficient: 0.3, description: 'crypto parking yield vs rates' },
            { macroType: 'recession', coefficient: -0.4, description: 'risk asset compression' }],
  'UTES':  [{ macroType: 'oil', coefficient: 0.5, description: 'energy utility sensitivity' },
            { macroType: 'interest_rate', coefficient: -0.6, description: 'utility capex sensitivity' },
            { macroType: 'recession', coefficient: 0.2, description: 'defensive utility' }],
  'HHIS':  [{ macroType: 'recession', coefficient: -0.5, description: 'tech/growth sensitivity' },
            { macroType: 'interest_rate', coefficient: -0.4, description: 'growth valuation sensitivity' }],
  'LMAX':  [{ macroType: 'healthcare_policy', coefficient: -0.7, description: 'drug pricing risk' },
            { macroType: 'recession', coefficient: -0.3, description: 'healthcare demand elasticity' }],
  'EIT.UN':[{ macroType: 'recession', coefficient: -0.5, description: 'broad market beta' },
            { macroType: 'interest_rate', coefficient: 0.2, description: 'NAV yield enhancement' },
            { macroType: 'oil', coefficient: 0.2, description: 'energy holding exposure' }],
  'YTSL':  [{ macroType: 'recession', coefficient: -0.6, description: 'single stock covered call' },
            { macroType: 'interest_rate', coefficient: -0.5, description: 'growth stock valuation' }],
  'HHL':   [{ macroType: 'healthcare_policy', coefficient: -0.6, description: 'drug pricing risk' },
            { macroType: 'recession', coefficient: -0.2, description: 'defensive healthcare' }],
  'ENCC':  [{ macroType: 'oil', coefficient: 0.8, description: 'direct energy exposure' },
            { macroType: 'recession', coefficient: -0.3, description: 'energy demand contraction' }],
  'JAAA':  [{ macroType: 'interest_rate', coefficient: -0.4, description: 'CLO duration risk' },
            { macroType: 'inflation', coefficient: -0.7, description: 'real yield erosion' }],
  'CANY':  [{ macroType: 'recession', coefficient: -0.5, description: 'Canadian equity beta' },
            { macroType: 'oil', coefficient: 0.4, description: 'Canadian energy exposure' }],
  'VDY':   [{ macroType: 'recession', coefficient: -0.6, description: 'Canadian dividend beta' },
            { macroType: 'interest_rate', coefficient: 0.3, description: 'financial sector yield' },
            { macroType: 'oil', coefficient: 0.3, description: 'energy sector exposure' }],
  'XEQT':  [{ macroType: 'recession', coefficient: -0.8, description: 'global equity beta' },
            { macroType: 'interest_rate', coefficient: -0.3, description: 'discount rate sensitivity' }],
  'QQQI':  [{ macroType: 'recession', coefficient: -0.7, description: 'Nasdaq beta' },
            { macroType: 'interest_rate', coefficient: -0.5, description: 'tech valuation sensitivity' }],
  'JEPQ':  [{ macroType: 'recession', coefficient: -0.6, description: 'Nasdaq covered call beta' },
            { macroType: 'interest_rate', coefficient: -0.4, description: 'tech valuation sensitivity' }],
};
```

### 2.4 BFI Scoring Algorithm (bfi-calculator.ts)

The BFI score for each ETF is calculated as:

```
BFI(ticker) = Σ(macroSignalProbability × sensitivityCoefficient × trendMultiplier) / Σ(|sensitivityCoefficient|)

Where:
  - macroSignalProbability: 0.0 to 1.0 (from Polymarket odds)
  - sensitivityCoefficient: -1.0 to +1.0 (from macro-matrix)
  - trendMultiplier: +1.0 if rising, -1.0 if falling, 0.0 if stable
  - Result normalized to -10 to +10 scale
```

Score interpretation:
| Range | Signal | Recommendation |
|:--|:--|:--|
| +5 to +10 | Strong Buy | Consider overweighting |
| +2 to +5 | Buy | Favorable environment |
| -2 to +2 | Neutral | Hold, no action |
| -5 to -2 | Sell | Consider reducing |
| -10 to -5 | Strong Sell | Consider exiting |

### 2.5 Dividend Window Calculation (dividend-window.ts)

For Canadian-listed monthly dividend ETFs:

```
exDivDate = scheduled monthly date
buyWindowOpen = exDivDate + 2 days (wait for price recovery)
buyWindowClose = nextExDivDate - 5 days (before T+2 settlement)
optimalBuyDate = exDivDate + 3 days (historical price recovery pattern)

For quarterly ETFs (XDIV, VDY):
exDivDate = Mar/Jun/Sep/Dec
buyWindowOpen = exDivDate + 3 days
buyWindowClose = nextExDivDate - 10 days
```

### 2.6 Portfolio Health Metrics (portfolio-health.ts)

Metrics computed on demand:

1. **Layer Distribution**: Percentage of total portfolio in each layer
2. **Sector Concentration**: Identify sectors exceeding 25% of Layer 1 portfolio
3. **Top 5 Concentration**: Percentage in top 5 holdings (alert if >50%)
4. **Monthly Income**: Sum of upcoming month's dividend payments based on current shares
5. **Yield Estimate**: Annualized dividend / Layer 1 cost basis
6. **TLH Opportunities**: Direct Indexing positions below cost basis (Wealthsimple format)

---

## 3. Database Schema Extensions

### 3.1 New Tables

```sql
-- Macro signals from Polymarket and other sources
CREATE TABLE macro_signals (
  id TEXT PRIMARY KEY,
  signal_type TEXT NOT NULL,         -- 'oil', 'interest_rate', 'recession', 'gold', 'inflation', 'healthcare_policy'
  probability REAL NOT NULL,         -- 0.0 to 1.0
  trend TEXT DEFAULT 'stable',       -- 'rising', 'falling', 'stable'
  source TEXT NOT NULL,              -- 'polymarket', 'yahoo_finance', 'fed'
  data JSON,                         -- raw Polymarket response
  created_at INTEGER NOT NULL
);

-- BFI scores per ticker (refreshed on each sync)
CREATE TABLE bfi_scores (
  id TEXT PRIMARY KEY,
  ticker TEXT NOT NULL UNIQUE,
  overall_score REAL NOT NULL,
  breakdown JSON NOT NULL,           -- array of {macroType, signalValue, sensitivity, contribution}
  technical_score REAL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- Dividend trade windows (pre-computed)
CREATE TABLE dividend_windows (
  id TEXT PRIMARY KEY,
  ticker TEXT NOT NULL,
  ex_div_date TEXT,
  record_date TEXT,
  payment_date TEXT,
  estimated_amount REAL,
  buy_window_open TEXT,
  buy_window_close TEXT,
  dividend_drop REAL,
  status TEXT DEFAULT 'upcoming',    -- 'open', 'upcoming', 'closed'
  created_at INTEGER NOT NULL
);

-- Cash pool for savings deployment
CREATE TABLE cash_pool (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,              -- 'dividend', 'salary_savings', 'savings_transfer'
  amount REAL NOT NULL,
  currency TEXT DEFAULT 'CAD',
  allocated INTEGER DEFAULT 0,       -- 0=unallocated, 1=allocated
  allocated_to TEXT,                 -- ticker allocated to
  allocated_at INTEGER,
  created_at INTEGER NOT NULL
);

-- Target allocations for Layer 1 ETFs
CREATE TABLE target_allocations (
  ticker TEXT PRIMARY KEY,
  target_pct REAL NOT NULL,          -- percentage of Layer 1 portfolio
  min_pct REAL,                      -- lower bound for rebalancing
  max_pct REAL,                      -- upper bound for rebalancing
  rebalance_threshold REAL DEFAULT 5,-- % deviation to trigger rebalance alert
  strategy TEXT DEFAULT 'income'     -- 'core', 'income', 'growth', 'satellite'
);
```

### 3.2 Schema Modifications

```sql
-- Add savings transfer flag to spending_transactions
ALTER TABLE spending_transactions ADD COLUMN transfer_flag INTEGER DEFAULT 0;
-- 0 = normal expense, 1 = savings/investment transfer (exclude from spending)

-- Add BFI score reference to portfolio_holdings
ALTER TABLE portfolio_holdings ADD COLUMN bfi_score REAL;
```

---

## 4. API Endpoint Specification

### 4.1 New Endpoints (add to server.ts)

```typescript
// === Financial Analysis Engine API ===

// GET /api/bfi/scores
// Returns all Layer 1 ETF BFI scores sorted by score descending
// Response: { scores: BFIScore[], timestamp: number }

// GET /api/bfi/etf/:ticker
// Returns detailed BFI breakdown for a single ETF
// Response: { ticker, overallScore, breakdown[], technicalScore, updatedAt }

// GET /api/macro/signals
// Returns current macro signals with trends
// Response: { signals: MacroSignal[] }

// POST /api/macro/sync
// Triggers Polymarket data refresh and BFI recalculation
// Response: { status: 'ok', updatedScores: number }

// GET /api/dividend/windows
// Returns current open and upcoming dividend trade windows
// Response: { windows: DividendWindow[] }

// GET /api/portfolio/health
// Returns comprehensive portfolio health metrics
// Response: { PortfolioHealth }

// GET /api/portfolio/layers
// Returns 4-layer breakdown with NAV per layer
// Response: { layers: Array<{name, value, percentage}>, total: number }

// GET /api/spending/:category/detail
// Returns individual transactions for a spending category
// Response: { category, transactions: Transaction[], total: number }

// GET /api/allocation/targets
// Returns current target allocations
// Response: { allocations: TargetAllocation[] }

// POST /api/allocation/targets
// Update target allocations
// Body: { allocations: Array<{ticker, targetPct, minPct?, maxPct?}> }

// GET /api/allocation/rebalance
// Returns rebalance recommendations based on current vs target
// Response: { deviations: Array<{ticker, current, target, diff, action}>, totalTrades: number }

// POST /api/spending/reclassify
// Reclassify transactions (fixes mislabeled savings transfers)
// Runs categorization with updated rules
// Response: { reclassified: number, breakdown: { expenses: number, transfers: number } }
```

### 4.2 Modified Endpoints

```typescript
// GET /api/spending/summary (MODIFIED)
// Now excludes savings_transfer from total spending
// Returns separate fields: totalExpenses, totalTransfers, netCashFlow
// Response: { 
//   totalExpenses: number, 
//   totalTransfers: number,
//   netCashFlow: number, 
//   categories: CategoryWithDetail[] 
// }
```

---

## 5. UX/UI Component Specification

### 5.1 Design System

**Color Palette:**
- Background: #0f172a (navy-950)
- Surface: #1e293b (navy-800)
- Surface Elevated: #334155 (navy-700)
- Primary Text: #f8fafc (grey-50)
- Secondary Text: #94a3b8 (grey-400)
- Accent/Buy: #22c55e (green-500)
- Sell: #ef4444 (red-500)
- Signal: #06b6d4 (cyan-500)
- Yellow Warning: #eab308 (yellow-500)

**Typography:**
- Font Family: Inter (headings), JetBrains Mono (data display)
- Heading: 20px, SemiBold
- Subheading: 15px, Medium
- Data: 13px, Mono
- Label: 12px, Regular

**Layout Principles:**
- Dark background with minimal whitespace
- Data-dense, Bloomberg Terminal aesthetic
- No gridlines or decorative borders
- Compact card components with thin 1px borders
- Consistent 16px padding

### 5.2 Component Architecture

```
App.tsx
  ├── Navigation (top or sidebar — existing)
  ├── DashboardPanel (overview)
  │     ├── NetWorthCard
  │     ├── LayerBreakdownChart
  │     └── IncomeProgressBar
  ├── BFIAnalysisPanel
  │     ├── MacroSignalCards
  │     ├── BFIRankingTable
  │     └── TickerDetailDrawer
  ├── DividendPanel
  │     ├── MonthlyIncomeBar
  │     ├── DividendWindowTable
  │     └── TradeActionCard
  ├── SpendingPanel
  │     ├── MonthlySummaryRow
  │     ├── CategoryExpenseTable
  │     │     └── TransactionDetailDrawer (click-to-expand)
  │     └── SavingsTransferCard
  ├── AllocationPanel
  │     ├── CurrentVsTargetTable
  │     └── RebalanceActionList
  └── StrategyPanel
        ├── MonthlyRecommendationList
        └── CashPoolAllocator
```

### 5.3 Component Specifications

**DashboardPanel:**
```
Layout: 2-column grid
  Left column (60%): Net worth gauge + income progress bar
  Right column (40%): 4-layer breakdown (stacked bar chart + percentages)
  
NetWorthCard:
  Label: "NET WORTH"
  Value: $XXX,XXX.XX
  Sublabel: "Layer 1: $XX,XXX | Layer 2: $XX,XXX | Layer 3: $XX,XXX | Layer 4: $X,XXX"

IncomeProgressBar:
  Label: "MONTHLY DIVIDEND"
  Value: "$X,XXX / $8,100 target"
  Progress bar filled to scale
```

**BFIAnalysisPanel:**
```
Section 1: Macro Signal Cards (horizontal row)
  Each card: signal type label | probability % | trend indicator (arrow up/down/flat)
  
Section 2: BFI Ranking Table
  Columns: Rank | Ticker | Score | Signal Map | Action
  Actions: overweight / hold / reduce / avoid
  Color coded: green = buy, red = sell, grey = neutral
  Click row → opens TickerDetailDrawer with breakdown
  
Section 3: TickerDetailDrawer
  Shows: overall score, individual macro contributions, technical overlay, recommendation
```

**DividendPanel:**
```
Section 1: Monthly Income Bar (12-month horizon)
  Bar chart showing estimated monthly dividend income
  
Section 2: Dividend Window Table
  Columns: Ticker | Ex-Div | Pay Date | Est. Amount | Buy Window | Status
  
Section 3: Trade Action Card
  For each open window: "BUY X shares of TICKER by M/D to capture $Y dividend"
  Greyed out for closed windows
```

**SpendingPanel:**
```
Section 1: Monthly Summary Row
  "Total Expenses: $X,XXX | Savings Transfers: $X,XXX | Net Spend: $X,XXX"
  Savings transfer shown as separate negative flow (green text)

Section 2: Category Expense Table
  Each row: Category name | Amount | Transaction count | % total
  Click row → opens TransactionDetailDrawer
  
Section 3: TransactionDetailDrawer
  List of individual transactions: date | merchant | amount | description
  Scrollable list, sortable by date or amount
  
Section 4: Savings Transfer Card
  Tagged transfers listed separately with source note
```

**AllocationPanel:**
```
Section 1: Current vs Target Table
  Columns: Ticker | Current % | Target % | Deviation | Action
  
Section 2: Rebalance Action List
  "BUY $XXX of TICKER (underweight by X.X%)"
  "SELL $XXX of TICKER (overweight by X.X%)"
  "No action needed" for on-target positions
```

**StrategyPanel:**
```
Section 1: Monthly Recommendations
  Ordered list of recommended actions for the current month
  Based on: BFI scores + dividend windows + allocation deviations
  
Section 2: Cash Pool
  Shows unallocated cash from dividends + savings
  "Available for deployment: $X,XXX"
```

---

## 6. Implementation Roadmap

### Phase 1: Foundation (Backend Engine)

| Task | Files | Estimated Effort |
|:--|:--|:--|
| 1. Create financial-engine/ module structure | src/financial-engine/ (5 files) | 2h |
| 2. Implement macro sensitivity matrix | macro-matrix.ts | 1h |
| 3. Implement BFI calculator | bfi-calculator.ts | 2h |
| 4. Implement dividend window calculator | dividend-window.ts | 1.5h |
| 5. Implement portfolio health metrics | portfolio-health.ts | 1.5h |
| 6. Add DB schema extensions | db.ts (migrations) | 1h |
| 7. Add API endpoints | server.ts | 2h |
| 8. Fix spending categorization | spending-categorizer.ts | 1h |

### Phase 2: Frontend Redesign

| Task | Files | Estimated Effort |
|:--|:--|:--|
| 1. Create DashboardPanel | src/components/DashboardPanel.tsx | 2h |
| 2. Create BFIAnalysisPanel | src/components/BFIAnalysisPanel.tsx | 3h |
| 3. Create DividendPanel | src/components/DividendPanel.tsx | 2h |
| 4. Refactor SpendingPanel + drill-down | src/components/SpendingDashboard.tsx | 2h |
| 5. Create AllocationPanel | src/components/AllocationPanel.tsx | 2h |
| 6. Create StrategyPanel | src/components/StrategyPanel.tsx | 1.5h |
| 7. Update App routing | src/App.tsx | 0.5h |

### Phase 3: Integration

| Task | Estimated Effort |
|:--|:--|
| 1. Wealthsimple sync → BFI auto-refresh | 1h |
| 2. Polymarket polling → signal cache | 1h |
| 3. Telegram integration (Hermes cron) | 1h |
| 4. Testing & edge case handling | 2h |

---

## 7. Target Allocation Proposal

Based on portfolio analysis, Layer 1 target allocations:

| Ticker | Target % | Strategy | Rationale |
|:--|:--|:--|:--|
| EIT.UN | 12 | Core | 19-year CEF track record, covered call stable |
| UTES | 12 | Core | Utility defensive + energy upside |
| ETHY | 10 | Income | Highest yield in portfolio |
| CANY | 8 | Income | Canadian equity enhanced yield |
| CDAY | 8 | Income | Canadian enhanced yield |
| ENCC | 6 | Income | Energy covered call, oil macro tailwind |
| VDY | 6 | Core | Vanguard low-cost dividend anchor |
| HHIS | 5 | Income | Tech high yield |
| LMAX | 5 | Income | Healthcare yield |
| YTSL | 5 | Satellite | TSLA covered call |
| HHL | 5 | Income | Healthcare leaders |
| JAAA | 4 | Core | Low-risk anchor |
| BTCY | 4 | Income | Crypto yield |
| JEPQ | 3 | Income | Nasdaq covered call |
| XEQT | 3 | Growth | Global equity |
| QQQI | 2 | Income | Nasdaq covered call |
| BLOX | 2 | Income | Crypto income |
| BITO | 2 | Income | BTC futures yield |

Total: 100%

Note: This allocation maintains the covered call income strategy while reducing position overlap and improving diversification.
