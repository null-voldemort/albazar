import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('production release runtime is pinned consistently in package and lockfile', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.engines.node, '>=22.24.0');
  assert.equal(lock.packages[''].engines.node, pkg.engines.node);
  assert.equal(read('.nvmrc').trim(), '26.15.0');
});

test('all supplied production launch paths execute the preflight before loading the server bundle', () => {
  const launcher = read('scripts/start-production.cjs');
  assert.ok(launcher.indexOf("import('./preflight-production.mjs')") >= 0);
  assert.ok(launcher.indexOf("import('../dist-server/index.js')") > launcher.indexOf("import('./preflight-production.mjs')"));
  const packageJson = JSON.parse(read('package.json'));
  assert.equal(packageJson.scripts.start, 'node scripts/start-production.cjs');
  const ecosystem = read('ecosystem.config.cjs');
  assert.ok(ecosystem.includes("script: 'scripts/start-production.cjs'"));
  assert.ok(ecosystem.includes('instances: 1'));
});

test('production bootstrap remains closed without an existing admin or valid setup token', () => {
  const seed = read('server/src/db/seed.ts');
  assert.ok(seed.includes("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'"));
  assert.ok(seed.includes('config.setupToken.length < 32'));
  assert.ok(seed.includes('No primary administrator exists.'));
  const config = read('server/src/config.ts');
  assert.ok(config.includes('rawJwtSecret.length < 32'));
  assert.ok(!config.includes('SETUP_TOKEN must be at least 32 characters when initial admin credentials are not configured'));
});

test('production preflight rejects unintegrated wallet enablement and unsafe storage paths', () => {
  const preflight = read('scripts/preflight-production.mjs');
  assert.ok(preflight.includes('PAYMENT_${gateway}_ENABLED cannot be true'));
  assert.ok(preflight.includes('22.24.0+, 24.24.0+, or 26.15.0+'));
  assert.ok(preflight.includes('UPLOADS_DIR must be outside dist/, public/ and src/assets/'));
  assert.ok(preflight.includes('DB_PATH must not be stored inside BACKUPS_DIR'));
  assert.ok(preflight.includes("cookieSecure === 'false'"));
});


test('production runtime policy rejects outdated and non-LTS Node releases', async () => {
  const {isSupportedProductionNodeVersion} = await import('../scripts/runtime-policy.mjs');
  for (const version of ['22.24.0', '22.24.9', '24.24.0', '24.99.0', '26.15.0', '26.16.0']) {
    assert.equal(isSupportedProductionNodeVersion(version), true, `${version} should be accepted`);
  }
  for (const version of ['22.16.0', '22.23.9', '24.23.9', '26.14.9', '20.20.2', '25.9.0', '27.0.0', 'v26.15.0', 'invalid']) {
    assert.equal(isSupportedProductionNodeVersion(version), false, `${version} should be rejected`);
  }
});
