# Plan: Dashboard Data Repair and Usability Upgrade

Date: 2026-05-06

## Completed Implementation Plan

1. Normalize product structure.
   - Add Chinese-first language support.
   - Move utility/configuration work into Settings.
   - Remove the public Engine V2 preview toggle.

2. Fix local document import.
   - Restore CSV and PDF coverage.
   - Parse both spending and income.
   - Add account-source-aware dedupe.
   - Rebuild local transaction tables from the current folder.

3. Fix actual dividend history.
   - Parse local investment account statement CSV files.
   - Import `DIV` rows as actual received dividends.
   - Keep repeated import idempotent.
   - Feed actual monthly dividend charts and optional income-table dividends from this source.

4. Fix projected dividend target.
   - Aggregate current holdings.
   - Fetch Yahoo dividend histories.
   - Estimate annual and monthly projected dividends.
   - Feed Home target progress from this projection.

5. Fix NAV usefulness.
   - Expand the ETF/fund universe.
   - Use actual statement dividends and Yahoo dividends together.
   - Use raw close prices for NAV erosion.
   - Do not mark rows limited only because `cost_basis` is missing.
   - Add ticker fallback for US and Canadian non-TSX listings.
   - Add data-source diagnostics to the API and UI.

6. Package and verify.
   - Run TypeScript checks.
   - Build frontend and bundled server.
   - Rebuild unpacked Windows desktop app.
   - Launch desktop app from `release/win-unpacked`.

## Remaining Work Plan

1. Data diagnostics.
   - Add a visible "why limited" drawer or tooltip with the exact missing source per ticker.
   - Separate "not income-producing" from "data insufficient" in NAV coverage.
   - Add a small source audit table: Yahoo price, Yahoo dividend, statement dividend, holding market value.

2. Market data coverage.
   - Add a persistent ticker alias map for NEO/Cboe/TSX/NYSE/Nasdaq mappings.
   - Let users override a ticker mapping from Settings.
   - Cache successful Yahoo symbols per internal ticker.

3. Import robustness.
   - Move hard-coded local finance folder defaults into Settings/watcher configuration.
   - Add explicit import status for investment statements, not only spending statements.
   - Add parser tests for TD PDF, Wealthsimple CSV, and investment statement dividend CSV rows.

4. Wealthsimple reliability.
   - Resolve the current 401/authorization sync state.
   - Surface per-owner session state for `me` and `spouse`.
   - Add a reconnect flow that does not confuse missing sync with missing local statements.

5. UI QA.
   - Browser/desktop screenshot pass for Home, NAV, Income & Spending, Dividend Windows, and Settings.
   - Fix remaining mojibake/encoding risk in Chinese dictionary strings if it appears outside PowerShell output.
   - Make metric wording clearer: actual vs projected vs planning.

6. Engineering cleanup.
   - Split large `server.ts` import/parsing logic into smaller modules.
   - Add automated tests for idempotent imports and dividend projection.
   - Commit the completed changes in a focused branch.

