# Phase 17 release notes — First repository boundary

## Delivered

- Added a database-neutral, Promise-based `PlatformSettingsRepository` contract.
- Added the active `SqlitePlatformSettingsRepository` adapter.
- Added a repository composition root that explicitly selects SQLite only.
- Routed administrator settings reads and writes through the repository.
- Preserved owner-only settings visibility and mutation checks in the controller.
- Preserved an IMMEDIATE transaction for prior-value reads, setting writes and the corresponding admin audit event.
- Kept no-op settings saves auditable while returning an empty `changedKeys` list.
- Wrapped the now-async Express 4 settings handlers with the route error-propagation helper.
- Centralized the owner-only settings key policy so read and write enforcement cannot drift independently.
- Expanded PostgreSQL readiness reporting to separate the approved SQLite repository adapter from remaining non-adapter coupling.
- Added static contract checks, a runtime adapter test using a fake SQLite connection, and an isolated Python SQLite transaction simulation.
- Added repository boundary documentation and updated the PostgreSQL migration roadmap.
- Added Phase 17 contract, migration and repository checks to the GitHub Actions CI workflow with a pinned Python 3.13 verification runtime.

## Verification performed

- Phase 17 repository contract checks: 9/9 passed.
- SQLite adapter behavior tests: 4/4 passed.
- SQLite transaction simulations: 3/3 passed.
- Phase 15 UI contract checks: 11/11 passed.
- Phase 18 platform contract checks: 12/12 passed.
- Phase 18 runtime-control migration simulation: passed.
- Phase 15, 16 and 17 migration/evidence verification scripts: passed.
- TypeScript/TSX syntax transpilation: 159 client/server source files, 0 syntax errors (85 files in the server source tree).
- PostgreSQL coupling audit: 85 backend source files scanned; 52 migration-declared tables; 494 synchronous prepare calls and 62 synchronous transaction wrappers remain in total. Three prepare calls and one transaction wrapper are inside the new approved adapter; the remaining 491 prepare calls and 61 transaction wrappers remain outside it.

## Not completed / not certified

- The complete TypeScript semantic typecheck could not run because project dependencies and the `node` / `vite/client` type definitions are not installed in this workspace.
- The full application test suite and production client/server builds were not run because `node_modules` is absent.
- No PostgreSQL driver, PostgreSQL migration set, PostgreSQL repository implementation or runtime database switch was added.
- Most controllers and services still use synchronous SQLite directly.

SQLite remains the only supported database engine. This phase is migration groundwork, not a PostgreSQL cutover or production certification.
