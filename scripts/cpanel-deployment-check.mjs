#!/usr/bin/env node
/**
 * Read-only deployment acceptance checks for the actual Al Bazar storefront and Control sites.
 * No login is attempted and no application data is modified.
 *
 * Required environment:
 *   PUBLIC_URL=https://albazarbd.com
 *   CONTROL_URL=https://control.albazarbd.com
 *   CONTROL_BASIC_USER=... (cPanel Directory Privacy username)
 *   CONTROL_BASIC_PASSWORD=... (cPanel Directory Privacy password)
 */
import process from 'node:process';

const publicRaw = process.env.PUBLIC_URL?.trim() || '';
const controlRaw = process.env.CONTROL_URL?.trim() || '';
const basicUser = process.env.CONTROL_BASIC_USER || '';
const basicPassword = process.env.CONTROL_BASIC_PASSWORD || '';
const timeoutMs = Math.max(2000, Math.min(20000, Number(process.env.DEPLOYMENT_TIMEOUT_MS) || 8000));

function parseOrigin(raw, name) {
  let parsed;
  try { parsed = new URL(raw); } catch { throw new Error(`${name} must be a valid absolute HTTPS origin.`); }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error(`${name} must be an HTTPS origin without credentials, path, query or fragment.`);
  }
  return parsed;
}

if (!publicRaw || !controlRaw) {
  console.error('Set PUBLIC_URL and CONTROL_URL to the two HTTPS origins.');
  process.exit(2);
}
if (!basicUser || !basicPassword) {
  console.error('Set CONTROL_BASIC_USER and CONTROL_BASIC_PASSWORD to verify both blocked and authorized Control access.');
  process.exit(2);
}

let publicOrigin;
let controlOrigin;
try {
  publicOrigin = parseOrigin(publicRaw, 'PUBLIC_URL');
  controlOrigin = parseOrigin(controlRaw, 'CONTROL_URL');
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}
if (publicOrigin.origin === controlOrigin.origin) {
  console.error('The public and Control deployment origins must be different origins.');
  process.exit(2);
}

const failures = [];
function report(name, ok, detail = '') {
  if (ok) console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
  else {
    failures.push(name);
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function request(url, options = {}) {
  return fetch(url, {
    ...options,
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {accept: 'application/json, text/html;q=0.9, */*;q=0.8', ...(options.headers || {})},
  });
}

async function json(response) {
  const type = response.headers.get('content-type') || '';
  if (!type.toLowerCase().includes('application/json')) return null;
  try { return await response.json(); } catch { return null; }
}

async function run() {
  // Public storefront/API liveness and readiness.
  for (const [name, path, predicate] of [
    ['public liveness', '/api/health', (r, b) => r.status === 200 && b?.status === 'ok'],
    ['public readiness', '/api/ready', (r, b) => r.status === 200 && b?.status === 'ready' && b?.checks?.database === 'ready' && b?.checks?.schema === 'current' && b?.checks?.worker === 'ready' && b?.migrationVersion === b?.expectedMigrationVersion],
  ]) {
    try {
      const response = await request(new URL(path, publicOrigin));
      report(name, predicate(response, await json(response)), `HTTP ${response.status}`);
    } catch (error) { report(name, false, error instanceof Error ? error.message : 'request failed'); }
  }

  // The old frontend must be absent, and the public API description must not be exposed.
  for (const path of ['/admin', '/admin/orders']) {
    try {
      const response = await request(new URL(path, publicOrigin));
      report(`legacy ${path} blocked`, response.status === 404, `HTTP ${response.status}`);
    } catch (error) { report(`legacy ${path} blocked`, false, error instanceof Error ? error.message : 'request failed'); }
  }
  try {
    const response = await request(new URL('/api/openapi.json', publicOrigin));
    report('production API schema hidden', response.status === 404, `HTTP ${response.status}`);
  } catch (error) { report('production API schema hidden', false, error instanceof Error ? error.message : 'request failed'); }

  // The admin API must remain mounted but unauthenticated callers must not pass it.
  try {
    const response = await request(new URL('/api/admin/auth/me', publicOrigin));
    report('admin API rejects unauthenticated request', response.status === 401, `HTTP ${response.status}`);
  } catch (error) { report('admin API rejects unauthenticated request', false, error instanceof Error ? error.message : 'request failed'); }

  // Verify cPanel Directory Privacy blocks the public internet, then allows the tester.
  try {
    const blocked = await request(new URL('/', controlOrigin));
    report('Control blocked without hosting password', [401, 403].includes(blocked.status), `HTTP ${blocked.status}`);
  } catch (error) { report('Control blocked without hosting password', false, error instanceof Error ? error.message : 'request failed'); }

  try {
    const authorization = `Basic ${Buffer.from(`${basicUser}:${basicPassword}`).toString('base64')}`;
    const response = await request(new URL('/', controlOrigin), {headers: {authorization}});
    const html = await response.text();
    report('Control opens with hosting password', response.status === 200 && /<title>\s*Al Bazar Control\s*<\/title>/i.test(html), `HTTP ${response.status}`);
    report('Control HTML is not cacheable', /no-store/i.test(response.headers.get('cache-control') || ''), response.headers.get('cache-control') || 'Cache-Control missing');
    report('Control security headers present', response.headers.get('content-security-policy')?.includes("frame-ancestors 'none'") === true && response.headers.get('x-frame-options')?.toUpperCase() === 'DENY', 'CSP and frame protection');
  } catch (error) {
    report('Control opens with hosting password', false, error instanceof Error ? error.message : 'request failed');
  }

  // Exact Control origin is allowed for credentialed admin API requests; unrelated origins are not.
  try {
    const response = await request(new URL('/api/admin/auth/me', publicOrigin), {
      method: 'OPTIONS',
      headers: {
        origin: controlOrigin.origin,
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'x-csrf-token',
      },
    });
    const allowedOrigin = response.headers.get('access-control-allow-origin');
    const credentials = response.headers.get('access-control-allow-credentials');
    report('Control origin receives credentialed admin CORS', allowedOrigin === controlOrigin.origin && credentials === 'true', `HTTP ${response.status}`);
  } catch (error) { report('Control origin receives credentialed admin CORS', false, error instanceof Error ? error.message : 'request failed'); }

  try {
    const response = await request(new URL('/api/admin/auth/me', publicOrigin), {
      method: 'OPTIONS',
      headers: {
        origin: 'https://untrusted.invalid',
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'x-csrf-token',
      },
    });
    report('untrusted origin receives no admin CORS grant', !response.headers.get('access-control-allow-origin'), `HTTP ${response.status}`);
  } catch (error) { report('untrusted origin receives no admin CORS grant', false, error instanceof Error ? error.message : 'request failed'); }

  if (failures.length) {
    console.error(`\nDeployment acceptance failed: ${failures.length} check(s): ${failures.join(', ')}`);
    process.exitCode = 1;
  } else {
    console.log(`\nAll read-only cPanel deployment checks passed for ${publicOrigin.origin} and ${controlOrigin.origin}.`);
  }
}

run().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
