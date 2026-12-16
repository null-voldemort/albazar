# Phase 24 — Final release verification report

Date: 2026-12-16  
Artifact: AlBazar Phase 24 source release  
Decision: **NO-GO — not production-certified**

## Environment observed

- Local Node.js: `v22.16.0` (below the patched runtime floors required by this release policy).
- Local npm: `10.9.2` (the pinned Node.js 26.15.0 baseline supplies npm `11.21.3`).
- The npm registry hostname `registry.npmjs.org` did not resolve from the workspace.
- `npm ci --no-audit --no-fund` timed out; offline installation could not find the cached archive for locked `zod@4.6.7`.
- A partial `node_modules` directory was excluded from the release archive.

## Checks that passed

| Check | Result | Notes |
|---|---:|---|
| `npm run verify:contracts` | PASS | Complete consolidated source-contract and dependency-free migration chain. |
| Phase 24 release contract checks | PASS | 16/16. |
| Targeted Node type-stripping tests | PASS | 27/27 across Phase 10 production, API contract and Phase 7 integration tests. |
| Checkout pricing suite | PASS | 8/8, included in the contract chain. |
| Identity/repository/security/checkout/operations contracts | PASS | Included in `verify:contracts`. |
| Python migration and transaction verifiers | PASS | Included in `verify:contracts`. |
| TypeScript syntax transpilation | PASS | 172 `.ts`/`.tsx` files, zero syntax diagnostics using the globally available TypeScript 5.8.3 compiler API. This is not semantic typechecking. |
| JavaScript syntax | PASS | All `.mjs`, `.cjs` and `.js` files under `scripts/` passed `node --check`. |
| JSON validation | PASS | `package.json`, `package-lock.json` and `docs/openapi.json`. |
| YAML validation | PASS | GitHub Actions CI and Dependabot configuration parsed with PyYAML. |
| Archive integrity | PASS | ZIP integrity check run before delivery. |

## Required checks that did not pass or could not run

| Check | Result | Exact blocker |
|---|---|---|
| `npm run lint` | BLOCKED | `@types/node` and `vite/client` are not installed; TypeScript reports TS2688. |
| `npm test` | BLOCKED | `tsx` is not installed (`tsx: not found`). |
| `npm run build` | BLOCKED | Vite is not installed (`vite: not found`); client/server production bundles were not produced. |
| `npm run preflight:production` | BLOCKED | `dotenv` is not installed; this workspace also runs Node 22.16.0, which the production policy rejects. |
| `npm audit --audit-level=high` | NOT RUN | Registry DNS failure prevented querying the complete current dependency/advisory graph. |
| Full native runtime suite | BLOCKED | Native `better-sqlite3` and `tsx` dependencies are unavailable. |
| Native restore drill | PENDING | No real release backup/evidence recovery set was supplied for a live restore rehearsal. |
| Browser E2E and accessibility | PENDING | No browser-equipped staging deployment or test credentials were supplied. |
| Target-host smoke/performance/rollback | PENDING | Actual production/staging host and operator configuration were not available. |

A separate diagnostic run using Node's built-in type-stripping runner discovered 74 tests: 57 passed and 17 did not execute successfully because dependencies (`better-sqlite3`/`tsx`) were missing or because strip-only mode cannot transform all TypeScript parameter properties used by the project. This is not the official full test command and is not reported as a full-suite pass.

## Required release run on a network-enabled runner

Use Node.js 26.15.0 LTS and npm 11.21.3 (or a newer patched LTS version accepted by `scripts/runtime-policy.mjs`):

```bash
nvm install
nvm use
node --version
npm --version
npm ci --include=dev
npm run verify:release
npm prune --omit=dev  # only after verification, when running from this same directory
npm run preflight:production
```

Then follow `docs/PRODUCTION-DEPLOYMENT-CHECKLIST.md` on a private staging host. Retain the full CI output, npm audit output, migration logs, restore-drill report, browser test results and staging smoke results with the release artifact.

## Explicit limitations

- SQLite is the only supported runtime database. PostgreSQL work remains partial repository/migration groundwork.
- bKash and Nagad remain disabled integration shells; merchant credentials and provider-native checkout/callback/refund/reconciliation flows are not present.
- Local backup files do not provide off-site replication or encryption/key management.
- Automated seller payouts and automated provider refunds are not implemented.
- The financial ledger assumes two-decimal currency precision.

## Decision

**NO-GO — do not accept live customer orders from this artifact as a production-certified release.** The source-level contracts are prepared, but the semantic typecheck, full runtime suite, production bundles, current dependency audit, native restore and actual staging checks remain unverified. Reassess only after every required gate above has passed on the target runtime and staging host.
