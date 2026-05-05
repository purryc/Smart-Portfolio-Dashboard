# Spec: Dividend Dashboard v2 Phase 1 Backend

## Goals
- Add a backend financial analysis engine for macro signals, ETF Butterfly Effect Index scores, dividend buy windows, portfolio health, and target allocation analysis.
- Extend the SQLite schema with v2 analysis tables and a `spending_transactions.transfer_flag` column.
- Correct spending classification so Wealthsimple and internal savings/investment transfers are flagged separately from expenses.
- Expose Phase 1 REST endpoints as JSON-only backend APIs.

## Functional Requirements
- Macro factors are represented by stable TypeScript identifiers and support probabilities, trends, sources, and raw JSON metadata.
- ETF macro sensitivity coefficients cover the v2 macro matrix and include rationale strings.
- BFI scores use `sum(probability * coefficient) / sum(abs(coefficient)) * 10`, clamped to `[-10, 10]`.
- Dividend windows open three business days before the ex-dividend date and close on the ex-dividend date.
- Portfolio health reports layer summaries, sector concentration flags for Layer 1 above 25%, tax-loss harvesting opportunities, and overall health notes.
- Target allocations can be read and upserted, and rebalance analysis compares current portfolio weights against stored targets.
- Spending detail and reclassification endpoints support focused category review and manual correction.

## Non-Goals
- No React UI components or visual redesign work in Phase 1.
- No trade execution, order placement, or automated allocation changes.
- No new external npm dependencies.

## Acceptance Criteria
- `npx tsc --noEmit` passes.
- Required tables and indexes are created idempotently through the existing DB initialization path.
- Required REST endpoints return valid JSON even when no portfolio or macro data exists.
- Spending import persists `transfer_flag = 1` for Wealthsimple/internal transfers.
