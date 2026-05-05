# Engine V2 Specification

## Phase 2 Addendum

Phase 2 runs Engine V2 in parallel with the existing V1 engine. V1 routes and calculations remain available by default. The UI exposes a disabled-by-default `Preview Engine V2` toggle that switches BFI and allocation panels to `/api/v2/*` routes while preserving legacy response shapes through adapters.

Phase 2 adds:

- Alpha models under `src/engine/v2/alpha/`.
- Portfolio construction under `src/engine/v2/portfolio/`.
- Risk management rules under `src/engine/v2/risk/`.
- Target rebalance execution under `src/engine/v2/execution/`.
- Legacy adapters under `src/engine/v2/adapters/`.
- Covered-call NAV analysis under `src/engine/v2/analyzers/covered-call-nav.ts`.
- A `cc_nav_analysis` SQLite table.
- A `CoveredCallNavPanel` UI view and `/api/v2/cc-nav` route.

The covered-call NAV report estimates price return, dividend return, total return, annualized NAV erosion, headline yield, real yield, and DRIP-versus-cash outcomes for held covered-call ETFs.

## Goal

Introduce an isolated Engine V2 foundation for the Dividend Dashboard without modifying existing engine files. Phase 1 establishes a data-driven factor engine for US and Canadian stocks/ETFs, including unified slices, factor definitions, expression parsing, data views, processors, and SQLite storage.

## Scope

- Add `src/engine/v2/` only.
- Add SQLite DDL in `migrations/002_v2_tables.sql`.
- Keep all current UI and legacy engine behavior unchanged.
- Use TypeScript with `.ts` extension imports.
- Use `better-sqlite3` for storage access.

## Core Interfaces

The V2 core follows the design document sections 2.1 through 2.4:

- `Slice` models one time slice with prices, macro points, fundamentals, and optional factor maps.
- `Insight` represents alpha output with direction, magnitude, confidence, source, and expiry.
- `TargetWeight` and `AdjustedTarget` represent portfolio construction and risk-adjusted targets.
- Pipeline component interfaces are declared for later phases but not wired into existing routes.

## Factor Engine

The factor subsystem supports declarative expressions with:

- Basic fields: `$open`, `$high`, `$low`, `$close`, `$volume`, `$adj_close`, `$ret`, `$dividend_yield`, macro fields, and classification fields.
- Time-series operators: `Mean`, `Std`, `Ret`, `Ref`, `Delta`, `EMA`, `Corr`, `Slope`.
- Cross-sectional operators: `Rank`, `CSRankNorm`, `ZScore`, `Neutralize`.
- Arithmetic operators: `+`, `-`, `*`, `/`.

`CSRankNorm` uses the Qlib formula: percentile rank minus `0.5`, multiplied by `3.46`.

## Data Layer

The data layer provides the Qlib-style 3-view pattern:

- `getRaw`: original prices and macro data.
- `getInfer`: filled/aligned data and factor values for scoring.
- `getLearn`: infer data plus forward labels and normalized factors for learning.

Processors are composable and include forward fill, NA dropping, winsorization, cross-sectional rank normalization, and group neutralization.

## Storage

Phase 1 storage covers:

- `prices`
- `macro_series`
- `factor_values`
- `factor_definitions`

The migration also creates indexes needed for date and ticker lookups.
