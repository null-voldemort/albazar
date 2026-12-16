# Al Bazar — Phase 6 verification record

## Static checks performed in the build workspace

- OpenAPI JSON parsed successfully after adding readiness and operational overview contracts.
- All new source modules and API paths were inspected for alignment.
- `node --experimental-strip-types --test tests/phase6-operations.test.ts tests/api-contract.test.ts`: 16/16 selected contract tests passed.
- The full test discovery run executed 18 test files/cases: 16 passed; the database-dependent `core.test.ts` and `trust-safety.test.ts` could not load because `better-sqlite3` is not installed in this workspace. These are dependency-blocked, not passing.
- TypeScript transpilation syntax check: 112 `.ts`/`.tsx` files, zero syntax diagnostics.
- `tsc --noEmit` is blocked before project type analysis because `@types/node` and `vite/client` definitions are not installed.
- Python SQLite simulation executed migration 11, passed `integrity_check` and `foreign_key_check`, confirmed the five added query indexes are selected, verified atomic rate-limit increment, blocked job-payload mutation, and confirmed job-attempt retention cleanup cascades.
- The read-only load test defaults to localhost, validates bounded integer settings and same-origin paths, limits concurrency and request count, treats non-2xx responses as failures, and refuses remote targets unless `LOAD_TEST_ALLOW_REMOTE=true` is explicitly set.
- The query-plan script opens the configured database read-only and inspects representative catalogue and customer-order queries.

## Not verified in this workspace

The ZIP did not contain `node_modules` or a committed lockfile. Do not represent these checks as passed until dependencies are installed in a network-enabled environment:

- Full `npm run lint` TypeScript typecheck.
- `npm test` including the new Phase 6 static contracts.
- `npm run build`.
- Runtime test of concurrent worker lease/retry behavior using `better-sqlite3` in Node.
- Authenticated operations endpoint browser verification.
- Staging concurrency/load testing with representative catalogue, order and financial data.
- Dependency audit and reproducible lockfile generation.

## Run locally

```bash
npm install
npm run lint
npm test
npm run build
```

Generate and review the package lockfile in a controlled network-enabled environment, then commit it and use `npm ci` in repeatable CI/release builds.

After migration 11 on a staging database:

```bash
npm run query:plans
npm run load:test
```

For a staging target only, set `LOAD_TEST_BASE_URL`, `LOAD_TEST_ALLOW_REMOTE=true`, and conservative `LOAD_TEST_REQUESTS` / `LOAD_TEST_CONCURRENCY` values. The included load test only performs GET requests to liveness, readiness and public product listing paths. It does not test transaction write pressure.
