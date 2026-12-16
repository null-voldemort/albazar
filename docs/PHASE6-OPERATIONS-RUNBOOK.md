# Phase 6 operations runbook

## Persistent directories

Keep the SQLite database, backup directory and uploads directory outside any directory that gets replaced during deployment. Set `DB_PATH`, `BACKUPS_DIR` and `UPLOADS_DIR` accordingly, verify that the Node process can read/write them, and restrict access to the application account. Do not put the SQLite database on NFS, SMB, object storage mounts or a directory shared between different hosts.

## Reverse proxy

Set `TRUST_PROXY_HOPS` to the exact number of trusted reverse proxies in front of Express. The default is one. Incorrect values can allow forged forwarding headers or cause multiple customers to share an incorrect rate-limit identity. Verify the effective client address in a controlled test; logs intentionally do not record the raw address.

## Health probes

- Use `/api/health` for liveness only.
- Use `/api/ready` for a low-cost database reachability probe.
- Run `/api/admin/database/health` manually or as a controlled maintenance check, not every few seconds; it performs full integrity and foreign-key checks.

## Rate-limit operations

Monitor HTTP 429 responses and SQLite lock/busy errors. The limiter stores only HMAC hashes in the database and expires old buckets. All app processes must use the same `JWT_SECRET` and local DB path for shared per-IP counters. A multi-host deployment must replace this with a dedicated shared rate-limit store before rollout.

## Background jobs

Inspect `/api/admin/operations/overview` as the primary administrator. Failed backup jobs should be investigated and retried only after correcting the cause. The database backup handler is idempotent within its scheduled interval bucket. Do not manually change job payloads or status values in SQLite; job identity/payload are protected by a trigger.

## Load testing

Run only against localhost or a staging environment that you control. Start with low request counts and concurrency, then raise them gradually while watching CPU, memory, p95 latency, 5xx responses, 429 responses and database lock errors. Never run the load script against production during customer traffic. This GET-only script does not simulate checkout or write contention.

## Storage and CDN

The shipped adapter writes optimized WebP files locally with exclusive creation and restrictive file permissions. A CDN can be configured to front the `/uploads` path using `ASSET_PUBLIC_BASE_URL`, but it must serve the same uploaded objects. No cloud object storage provider is installed. Do not set `STORAGE_DRIVER` to an unsupported provider; the server will refuse to start.
