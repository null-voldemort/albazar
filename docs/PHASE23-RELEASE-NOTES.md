# Phase 23 release notes — Production operations

## Delivered

- Durable worker-instance registry (migration 22), 10-second heartbeats, draining/stopped lifecycle and stale-worker diagnostics.
- Readiness endpoint checks database reachability, exact latest registered migration and local worker heartbeat; liveness remains a separate lightweight probe.
- Owner-only operations overview now includes worker fleet, queue age, expired leases, recent failed jobs, backup freshness, database/WAL size, disk availability, process latency and event-loop pressure.
- Backup inventory is explicitly labelled as local/freshness information; it does not imply off-site replication or completed integrity verification.
- Isolated SQLite restore drill verifies integrity, foreign keys, migration history, private evidence manifest and blob hashes, then opens a temporary restored copy without modifying the live database.
- Read-only staging smoke test validates liveness, readiness and OpenAPI, requires HTTPS for non-loopback origins and refuses to run without an explicit target.
- CI now includes checkout and operational verification plus the smoke-test command's local mock-server tests.

## Verification performed in this workspace

- 11/11 dependency-free operations contract checks.
- 5/5 Python SQLite migration and actual worker-heartbeat SQL checks.
- All 11 Python migration/repository/security/identity verification scripts passed.
- Previous UI, platform, identity, security and checkout contract suites passed.
- OpenAPI JSON parsed successfully.
- 172 TypeScript/TSX files passed syntax transpilation with zero syntax diagnostics.
- Restore-drill script passed Node syntax validation.
- Smoke-test command passed healthy, not-ready, missing-target and insecure-remote mock scenarios.
- ZIP integrity checked after packaging.

## Release blockers not verified here

The locked dependency install (`npm ci`) timed out in this environment. Therefore semantic TypeScript typechecking, the full application runtime suite, production client/server bundles, `npm audit`, native `better-sqlite3` restore-drill execution and real browser E2E tests remain unverified here. Run them on the network-enabled CI runner and against the target staging host before any production cutover.

## Operational limitations

- SQLite remains the only supported runtime database and must stay on a single-host local persistent filesystem.
- Built-in backups are local; off-site replication and encryption/key-management remain deployment responsibilities.
- The restore drill tests a database/evidence recovery set, not a complete application cutover; uploads, secrets and host configuration need separate recovery rehearsals.
- bKash and Nagad remain disabled and are not simulated as paid transactions.
