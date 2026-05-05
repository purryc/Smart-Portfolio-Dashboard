# Spec: Wealthsimple Dividend Strategy Upgrade

## Goals
- Turn the dividend calendar into a strategy calendar with record date, ex-dividend date, payment date, buy window, sell window, and estimated payout from holdings.
- Support multiple dividend events per ticker instead of one row per ticker.
- Add Wealthsimple Canada integration through a Python bridge that uses `ws-api`.
- Add a unified macro/technical/news analysis panel for portfolio-level daily and weekly review.
- Enhance spending controls with budgets, alerts, year-over-year comparison, recurring savings suggestions, and fixed vs discretionary classification.

## Primary Users
- A Canadian dividend investor using Wealthsimple and local CSV imports.
- Current target portfolio focus: XDIV, XEI, EIT.UN, ECHI, GOOGL.
- Long-term financial target: CAD 8,100 monthly passive dividend income.

## Functional Requirements
- Dividend events must preserve repeated distributions for the same ticker.
- Calendar UI must support month and week views and show buy/sell strategy windows.
- Estimated dividend payout must use current holding share count when available.
- Wealthsimple sync must persist accounts, holdings, activities, dividend activities, historical net worth snapshots, and last sync state.
- First Wealthsimple login must support username/password plus optional TOTP and persist the session outside the repo app data directory.
- Analysis panel must combine six Polymarket macro signals, Yahoo technical indicators, economic news headlines, and portfolio impact recommendations.
- Spending analysis must show category budget status, 80% warnings, over-budget flags, YoY comparison, recurring discretionary savings suggestions, and fixed/discretionary split.

## Non-Goals
- This upgrade does not execute trades.
- This upgrade does not send Wealthsimple credentials to any third-party service other than the local Python bridge calling Wealthsimple.
- This upgrade does not require new npm dependencies.

## Acceptance Criteria
- `npx tsc --noEmit` passes.
- Existing dashboard, dividend CSV import, trade plans, auto import, and spending views still render.
- Existing single-row dividend data migrates without data loss.
- Wealthsimple UI can report missing Python dependency clearly and can sync once `pip install ws-api` is available in WSL.
- New API endpoints return structured JSON even when external market/news APIs are unavailable.
