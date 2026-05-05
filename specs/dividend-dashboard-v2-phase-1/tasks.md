# Tasks

- [x] Read current source and v2 design document.
- [x] Write Phase 1 spec, plan, and tasks.
- [x] Baseline `npx tsc --noEmit`.
- [x] Add v2 SQLite tables and `transfer_flag`.
- [x] Update spending categorizer and import persistence.
- [x] Add financial analysis engine modules.
- [x] Add BFI, macro, dividend-window, portfolio, spending-detail, and allocation APIs.
- [x] Run `npx tsc --noEmit` after each implementation slice.
- [ ] Smoke-test JSON endpoints with curl. Blocked in WSL by Windows-native `better-sqlite3` binary (`invalid ELF header`); run in Windows/Electron environment.
- [ ] Commit changes. Blocked by read-only `.git` mount in this sandbox (`Unable to create .git/index.lock`).
