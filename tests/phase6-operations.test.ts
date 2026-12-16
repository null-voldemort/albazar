import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {readSchemaSources} from './helpers/schemaSource.ts';

const root = process.cwd();
const read = (name: string) => fs.readFileSync(path.join(root, name), 'utf8');

test('Phase 6 operations endpoints and contracts are documented', () => {
  const spec = JSON.parse(read('docs/openapi.json'));
  assert.ok(spec.paths['/api/ready']?.get);
  assert.ok(spec.paths['/api/admin/operations/overview']?.get);
  assert.equal(spec.paths['/api/admin/operations/overview'].get['x-authentication'], 'superadmin');
  for (const schema of ['ReadinessResponse','OperationsOverviewResponse','ProcessOperationsMetrics','BackgroundQueueMetrics','DatabaseOperationsMetrics','BackgroundJobSummary']) {
    assert.ok(spec.components.schemas[schema], `Missing ${schema}`);
  }
  const api = read('docs/API.md');
  assert.ok(api.includes('process-local'));
  assert.ok(api.includes('not a distributed rate-limit service'));
  assert.ok(api.includes('background_jobs'));
});

test('Phase 6 migration creates durable queue, hashed rate-limit state and workload indexes', () => {
  const schema = readSchemaSources();
  for (const token of [
    "id: 11", "name: 'operations_job_queue_shared_rate_limits_and_query_indexes'",
    'CREATE TABLE IF NOT EXISTS api_rate_limits', 'CREATE TABLE IF NOT EXISTS background_jobs',
    'CREATE TABLE IF NOT EXISTS background_job_attempts', 'idx_products_active_newest',
    'idx_products_shop_active_newest', 'idx_orders_user_timeline', 'idx_orders_status_timeline',
  ]) assert.ok(schema.includes(token), `Migration missing ${token}`);
});

test('Rate limiting is database-backed and does not persist clear-text client addresses', () => {
  const source = read('server/src/middleware/rateLimit.ts');
  assert.ok(source.includes('createHmac'));
  assert.ok(source.includes('api_rate_limits'));
  assert.ok(source.includes('ON CONFLICT(bucket_key) DO UPDATE'));
  assert.ok(source.includes('processLocalRateLimit'));
  assert.ok(source.includes('generalApiLimiter = processLocalRateLimit'));
  assert.ok(!source.includes('INSERT INTO api_rate_limits (ip'));
});

test('Scheduled backups are enqueued with deduplication rather than executed by a timer', () => {
  const backup = read('server/src/services/backup.ts');
  const jobs = read('server/src/services/jobs.ts');
  assert.ok(backup.includes('enqueueJob'));
  assert.ok(backup.includes('hasPendingJob'));
  assert.ok(backup.includes('maintenance.database_backup'));
  assert.ok(jobs.includes('lease_expires_at'));
  assert.ok(jobs.includes('max_attempts'));
  assert.ok(jobs.includes('background_job_attempts'));
});

test('Operations metrics route is primary-owner protected and excludes job payloads', () => {
  const routes = read('server/src/routes/adminRoutes.ts');
  const controller = read('server/src/controllers/operationsController.ts');
  assert.ok(routes.includes("router.get('/operations/overview', adminSensitiveLimiter, requireSuperAdmin, getOperationsOverview)"));
  assert.ok(controller.includes('SELECT id, queue_name, job_type, status'));
  assert.ok(!controller.includes('payload_json'));
});


test('Phase 6 database statements are prepared after startup migrations', () => {
  const limiter = read('server/src/middleware/rateLimit.ts');
  const jobs = read('server/src/services/jobs.ts');
  const index = read('server/src/index.ts');
  assert.ok(limiter.includes('function getIncrementBucket()'));
  assert.ok(limiter.includes('return incrementBucket ??= db.prepare'));
  assert.ok(jobs.includes('function getEnqueueStatement()'));
  assert.ok(jobs.includes('return enqueueStatement ??= db.prepare'));
  assert.ok(index.indexOf('await seedDatabase()') < index.indexOf('startJobWorker()'));
});

test('Phase 6 operational telemetry avoids logging unmatched request paths', () => {
  const telemetry = read('server/src/services/observability.ts');
  assert.ok(telemetry.includes(": 'unmatched'"));
  assert.ok(!telemetry.includes(': req.path'));
});
