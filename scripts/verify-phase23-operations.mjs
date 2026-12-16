import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8');
const migration = read('server/src/db/migrations/22_worker_heartbeats_and_operations_readiness.ts');
const migrationIndex = read('server/src/db/migrations/index.ts');
const jobs = read('server/src/services/jobs.ts');
const backup = read('server/src/services/backup.ts');
const observability = read('server/src/services/observability.ts');
const operationsController = read('server/src/controllers/operationsController.ts');
const adminRoutes = read('server/src/routes/adminRoutes.ts');
const operationsPage = read('client/src/pages/admin/AdminOperationsPage.tsx');
const server = read('server/src/index.ts');
const packageJson = JSON.parse(read('package.json'));
const workflow = read('.github/workflows/ci.yml');
const restoreDrill = read('scripts/restore-drill.cjs');
const smokeTest = read('scripts/smoke-test.mjs');
const smokeVerifier = read('scripts/verify-phase23-smoke.mjs');
const runbook = read('docs/PHASE23-OPERATIONS-RUNBOOK.md');

const checks = [
  ['migration 22 registers durable worker presence after migration 21', () => {
    assert.match(migration, /id:\s*22/);
    assert.match(migrationIndex, /m21,\s*\n\s*m22,\s*\n\];/);
    assert.match(migration, /CREATE TABLE IF NOT EXISTS background_worker_instances/);
    assert.match(migration, /state IN \('running','draining','stopped'\)/);
    assert.match(migration, /trg_worker_identity_immutable/);
  }],
  ['workers persist heartbeats and expose stale-worker diagnostics', () => {
    assert.match(jobs, /persistWorkerHeartbeat/);
    assert.match(jobs, /setInterval\(\(\) => \{[\s\S]*?persistWorkerHeartbeat\(workerState\)/);
    assert.match(jobs, /getWorkerFleetSummary/);
    assert.match(jobs, /WORKER_STALE_AFTER_SECONDS = 45/);
    assert.match(jobs, /Bearer \[redacted\]/);
    assert.match(jobs, /\[email\]/);
    assert.match(jobs, /workerState = 'draining'/);
    assert.match(jobs, /workerState = 'stopped'/);
    assert.match(jobs, /heartbeat_at < datetime\('now', '-30 days'\)/);
  }],
  ['job queue reports backlog age, expired leases and recent failures', () => {
    assert.match(jobs, /oldestQueuedAgeSeconds/);
    assert.match(jobs, /expiredLeases/);
    assert.match(jobs, /failedLast24Hours/);
  }],
  ['readiness requires database, latest migration and local worker heartbeat', () => {
    assert.match(server, /MIGRATIONS\[MIGRATIONS\.length - 1\]/);
    assert.match(server, /getLocalWorkerHealth/);
    assert.match(server, /workerReady/);
    assert.match(server, /schemaReady/);
    assert.match(server, /res\.status\(ready \? 200 : 503\)/);
  }],
  ['operations overview exposes worker fleet, backup freshness and disk diagnostics', () => {
    assert.match(operationsController, /getWorkerFleetSummary/);
    assert.match(operationsController, /getBackupOperationalStatus/);
    assert.match(operationsController, /statfsSync/);
    assert.match(adminRoutes, /\/operations\/overview', adminSensitiveLimiter, requireSuperAdmin, getOperationsOverview/);
    assert.match(backup, /getBackupOperationalStatus/);
  }],
  ['backup freshness explicitly distinguishes local storage from off-site replication', () => {
    assert.match(backup, /Local backup directory only/);
    assert.match(backup, /'disabled' \| 'missing' \| 'current' \| 'overdue'/);
    assert.match(backup, /intervalHours/);
    assert.match(backup, /inventoryAvailable/);
    assert.match(backup, /inventoryError = 'The configured backup directory is unavailable/);
    assert.match(backup, /'overdue' \| 'unavailable'/);
  }],
  ['process observability includes event-loop delay and utilization', () => {
    assert.match(observability, /monitorEventLoopDelay/);
    assert.match(observability, /eventLoopDelay\.percentile\(95\)/);
    assert.match(observability, /eventLoopUtilization/);
  }],
  ['admin operations UI renders worker health, backup freshness and runtime pressure', () => {
    assert.match(operationsPage, /Worker health/);
    assert.match(operationsPage, /Backup freshness/);
    assert.match(operationsPage, /Worker instances/);
    assert.match(operationsPage, /Event-loop P95/);
    assert.match(operationsPage, /Expired leases/);
    assert.match(operationsPage, /inventoryError/);
    assert.match(operationsPage, /oldestDueAt \?/);
  }],
  ['restore drill verifies an isolated copy and never targets the live database', () => {
    assert.match(restoreDrill, /mkdtempSync/);
    assert.match(restoreDrill, /integrity_check/);
    assert.match(restoreDrill, /foreign_key_check/);
    assert.match(restoreDrill, /Evidence blob checksum mismatch/);
    assert.match(restoreDrill, /The live database was not touched/);
  }],
  ['release and CI workflows include operational verification', () => {
    assert.match(packageJson.scripts['verify:operations'], /verify-phase23-operations/);
    assert.match(packageJson.scripts['ops:restore-drill'], /restore-drill/);
    assert.match(packageJson.scripts['verify:release'], /verify:contracts/);
    assert.match(packageJson.scripts['verify:contracts'], /verify:operations/);
    assert.match(packageJson.scripts['ops:smoke-test'], /smoke-test/);
    assert.match(smokeTest, /\/api\/health/);
    assert.match(smokeTest, /\/api\/ready/);
    assert.match(smokeTest, /\/api\/openapi\.json/);
    assert.match(smokeTest, /HTTPS is required/);
    assert.match(smokeVerifier, /rejects a deployment that is not ready/);
    assert.match(smokeVerifier, /refuses non-HTTPS remote origins/);
    assert.match(workflow, /npm run verify:release/);
    assert.match(workflow, /npm run preflight:production/);
  }],
  ['runbook documents readiness, restore rehearsal and failure response', () => {
    assert.match(runbook, /\/api\/ready/);
    assert.match(runbook, /restore-drill/);
    assert.match(runbook, /heartbeat older than 45 seconds/);
    assert.match(runbook, /off-site/);
  }],
];

let passed = 0;
for (const [name, run] of checks) {
  try { run(); passed += 1; console.log(`PASS ${name}`); }
  catch (error) { console.error(`FAIL ${name}\n${error instanceof Error ? error.stack : error}`); process.exitCode = 1; }
}
console.log(`\n${passed}/${checks.length} Phase 23 operations contracts passed.`);
