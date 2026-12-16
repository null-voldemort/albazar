import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runSmoke(baseUrl, overrides = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/smoke-test.mjs'], {
      cwd: root,
      env: {...process.env, ...overrides, SMOKE_BASE_URL: baseUrl},
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => resolve({code, stdout, stderr}));
  });
}

async function withServer(handler, test) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try { await test(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

await withServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/api/health') return res.end(JSON.stringify({status: 'ok', service: 'Al Bazar'}));
  if (req.url === '/api/ready') return res.end(JSON.stringify({status: 'ready', checks: {database: 'ready', schema: 'current', worker: 'ready'}, migrationVersion: 22, expectedMigrationVersion: 22}));
  if (req.url === '/api/openapi.json') return res.end(JSON.stringify({openapi: '3.1.0', info: {title: 'AlBazar API'}, paths: {}}));
  res.statusCode = 404;
  res.end(JSON.stringify({error: 'not found'}));
}, async (baseUrl) => {
  const result = await runSmoke(baseUrl);
  assert.equal(result.code, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /PASS liveness/);
  assert.match(result.stdout, /PASS readiness/);
  assert.match(result.stdout, /PASS OpenAPI/);
  console.log('PASS smoke command accepts a healthy local deployment');
});

await withServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/api/health') return res.end(JSON.stringify({status: 'ok', service: 'Al Bazar'}));
  if (req.url === '/api/ready') { res.statusCode = 503; return res.end(JSON.stringify({status: 'not_ready', checks: {database: 'ready', schema: 'outdated', worker: 'ready'}, migrationVersion: 21, expectedMigrationVersion: 22})); }
  if (req.url === '/api/openapi.json') return res.end(JSON.stringify({openapi: '3.1.0', info: {title: 'AlBazar API'}, paths: {}}));
  res.statusCode = 404; res.end('{}');
}, async (baseUrl) => {
  const result = await runSmoke(baseUrl);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /FAIL readiness/);
  console.log('PASS smoke command rejects a deployment that is not ready');
});

const insecureRemote = await runSmoke('http://example.com');
assert.equal(insecureRemote.code, 2);
assert.match(insecureRemote.stderr, /HTTPS is required/);
console.log('PASS smoke command refuses non-HTTPS remote origins');

const missingOrigin = await runSmoke('');
assert.equal(missingOrigin.code, 2);
assert.match(missingOrigin.stderr, /Set SMOKE_BASE_URL/);
console.log('PASS smoke command refuses to run without an explicit target');
