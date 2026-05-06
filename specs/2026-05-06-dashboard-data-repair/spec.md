# Spec: Dashboard Data Repair and Usability Upgrade

Date: 2026-05-06

## Summary

This spec records the 2026-05-06 repair pass that turned the desktop dashboard from a partially wired prototype into a more usable personal finance workstation. The main theme was separating actual cashflow from forecasts, reading the user's real local files instead of ignoring them, and making the NAV and dividend panels produce actionable numbers.

The product direction is:

- Chinese-first desktop UI with English toggle.
- Settings as the single place for imports, watched folders, and Wealthsimple linking.
- Home dashboard uses current-holdings dividend forecasts for the monthly target.
- Monthly dividend history and income tables use actual received dividends only.
- Spending becomes Income & Spending, not just a broken import page.
- NAV analysis covers the user's income ETF/fund universe and explains whether data came from Yahoo, statements, or both.

## Implemented Today

### UI and Information Architecture

- Added a lightweight language context and right-header language switch.
- Defaulted the interface to Chinese, with English still available.
- Removed the visible Engine V2 toggle; V2 logic is now treated as default.
- Replaced Utilities with Settings / 设置 in the sidebar.
- Added Settings surfaces for local document import, watched folders, folder selection, system status, and Wealthsimple linking.
- Added beginner-friendly `InfoTip` explanations to quantitative/NAV metrics.

### Settings and Electron Bridge

- Added a safe Electron preload bridge for `selectFolder()`.
- Added folder selection via `dialog.showOpenDialog`.
- Preserved Node isolation for the renderer.
- Moved Wealthsimple connect/sync controls toward Settings while keeping holdings display in Portfolio.

### Income and Spending

- Separated import responsibilities from the Income & Spending analysis page.
- Restored full file coverage for the local Spending folder:
  - Wealthsimple credit card CSV.
  - TD credit card PDF.
  - Wealthsimple chequing CSV.
  - TD chequing PDF.
- Skipped obvious non-transaction PDFs such as Notice of Assessment.
- Added account-source-aware dedupe so different cards/accounts are not merged incorrectly.
- Added `income_transactions` for positive chequing inflows.
- Rebuilt spending/income data safely from the current folder.
- Changed the spending trend chart into account-segmented monthly bars.
- Added monthly income analysis with channels/accounts and optional actual stock dividends.

### Dividend Actuals and Forecasts

- Changed `/api/dividend/monthly` to actual-only data.
- Added local investment statement dividend import from `Self Investment account` CSV files.
- Imported actual `DIV` rows from stock account statements into `wealthsimple_dividends`.
- Added `/api/dividend/statements/load` for repeatable statement dividend import.
- Added `/api/dividend/projection` for Yahoo Finance + current holdings forecasts.
- Updated `/api/portfolio/summary` to use the forecast monthly dividend for the Home target.
- Kept Dividend Windows as a planning/forecast feature, not a source for actual monthly dividend income.

### Dividend Windows

- Added List / Calendar view support.
- Clarified that syncing dividend windows updates forecast/planning data, not actual received income.
- Kept actual dividend history separate from ex-date/payment-date planning.

### Home Dashboard

- Projected Monthly Dividend now comes from current holdings and Yahoo dividend histories.
- Actual Monthly Dividend Trend now reads actual received dividends from local statements and Wealthsimple-synced activities.
- The target card now uses projected monthly dividend progress toward CAD 8,100/month.
- The empty-data message now points to local statements or Wealthsimple sync instead of silently showing misleading bars.

### NAV Analysis

- Expanded the NAV universe from a small hard-coded covered-call list to income ETF/fund holdings.
- Added category filters: all, covered call, high dividend, bond/cash, gold/commodity, broad/sector ETF, limited.
- Fixed the `data_quality` gate:
  - Cost basis is no longer required for data to be sufficient.
  - When cost basis is missing, trailing 12-month starting price is used as the baseline.
- Fixed NAV erosion:
  - Uses raw close prices instead of adjusted close so distributions do not hide NAV decline.
- Added actual statement dividends as a source for the NAV report.
- Kept Yahoo dividend history as the primary forward-looking headline yield source.
- Added Yahoo ticker fallback:
  - Canadian `.TO`.
  - Canadian NEO/Cboe `.NE`.
  - Raw US ticker.
  - Explicit USD-listed ETF mapping for US ETFs that Wealthsimple stores as CAD.
- Added data source diagnostics:
  - `yield_source`: `yahoo`, `statement`, `mixed`, or `none`.
  - `price_points`.
  - `dividend_events`.
  - `actual_dividend_events`.
  - `data_quality_reason`.

## Verified Results

- `npm.cmd run lint` passed.
- `npm.cmd run build` passed.
- `npm.cmd run build:server` passed.
- `npm.cmd run dist:unpacked` passed after closing the running desktop app.
- Desktop app was launched from `release/win-unpacked/Dividend Dashboard.exe`.

Observed data checks:

- Spending import scanned all configured CSV/PDF statement files.
- Repeated spending import no longer grows totals.
- Investment statement dividend import scanned 84 CSV files.
- Actual dividend rows detected: 2,197.
- First statement dividend import inserted 2,192 new rows.
- Repeated statement dividend import inserted 0 new rows.
- Actual monthly dividend history now covers 2025-01 through 2026-03.
- 2026-03 actual dividend income: about CAD 3,110.11.
- Yahoo + holdings forecast:
  - 103 current holdings.
  - 55 dividend payers.
  - About CAD 20,529.29 projected annual dividend.
  - About CAD 1,710.77 projected monthly dividend.
  - Target progress about 21.1%.
- NAV coverage improved from `0/80 sufficient` to `65/80 sufficient`.

## Current Public Interfaces

### Dividend

- `GET /api/dividend/monthly`
  - Returns actual received dividend history only.
  - Includes `actualSources`, `needsSync`, `statementImport`, and `monthly`.

- `POST /api/dividend/statements/load`
  - Reimports actual dividends from local investment statement CSV files.
  - Supports `{ "rebuild": true | false }`.

- `GET /api/dividend/projection`
  - Returns current-holdings dividend forecast using Yahoo Finance dividend histories.

- `GET /api/dividend/windows`
  - Returns forecast/planning windows.
  - Does not feed actual monthly income.

### Portfolio

- `GET /api/portfolio/summary`
  - Returns net worth, projected dividend fields, target progress, and `dividendProjection`.

### Income and Spending

- `POST /api/spending/load`
  - Imports CSV/PDF spending and income files.
  - Returns scanned/imported/deduped/skipped/error counts.

- `GET /api/spending/analysis`
  - Returns `availableMonths`, `latestMonthWithData`, account-segmented monthly trend, category totals, account totals, and savings diagnostics.

- `GET /api/income/analysis?month=YYYY-MM&includeDividends=true|false`
  - Returns income rows, income channels, account totals, and optional actual stock dividends.

### NAV

- `GET /api/v2/cc-nav`
  - Returns expanded income ETF/fund NAV analysis.
  - Includes `reports`, `universe`, `excluded`, and `coverage`.
  - Reports include data-source and data-quality diagnostics.

## Assumptions

- Current local finance folders are trusted data sources.
- Dividend actuals should prefer local investment account statements and Wealthsimple synced activities.
- Dividend forecasts should use current holdings and Yahoo dividend history.
- Dividend Windows are planning tools, not actual income.
- Direct indexing single-stock positions and pure crypto coins should not be mixed into income ETF NAV analysis.

## Non-Goals

- No automated trade execution.
- No automatic Wealthsimple credential storage outside existing local session handling.
- No brokerage transaction submission.
- No financial advice guarantee; the app surfaces calculations and diagnostics.

