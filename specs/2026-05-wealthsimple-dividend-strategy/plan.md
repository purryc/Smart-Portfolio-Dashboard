# Plan

## Data Layer
- Replace `dividend_events.ticker UNIQUE` with a multi-event schema and unique identity on ticker/ex-date/payment-date/amount.
- Add portfolio holdings seeded with the user's known allocation targets.
- Add Wealthsimple tables for accounts, activities, dividends, net worth snapshots, and sync state.
- Extend spending categories with `expense_kind` and extend spending analysis output.

## Backend
- Add Wealthsimple Python bridge runner using `child_process.spawn`.
- Add endpoints for Wealthsimple login, sync, summary, and holdings.
- Add Butterfly Analysis endpoint that fetches Polymarket public markets, Yahoo chart data, and RSS headlines with graceful fallbacks.
- Keep all endpoints inside `server.ts`.

## Frontend
- Replace table-only dividend calendar with month/week calendar and strategy window markings.
- Add Wealthsimple tab for login/sync/status/holdings and passive income progress.
- Add Butterfly Analysis tab for macro signals, technical indicators, news, and recommendations.
- Enhance Spending tab with budget alerts, YoY, fixed/discretionary, and savings suggestions.

## Verification
- Run `npx tsc --noEmit` after implementation.
- Manually verify API routes compile and UI states have empty-data fallbacks.
- Commit changes with a focused message.
