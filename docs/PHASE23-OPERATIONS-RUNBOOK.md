# Phase 23 — Production operations runbook

## Health probes

- `GET /api/health` is a liveness probe only. It confirms that the HTTP process is responding.
- `GET /api/ready` is a readiness probe. It checks database reachability, the exact latest registered migration, and the local background-worker heartbeat. Expect HTTP 503 when any required component is unavailable.
- `GET /api/admin/operations/overview` is the owner-only operational dashboard. It includes process metrics, event-loop delay, queue backlog age, expired job leases, worker heartbeats, database file/WAL usage, disk free-space visibility and local backup freshness.
- `GET /api/admin/database/health` runs full SQLite integrity and foreign-key checks. Do not schedule it as a high-frequency probe.

## Staging smoke test

After deploying a candidate to an owned staging environment, run a read-only HTTP smoke test. It checks liveness, readiness (including the exact registered migration and worker), and the deployed OpenAPI document. It refuses plaintext HTTP on non-loopback hosts and never submits customer, payment or order mutations.

```bash
SMOKE_BASE_URL=https://staging.example.com npm run ops:smoke-test
```

For local development only, `http://127.0.0.1` and `http://localhost` are allowed. A readiness failure is a release blocker even when liveness succeeds.

## Worker monitoring

The worker writes a durable heartbeat every 10 seconds. A running heartbeat older than 45 seconds is considered stale. A stale entry indicates that the process may have crashed, lost database access, or stopped scheduling heartbeats; it is not proof of why it stopped.

On graceful shutdown the worker changes to `draining`, completes an already-claimed job, then marks itself `stopped`. On a crash, the last persisted row remains and becomes stale. Job leases expire separately after 180 seconds, allowing another process to reclaim an eligible job. Job handlers must remain idempotent because a process can fail after performing an external side effect but before recording success.

## Backup freshness and recovery

The Operations page reports whether automatic backups are enabled, the configured interval, retention count and age of the latest local backup. This is a freshness/inventory signal, not proof that the file has passed integrity verification. `current` only means a backup file exists and its age is within the configured interval. It does not mean that an off-site copy exists or that a restore was recently rehearsed.

List backup files through the owner-only admin endpoint. Verify a candidate through `POST /api/admin/backups/:filename/verify` before downloading it. A recovery set consists of:

1. The SQLite `.db` snapshot.
2. Its matching `.evidence` manifest directory.
3. The `evidence-objects` content-addressed blob directory when private evidence exists.

Run a restore rehearsal on a controlled host with dependencies installed:

```bash
npm ci
npm run ops:restore-drill -- albazar-YYYY-MM-DD_HH-mm-ss-<pid>-<timestamp>.db
```

The restore drill verifies SQLite integrity, foreign keys, schema-migration history and SHA-256 hashes for evidence blobs. It copies the database into a temporary isolated directory and opens the copy; it never overwrites the live database. This is a data-file restore rehearsal, not a complete application cutover test. Rehearse uploads and environment-secret recovery separately.

Keep at least one backup outside the server's failure domain. The built-in backup system writes to the configured local `BACKUPS_DIR`; it does not provide off-site replication, encryption-at-rest key management or a cloud storage adapter.

## Disk and WAL capacity

Monitor available disk space for both the database and backup volumes. Do not wait for a write failure. Keep database, backups, uploads and private evidence on persistent storage outside deployment build directories. SQLite must remain on a single-host local filesystem; do not place the live database on NFS, SMB or shared object storage.

## Load testing

Run `npm run load:test` only against localhost or an owned staging environment. Remote targets require `LOAD_TEST_ALLOW_REMOTE=true`. Begin with low concurrency. The bundled script is read-only HTTP traffic and does not represent checkout write contention or payment-provider throughput.

## Release gates

A deployable candidate must pass `npm ci`, `npm run lint`, `npm test`, `npm run build`, `npm audit --audit-level=high`, `npm run verify:release`, production preflight, database migration rehearsal, restore drill, and browser-based smoke tests on the target hosting environment. The local operational scripts do not replace staging verification.
