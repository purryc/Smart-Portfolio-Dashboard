# Tasks: Dashboard Data Repair and Usability Upgrade

Date: 2026-05-06

## Done

- [x] Add Chinese-first language context and header language switch.
- [x] Remove visible Engine V2 toggle and default V2 behavior internally.
- [x] Replace Utilities with Settings in the sidebar.
- [x] Add Electron preload bridge for safe folder selection.
- [x] Move import, watched folders, system status, and Wealthsimple linking into Settings.
- [x] Add beginner explanation tooltips for NAV and quant-style metrics.
- [x] Restore Spending import coverage for CSV and PDF files.
- [x] Parse Wealthsimple credit card CSV files.
- [x] Parse TD credit card PDF files.
- [x] Parse Wealthsimple chequing CSV files.
- [x] Parse TD chequing PDF files.
- [x] Skip non-transaction PDFs such as Notice of Assessment.
- [x] Add account-source-aware spending/income dedupe.
- [x] Add `income_transactions`.
- [x] Rebuild local spending/income tables safely.
- [x] Change Spending page into Income & Spending analysis only.
- [x] Add account-segmented monthly spending bars.
- [x] Add monthly income table and channel summaries.
- [x] Add optional actual stock dividend inclusion in income analysis.
- [x] Make `/api/dividend/monthly` actual-only.
- [x] Import actual `DIV` rows from local investment account statement CSV files.
- [x] Add `/api/dividend/statements/load`.
- [x] Add `/api/dividend/projection`.
- [x] Update `/api/portfolio/summary` to use projected monthly dividend for Home target.
- [x] Keep Dividend Windows forecast data out of actual monthly income.
- [x] Add Dividend Windows List / Calendar view support.
- [x] Expand NAV universe from hard-coded covered-call list to income ETF/fund holdings.
- [x] Add NAV category filters.
- [x] Fix NAV `data_quality` so missing `cost_basis` alone does not mark a row limited.
- [x] Use raw close prices for NAV erosion.
- [x] Use local statement dividends as NAV actual dividend evidence.
- [x] Use Yahoo dividend history for headline/forward yield.
- [x] Add Yahoo ticker fallbacks for `.TO`, `.NE`, and raw US tickers.
- [x] Add explicit USD-listed ETF mapping for symbols Wealthsimple stores as CAD.
- [x] Add NAV source diagnostics: `yield_source`, `price_points`, `dividend_events`, `actual_dividend_events`, and `data_quality_reason`.
- [x] Verify actual dividend import: 84 files scanned, 2,197 dividend rows detected, repeat import inserts 0 rows.
- [x] Verify Home projected dividend: about CAD 1,710.77/month and 21.1% target progress.
- [x] Verify NAV coverage improved from 0/80 sufficient to 65/80 sufficient.
- [x] Run `npm.cmd run lint`.
- [x] Run `npm.cmd run build`.
- [x] Run `npm.cmd run build:server`.
- [x] Run `npm.cmd run dist:unpacked`.
- [x] Launch `release/win-unpacked/Dividend Dashboard.exe`.

## Not Done Yet

- [ ] Commit changes.
- [ ] Add visible NAV "why limited" diagnostics in a dedicated detail drawer/table.
- [ ] Split NAV coverage into `sufficient`, `limited`, and `not applicable/no distributions`.
- [ ] Add user-editable ticker alias mapping in Settings.
- [ ] Cache successful Yahoo ticker aliases so repeated NAV/projection runs are faster and more stable.
- [ ] Move hard-coded local finance folder defaults into saved Settings configuration.
- [ ] Add explicit investment statement import controls/status in Settings.
- [ ] Add tests for CSV/PDF spending import, investment statement dividend import, and idempotent dedupe.
- [ ] Add tests for Yahoo dividend projection and NAV data-quality classification.
- [ ] Resolve current Wealthsimple 401/authorization sync state and document reconnect flow.
- [ ] Run screenshot QA for Home, NAV, Income & Spending, Dividend Windows, and Settings after the latest rebuild.
- [ ] Audit Chinese i18n strings for encoding/mojibake in the packaged app.
- [ ] Split large `server.ts` parsing/import code into smaller backend modules.

