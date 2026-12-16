# Phase 24 release notes — Final production release gate

## Delivered in the source release

- Pinned CI and the documented default runtime to Node.js 26.15.0 LTS and npm 11.21.3.
- Production preflight now rejects outdated Node patch levels and non-LTS release lines. Accepted floors as of 2026-12-16 are Node 22.24.0+, 24.24.0+, and 26.15.0+.
- Moved TypeScript declaration packages and frontend build-only packages into `devDependencies`, keeping them out of a production-only install.
- Added strict npm policy (`engine-strict`, TLS certificate validation, and peer-dependency strictness).
- Added weekly Dependabot update PRs for npm dependencies and GitHub Actions.
- Consolidated all static, repository, migration, security, checkout, worker, operations and smoke contracts into `npm run verify:contracts`.
- Consolidated the complete release pipeline into `npm run verify:release`: contract checks, semantic typecheck, full tests, client/server production builds and high-severity npm audit.
- CI now runs that same release gate after a clean `npm ci --include=dev`, followed by production deployment preflight with isolated CI storage paths.
- Repaired two stale source-contract assertions that still expected the settings SQL and payment-intent insert to live in their pre-repository controller/service locations.
- Added `scripts/runtime-policy.mjs` and direct tests for supported and rejected runtime versions.

## Verification completed in this workspace

- `npm run verify:contracts`: passed in full.
- Phase 24 release contract checks: 16/16.
- Phase 10 runtime/preflight, API contract and Phase 7 integration source tests: 27/27 using Node's built-in type stripping runner for these files.
- Storefront UI source contracts: 11/11.
- Platform control contracts: 12/12.
- Repository, identity, security, checkout and operations contract suites passed through `npm run verify:contracts`.
- Python migration and transaction verifiers all passed through `npm run verify:contracts`.
- TypeScript syntax transpilation: 172 `.ts`/`.tsx` files, zero syntax diagnostics using the globally available TypeScript 5.8.3 compiler API.
- OpenAPI JSON parse and registered-route inventory checks passed.
- Package/lockfile metadata and release workflow contract checks passed.

## Checks blocked in this workspace

The available container runtime is Node.js 22.16.0, which the new production policy correctly rejects. The workspace cannot resolve `registry.npmjs.org`; clean `npm ci` timed out, and offline installation reports that the locked `zod@4.6.7` archive is not cached. Therefore no dependency-complete install could be made.

Consequently, these release gates have **not** passed here:

- Semantic TypeScript `tsc --noEmit` using the locked TypeScript and `@types` packages.
- The full `tsx --test tests/*.test.ts` suite with `better-sqlite3` and `tsx` installed.
- Client and server production bundles.
- `npm audit --audit-level=high` against the current complete dependency graph.
- Native restore drill using a real release backup and private evidence recovery set.
- Browser-based customer/seller/admin E2E, visual, responsive and accessibility testing.
- Real target-host deployment preflight, staging smoke test, performance test and rollback rehearsal.

A diagnostic run of the available Node type-stripping runner completed 57 of 74 discovered tests; 17 could not execute because required packages (`better-sqlite3` or `tsx`) were unavailable, and Node's strip-only mode cannot transform every TypeScript parameter property used by the project. This is not the official full test command and must not be reported as a passing full suite.

## Release decision

**NO-GO — not production-certified.**

The code and release automation are prepared, but the final release gate remains blocked until it passes on a network-enabled Node.js 26.15.0 LTS runner and on the actual staging host. Do not bypass the Node runtime preflight or deploy the current source as a production-certified build.

Wallet gateways remain disabled. SQLite is the only supported runtime database. The local backup implementation does not provide off-site replication or encryption/key management. Automated seller payouts and automated payment-provider refunds are not implemented.

## Required final commands on a network-enabled runner

```bash
nvm install
nvm use
node --version
npm --version
npm ci --include=dev
npm run verify:release
npm prune --omit=dev  # only after verification, if this directory runs production
npm run preflight:production
```

Then deploy to a private staging environment, run the database migration and restore drills, run the browser/E2E and smoke tests, and record the resulting Go/No-Go decision. See `docs/PRODUCTION-DEPLOYMENT-CHECKLIST.md`.
