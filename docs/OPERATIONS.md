# Operations and release guide

This document covers the runtime, storage, background jobs, health checks, backups, recovery and release gates for Al Bazar.

## Runtime and deployment shape

- Use the pinned Node.js version in `.nvmrc` for development and CI. Production accepts only the patched LTS floors enforced by `scripts/runtime-policy.mjs`.
- Run one application instance. SQLite is a single-host, local-filesystem database; do not put the live database on NFS, SMB, object-storage mounts or a multi-host shared volume.
- Keep `DB_PATH`, `BACKUPS_DIR`, `UPLOADS_DIR` and `EVIDENCE_PRIVATE_DIR` persistent and outside the public document root and replaceable build directories.
- Restrict the database, backup and evidence directories to the application account. Do not expose `.env`, database files, backups or evidence files through the static site.
- Set `TRUST_PROXY_HOPS` to the exact number of trusted reverse proxies. An incorrect value can distort client IPs, cookie security and rate-limit identity. Do not trust forwarded headers from arbitrary clients.
- Keep `STORAGE_DRIVER=local` unless a reviewed object-storage adapter is actually installed. `ASSET_PUBLIC_BASE_URL` may prefix image URLs only when the CDN serves the same `/uploads` objects.

## Health checks

- `GET /api/health` is a liveness check. It confirms that the HTTP process responds.
- `GET /api/ready` checks database access, the exact latest registered migration and the local background-worker heartbeat. A failed check returns HTTP 503.
- `GET /api/admin/operations/overview` is the owner-only operations view. It reports worker heartbeats, queue state, database/storage diagnostics, backup freshness and runtime pressure.
- `GET /api/admin/database/health` performs full SQLite integrity and foreign-key checks. Run it as a controlled maintenance check, not as a frequent high-rate probe.

## Rate limits

Sensitive API rate-limit buckets are stored in SQLite using HMAC-derived client keys; raw IP addresses are not used as the bucket key. The general API limiter is process-local. Multiple processes that share persistent limits must use the same `JWT_SECRET` and database file. A multi-host deployment requires a dedicated shared rate-limit store before rollout.

Monitor HTTP 429 responses, SQLite busy/lock errors, disk space, database size, process memory, event-loop delay and API error rates. Do not raise rate limits to mask capacity or abusive traffic.

## Background jobs

The SQLite-backed worker processes scheduled backups, notification delivery, marketplace product-alert scans and trust-evidence retention. Its durable heartbeat is refreshed every 10 seconds; a running heartbeat older than 45 seconds is stale. Job leases are separate from worker heartbeats, and handlers must be idempotent because a process can fail after an external side effect but before recording success.

Inspect the owner-only operations view when jobs fail. Correct the underlying cause before retrying a failed job. Do not edit job payloads, lease data or status values directly in SQLite.

## Backups and restore

The built-in backup service uses SQLite's online backup API and verifies the snapshot with `PRAGMA integrity_check` and `PRAGMA foreign_key_check` before making it available. The backup scheduler stores local snapshots only; it is not off-site replication, encryption-key management or a complete disaster-recovery service.

A recovery set can include:

1. The SQLite `.db` snapshot.
2. Its matching `.evidence` manifest directory.
3. The `evidence-objects` content-addressed blob directory when private evidence files exist.
4. The private environment values required to decrypt administrator MFA secrets and validate sessions, including the stable `ADMIN_MFA_ENCRYPTION_KEY` and `JWT_SECRET`.

Keep at least one encrypted backup outside the server's failure domain. Store secrets separately from the database backup and retain the MFA encryption key securely; losing or changing it makes existing authenticator secrets unreadable.

Before a release that changes the schema, create and verify a fresh backup. Do not delete a live database, WAL or shared-memory file while the application is running. Rehearse restores into a separate directory; never overwrite the live database during a restore test.

Run a restore rehearsal with dependencies installed:

```bash
npm run ops:restore-drill -- <backup-file>
```

The restore drill checks SQLite integrity, foreign keys, migration history and evidence blob hashes, then opens an isolated copy. It does not test a complete host cutover, secret recovery or off-site backup availability; rehearse those separately.

## Smoke tests and load tests

The read-only smoke test checks liveness, readiness and the public deployment contract. It refuses plaintext HTTP for remote targets and does not create orders or modify customer records.

```bash
SMOKE_BASE_URL=https://your-marketplace-domain.example node dev/tools/smoke-test.mjs
```

(`dev/` is the local-only tooling folder; it is not committed or deployed, so run this from your own computer.)

Run `node dev/tools/load-test.mjs` only against localhost or a system you control. The bundled load test is read-only HTTP traffic; it does not simulate checkout write contention, payment throughput or real customer journeys. Remote targets require the explicit `LOAD_TEST_ALLOW_REMOTE=true` override. Start with low concurrency and monitor server and database behavior.

## Database support boundary

SQLite is the only supported production database engine. PostgreSQL work is preparation only, not PostgreSQL runtime support. Do not configure a `DATABASE_URL` and expect the current backend to use it. The current application relies on synchronous `db.prepare()` calls, SQLite-specific SQL, triggers, pragmas, WAL and the SQLite backup API. A future database migration requires a complete repository/service refactor, separate schema migrations, transaction-invariant tests and a rehearsed data reconciliation process.

Until these gates are met, SQLite remains the only supported production database engine. The current repository boundary is incremental: the platform settings repository, identity repository and checkout repository expose asynchronous contracts, but the active adapter remains SQLite and many controllers/services still use SQLite directly. The platform-settings adapter commits a settings change and its audit record in one immediate transaction; the checkout adapter commits stock, coupon, order and idempotency writes in one immediate transaction.

## Release gates

Run `npm ci --include=dev` from a clean checkout on the supported Node.js version, then run the verification commands below:

```bash
npm ci --include=dev
npm run lint
npm run build
npm run preflight:production
```

`npm run lint` and `npm run build` perform semantic TypeScript checking and the storefront, Control and backend production builds. Run `npm audit --audit-level=high` for the dependency audit, and `node dev/run-all.mjs` on your own computer for the local test suite. Production preflight additionally requires real secrets, valid paths, exact origins, the production database/admin bootstrap condition and compiled assets.

A passing local release gate is necessary but not sufficient. Before a real production launch, verify native modules on the target host, perform the read-only deployment checks, test the complete customer/seller/owner journeys in the demo deployment, confirm Control is separately protected, and complete a restore rehearsal. Keep real payments disabled until the corresponding provider-native checkout and settlement integration has passed merchant sandbox and end-to-end verification.

**Release status rule:** treat a release as **NO-GO** until the clean install, typecheck, automated tests, production builds, dependency audit, target-host runtime checks, browser journeys and restore rehearsal have all passed. Keep an encrypted off-site backup and verify that it can be restored before relying on the service for real transactions.
