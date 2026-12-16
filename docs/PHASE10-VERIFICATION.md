# Al Bazar Phase 10 — Verification report

| Check | Result | Notes |
|---|---|---|
| Production preflight syntax | Passed | `node --check scripts/preflight-production.mjs`. |
| Guarded launcher and PM2 config syntax | Passed | Both passed Node syntax checks. |
| TypeScript / TSX syntax transpilation | Passed (153 files) | Used the globally installed TypeScript 5.8.3 compiler API. This is a syntax pass only, not semantic typechecking with the project dependency graph. |
| Phase 8 migration 13 simulation | Passed | Repaired the helper to extract SQL from the current canonical migration module; policy caps, stock alert job enqueue, SQLite integrity and foreign-key checks passed. |
| Phase 9 migration 15 simulation | Passed | Legacy outbox rows preserved, pending legacy messages suppressed, status guard and SQLite integrity/foreign-key checks passed. |
| Production preflight with initial admin credentials | Passed | Used disposable storage paths and CI-only values. |
| Preflight with existing DB and bootstrap secrets removed | Passed with warning | The preflight defers the authoritative existing-admin check to `seedDatabase()` after migrations. The application-level check is present in source but could not be runtime-executed here. |
| Empty first startup without administrator bootstrap | Correctly rejected | No existing database, no initial administrator credentials, and no setup token. |
| bKash requested-enable switch | Correctly rejected | `PAYMENT_BKASH_ENABLED=true` is blocked until provider-native checkout and settlement are integrated. |
| Upload directory nested under `dist/` | Correctly rejected | Prevents build output cleanup from deleting uploaded files or copying them into static output. |
| OpenAPI JSON | Passed | Parses as valid JSON. |
| package.json / lockfile root metadata | Passed | Dependency versions and Node engine declaration match. |
| Full `npm ci` | Not completed | No npm package cache is present and previous dependency download attempts were blocked by registry DNS (`EAI_AGAIN`). |
| Full `npm run lint` / semantic typecheck | Not completed | Local `node_modules` does not contain project type packages (`@types/node`, `vite/client`). |
| Full `npm test` | Not completed | The project `tsx` runner and native `better-sqlite3` package are not installed. New Phase 10 source-contract tests are included for CI but were not executed here. |
| Client/server production build | Not completed | Vite and esbuild project binaries are not installed. |
| npm dependency audit | Not completed | Requires registry access. GitHub Actions now runs the full audit. |

**Status:** Phase 10's local release baseline and preflight are implemented. This is not a production certification. A green network-enabled CI run and staging operational checks remain mandatory.
