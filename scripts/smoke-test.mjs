#!/usr/bin/env node
import process from 'node:process';

const rawBaseUrl = process.env.SMOKE_BASE_URL;
if (!rawBaseUrl) {
  console.error('Set SMOKE_BASE_URL to the deployed AlBazar origin, for example https://shop.example.com');
  process.exit(2);
}

let base;
try { base = new URL(rawBaseUrl); }
catch { console.error('SMOKE_BASE_URL must be a valid absolute URL.'); process.exit(2); }
if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash || base.pathname !== '/') {
  console.error('SMOKE_BASE_URL must be an origin-only HTTP(S) URL without credentials, path, query or fragment.');
  process.exit(2);
}
const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
if (base.protocol !== 'https:' && !(base.protocol === 'http:' && isLoopback)) {
  console.error('HTTPS is required except for localhost smoke tests.');
  process.exit(2);
}

const timeoutMs = Math.trunc(Math.max(1000, Math.min(15000, Number(process.env.SMOKE_TIMEOUT_MS) || 5000)));
const checks = [
  {
    name: 'liveness', path: '/api/health', validate(response, body) {
      return response.status === 200 && body?.status === 'ok' && body?.service === 'Al Bazar';
    },
  },
  {
    name: 'readiness', path: '/api/ready', validate(response, body) {
      return response.status === 200 && body?.status === 'ready'
        && body?.checks?.database === 'ready'
        && body?.checks?.schema === 'current'
        && body?.checks?.worker === 'ready'
        && Number.isInteger(body?.migrationVersion)
        && body.migrationVersion === body.expectedMigrationVersion;
    },
  },
  {
    name: 'OpenAPI', path: '/api/openapi.json', validate(response, body) {
      return response.status === 200 && body?.openapi && body?.info?.title && body?.paths && typeof body.paths === 'object';
    },
  },
];

let failed = false;
for (const check of checks) {
  const startedAt = performance.now();
  try {
    const response = await fetch(new URL(check.path, base), {
      method: 'GET',
      redirect: 'error',
      headers: {accept: 'application/json'},
      signal: AbortSignal.timeout(timeoutMs),
    });
    const contentType = response.headers.get('content-type') || '';
    let body = null;
    if (contentType.toLowerCase().includes('application/json')) {
      try { body = await response.json(); } catch { body = null; }
    }
    const valid = check.validate(response, body);
    const elapsedMs = Math.round((performance.now() - startedAt) * 10) / 10;
    if (valid) {
      console.log(`PASS ${check.name}: HTTP ${response.status} (${elapsedMs} ms)`);
    } else {
      failed = true;
      console.error(`FAIL ${check.name}: HTTP ${response.status}, expected a valid ${check.name} response (${elapsedMs} ms)`);
    }
  } catch (error) {
    failed = true;
    const message = error instanceof Error && error.name === 'TimeoutError' ? `timed out after ${timeoutMs} ms` : 'request failed';
    console.error(`FAIL ${check.name}: ${message}`);
  }
}
if (failed) process.exit(1);
console.log(`\nAlBazar smoke tests passed for ${base.origin}.`);
