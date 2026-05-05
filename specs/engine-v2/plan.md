# Engine V2 Phase 1 Plan

## Implementation Steps

1. Read the Engine V2 design document and current engine type/style references.
2. Create Spec Kit artifacts under `specs/engine-v2/`.
3. Add core V2 type modules.
4. Add factor operators, parser, registry, and built-in library.
5. Add data processors, SQLite storage, and `DataHandler`.
6. Add migration DDL for V2 tables.
7. Verify TypeScript with `npx tsc --noEmit`.
8. Verify direct type import with `npx tsx -e "import { Slice } from \"./src/engine/v2/core/slice.ts\"; console.log(\"types ok\")"`.
9. Commit with the requested message.

## Constraints

- Do not edit existing files in `src/engine/`, `src/`, or `server.ts`.
- Keep implementation independent from the current BFI/macro matrix runtime.
- Prefer small, explicit TypeScript modules that can be used by Phase 2 adapters.

## Validation

The Phase 1 skeleton is considered complete when all requested modules exist, the project type-checks, direct `.ts` imports work under the existing tsconfig, and the changes are committed.
