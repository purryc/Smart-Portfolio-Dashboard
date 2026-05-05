# Engine V2 Phase 2 Plan

## Implementation Steps

1. Preserve Phase 1 V2 core, factor, and data files.
2. Add alpha models: legacy matrix wrapper, macro regression, and momentum.
3. Add portfolio construction models: insight weighted, layered budget, and composite.
4. Add layered risk manager and risk rules for max position, sector cap, layer budget, volatility target, drawdown, and TLH.
5. Add target rebalance execution and legacy adapters for BFI, allocation, and TLH.
6. Add covered-call NAV analyzer backed by Yahoo price/dividend history and `cc_nav_analysis`.
7. Add `/api/v2/*` routes and keep V1 routes unchanged.
8. Add V2 preview toggle and covered-call NAV UI panel.
9. Verify with `npx tsc --noEmit` and import smoke tests where the local sandbox permits.
10. Commit with the requested message.

## Constraints

- Do not modify existing V2 Phase 1 core, factor, or data contracts.
- Keep V1 engine behavior available and default the V2 UI preview off.
- Use `.ts` extensions on new TypeScript imports.
- Prefer additive modules under `src/engine/v2/`.

## Validation

Phase 2 is considered complete when the requested V2 modules exist, the covered-call NAV analyzer can be reached through `/api/v2/cc-nav`, V2 BFI/allocation routes return legacy-compatible shapes, the React preview toggle switches those data sources, TypeScript passes, and the changes are committed.
