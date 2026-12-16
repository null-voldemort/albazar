# Al Bazar Phase 10 — Production release baseline

## Delivered

- Added a fail-closed production startup preflight and wired it into `npm start`, `npm run preview`, the direct production launcher, and the supplied PM2 ecosystem configuration.
- The preflight checks Node.js 22.14+, production JWT/bootstrap secrets, secure-cookie policy, exact HTTPS CORS origins, trusted-proxy configuration, paired notification credentials, webhook secret minimums, disabled bKash/Nagad switches, writable persistent directories, private database/backup path placement and required client/server build artifacts.
- Added a root `engines.node` declaration and `.nvmrc` pin to Node.js 22.16.0. CI uses that exact runtime baseline.
- Added `npm run verify:release` for semantic typechecking, full tests, client/server builds and a full dependency audit.
- Updated CI with read-only repository permissions, workflow concurrency cancellation, the full dependency audit and a production preflight using isolated CI-only secrets and temporary data paths.
- Updated deployment instructions to use `npm ci`, the release verification command and the mandatory startup preflight. The PM2 profile remains a single SQLite writer and allows a 30-second graceful shutdown window for an active background job.
- Repaired the Phase 8 migration simulation utility so it extracts migration 13 from the current canonical migration module rather than the obsolete inline `schema.ts` layout.

## Safety behavior

- The preflight never prints secret values.
- Production startup refuses to run with a weak/missing JWT secret, insecure cookies, invalid CORS entries, partial notification credentials, short configured webhook secrets, unwritable storage, public database/backup locations, missing build outputs or a requested bKash/Nagad enable switch. Before the first administrator exists, a bootstrap credential or token is mandatory; after an administrator exists, bootstrap secrets can be removed safely. The database seed guard enforces this after migrations.
- bKash and Nagad stay disabled. This phase does not implement provider-native checkout or payment settlement.
- The preflight creates missing configured storage directories and performs a temporary write/delete test. When no bootstrap secret is configured, it requires an existing database and defers the authoritative administrator check to the database seed guard. It rejects live database and backup paths inside public/static asset locations, rejects an upload directory nested inside build/static assets, and requires the currently supported `local` storage driver. It does not open or migrate the database and does not call any external services.

## Verification status in this environment

- Preflight and PM2 launcher syntax: passed with `node --check`.
- Phase 8 migration 13 simulation: passed after repairing its source extraction path.
- Phase 15 migration 15 simulation: passed.
- Positive production-preflight simulation: passed with disposable directories and CI-only secrets.
- Fail-closed simulation: correctly refused startup when `PAYMENT_BKASH_ENABLED=true`.
- Full `npm ci`, TypeScript checking, complete runtime tests, production build and dependency audit: still require a network-enabled dependency-complete environment. The previous run was blocked by npm registry DNS (`EAI_AGAIN`).
- The GitHub Actions workflow now executes these release gates on a network-enabled runner. A green CI run is required before claiming production readiness.

## Remaining production gates

- Run the full CI workflow and resolve all compile/test/build/audit failures.
- Complete staging browser journeys for customer, seller and admin workflows.
- Complete database-backed concurrency and financial reconciliation tests.
- Perform a verified backup restore drill and a rollback drill on the actual hosting platform.
- Complete native bKash/Nagad adapters only after merchant sandbox specifications and credentials are available.
