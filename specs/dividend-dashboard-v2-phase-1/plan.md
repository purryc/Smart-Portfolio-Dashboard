# Plan

## Data Layer
- Extend `initializeDb()` with the five v2 tables and add `transfer_flag` through the existing `ensureColumn` helper.
- Add typed DB helpers for macro signals, BFI scores, dividend windows, target allocations, category detail, reclassification, and rebalance reads.
- Keep migrations idempotent because this app initializes a local SQLite file on startup.

## Engine
- Add `src/engine/types.ts` for shared contracts.
- Add `src/engine/macro-matrix.ts` with macro factors, ETF coefficients, rationales, ticker lookup, and defaults.
- Add `src/engine/bfi-calculator.ts` for score computation and persistence-ready payloads.
- Add `src/engine/dividend-window.ts` for business-day window calculation and status derivation.
- Add `src/engine/portfolio-health.ts` for layers, sector concentration, TLH, and rebalance support.

## API
- Wire endpoints directly in `server.ts`, matching the current app structure.
- Keep endpoint responses structured and empty-state friendly.
- Use existing Polymarket/Yahoo helper patterns where practical, while persisting v2 macro/BFI/dividend data locally.

## Verification
- Run `npx tsc --noEmit` after documentation, DB edits, engine module edits, and route wiring.
- Start the local server and curl representative Phase 1 endpoints.
- Commit the completed backend changes with a focused message.
