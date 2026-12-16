import {performance} from 'node:perf_hooks';

const baseUrl = (process.env.LOAD_TEST_BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const boundedInteger = (value, fallback, min, max, name) => {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new Error(`${name} must be an integer from ${min} to ${max}.`);
  return parsed;
};
const concurrency = boundedInteger(process.env.LOAD_TEST_CONCURRENCY, 8, 1, 25, 'LOAD_TEST_CONCURRENCY');
const requests = boundedInteger(process.env.LOAD_TEST_REQUESTS, 200, 1, 2000, 'LOAD_TEST_REQUESTS');
const paths = (process.env.LOAD_TEST_PATHS || '/api/health,/api/ready,/api/store/products?limit=24&page=1')
  .split(',').map((value) => value.trim()).filter(Boolean);
if (!paths.length || paths.some((value) => !value.startsWith('/') || value.startsWith('//'))) {
  throw new Error('LOAD_TEST_PATHS must contain one or more same-origin absolute paths beginning with a single /.');
}
const host = new URL(baseUrl).hostname;
const localHosts = new Set(['127.0.0.1', 'localhost', '::1']);
if (!localHosts.has(host) && process.env.LOAD_TEST_ALLOW_REMOTE !== 'true') {
  throw new Error('Remote load testing is disabled. Set LOAD_TEST_ALLOW_REMOTE=true only for a staging target you own.');
}

const latencies = [];
const statuses = new Map();
const failures = [];
let next = 0;
let completed = 0;
const started = performance.now();

async function worker() {
  while (true) {
    const index = next++;
    if (index >= requests) return;
    const path = paths[index % paths.length];
    const before = performance.now();
    try {
      const response = await fetch(`${baseUrl}${path}`, {signal: AbortSignal.timeout(15000), headers: {'Accept': 'application/json'}});
      await response.arrayBuffer();
      latencies.push(performance.now() - before);
      statuses.set(response.status, (statuses.get(response.status) || 0) + 1);
      if (!response.ok) failures.push(`${response.status} ${path}`);
    } catch (error) {
      failures.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
    completed += 1;
  }
}

await Promise.all(Array.from({length: concurrency}, () => worker()));
const elapsedSeconds = (performance.now() - started) / 1000;
latencies.sort((a, b) => a - b);
const percentile = (p) => latencies.length ? Math.round(latencies[Math.min(latencies.length - 1, Math.ceil(p * latencies.length) - 1)] * 100) / 100 : null;
const summary = {
  target: baseUrl,
  completed,
  requested: requests,
  concurrency,
  durationSeconds: Math.round(elapsedSeconds * 100) / 100,
  requestsPerSecond: Math.round((completed / Math.max(elapsedSeconds, 0.001)) * 100) / 100,
  latencyMs: {p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: latencies.length ? Math.round(latencies.at(-1) * 100) / 100 : null},
  statusCounts: Object.fromEntries([...statuses.entries()].sort((a, b) => a[0] - b[0])),
  failureCount: failures.length,
  firstFailures: failures.slice(0, 10),
  note: 'Read-only HTTP workload only. This does not simulate concurrent checkout, payment, stock reservation or database write pressure.'
};
console.log(JSON.stringify(summary, null, 2));
if (failures.length) process.exitCode = 1;
