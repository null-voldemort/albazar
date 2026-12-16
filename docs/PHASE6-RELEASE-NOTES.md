# Al Bazar — Phase 6 release notes

## Implemented

- Added additive schema migration 11 for hashed SQLite-backed API rate-limit buckets, durable background jobs/attempt records, and composite storefront/order indexes.
- Replaced process-memory-only counters for security-sensitive limiters with atomic HMAC-keyed counters persisted in the configured local SQLite database; kept the high-volume general API limiter process-local to avoid a database write on every public read. Successful admin sign-ins decrement their failed-attempt count after a successful response.
- Added a durable job queue with immediate-transaction claims, idempotency keys, worker leases/heartbeats, bounded retries with exponential backoff, attempt history, and 90-day completed/failed job retention. SQL statements that depend on migration 11 are prepared lazily after migrations, avoiding a clean-start table-order failure.
- Routed scheduled database backups through the job queue, with pending-job checks and deterministic scheduling idempotency keys.
- Added process-local structured request logs, request IDs, status counts, in-flight request count, latency samples/percentiles, process memory metrics, privacy-safe route-template logging for unmatched URLs, a bounded general-limiter key cache, and graceful shutdown that drains the active job before closing SQLite.
- Added public `/api/ready` and primary-administrator-only `/api/admin/operations/overview` endpoints plus an administrator System Operations page.
- Added configurable trusted-proxy hop count, persistent DB/backup/upload directories, and optional HTTPS CDN URL prefix for uploaded images.
- Added a local object-storage adapter contract with collision-safe, exclusive file creation and file sync; no remote object-store driver is shipped.
- Added query-plan review and read-only staging load-test scripts.

## Operational limits

- SQLite-backed rate limits coordinate only processes using the same local SQLite database file. Do not share SQLite over a network filesystem or between multiple hosts/regions.
- Process metrics are local to the individual server process; a monitoring collector is required for cross-process/host aggregation and alerting.
- The background queue currently registers the database-backup maintenance handler only. Do not enqueue payment, notification, email, or courier jobs until those handlers have provider idempotency and reconciliation.
- The included load test is read-only and does not validate concurrent checkout, stock reservation, payments or financial posting.
- The local storage adapter and HTTPS CDN URL prefix do not constitute an S3/cloud object-store implementation. A reviewed provider adapter remains to be added before horizontal media scaling.
- SQLite remains a single-host database. Horizontal application scaling across hosts requires a measured migration to a client/server database and external shared rate-limit/queue services.

## Migration / rollback

Migration 11 is additive. Before deployment:

1. Stop application writes or use the documented consistent backup procedure.
2. Create and verify an off-host backup.
3. Apply migration 11 to a staging copy first.
4. Check `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, and `EXPLAIN QUERY PLAN` output.
5. Start one application instance first and inspect the System Operations page, rate-limit headers and scheduled backup queue.
6. Confirm a scheduled backup completes and passes backup verification.

Rollback should be done by restoring the pre-migration verified database backup and redeploying the previous application package. Do not manually drop migration 11 tables from a live database while application instances are running.
