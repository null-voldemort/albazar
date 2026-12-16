#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const ci = read('.github/workflows/ci.yml');
const dependabot = read('.github/dependabot.yml');
const npmrc = read('.npmrc');
const nvmrc = read('.nvmrc').trim();
const envExample = read('.env.example');
const gitignore = read('.gitignore');

const checks = [
  ['production runtime policy accepts only patched supported LTS lines', () => {
    const policy = read('scripts/runtime-policy.mjs');
    const preflight = read('scripts/preflight-production.mjs');
    assert.match(policy, /22: Object\.freeze\(\[24, 0\]\)/);
    assert.match(policy, /24: Object\.freeze\(\[24, 0\]\)/);
    assert.match(policy, /26: Object\.freeze\(\[15, 0\]\)/);
    assert.match(preflight, /isSupportedProductionNodeVersion\(process\.versions\.node\)/);
  }],
  ['package and lockfile versions agree', () => {
    assert.equal(lock.name, pkg.name);
    assert.equal(lock.version, pkg.version);
    assert.equal(lock.packages[''].name, pkg.name);
    assert.equal(lock.packages[''].version, pkg.version);
  }],
  ['Node runtime is pinned and satisfies package engines', () => {
    assert.equal(nvmrc, '26.15.0');
    assert.match(pkg.engines?.node || '', />=22\.24\.0/);
    assert.equal(pkg.packageManager, 'npm@11.21.3');
  }],
  ['npm enforces runtime and dependency peer constraints', () => {
    assert.match(npmrc, /^engine-strict=true$/m);
    assert.match(npmrc, /^strict-peer-deps=true$/m);
    assert.match(npmrc, /^strict-ssl=true$/m);
  }],
  ['release script includes contracts, lint, tests, builds and audit', () => {
    const release = pkg.scripts['verify:release'] || '';
    for (const part of ['verify:contracts', 'lint', 'test', 'build', 'npm audit --audit-level=high']) {
      assert.ok(release.includes(part), `verify:release must include ${part}`);
    }
  }],
  ['release contract script includes migrations, security, checkout and operations', () => {
    const contracts = pkg.scripts['verify:contracts'] || '';
    for (const part of ['verify:ui', 'verify:platform', 'verify:phase17', 'verify:identity', 'verify:checkout', 'verify:operations', 'verify:smoke', 'verify:phase24']) {
      assert.ok(contracts.includes(part), `verify:contracts must include ${part}`);
    }
    for (const migration of ['verify-phase8-migration.py', 'verify-phase15-migration.py', 'verify-phase16-migration.py', 'verify-phase17-evidence.py']) {
      assert.ok(contracts.includes(migration), `verify:contracts must include ${migration}`);
    }
  }],
  ['build tooling and TypeScript declarations are development-only dependencies', () => {
    for (const name of ['@types/bcrypt','@types/better-sqlite3','@types/compression','@types/cookie-parser','@types/cors','@types/jsonwebtoken','@types/multer','@tailwindcss/vite','@vitejs/plugin-react','vite']) {
      assert.ok(pkg.devDependencies?.[name], `${name} must be in devDependencies`);
      assert.equal(pkg.dependencies?.[name], undefined, `${name} must not be installed in production`);
    }
  }],
  ['CI uses the same full release gate after clean dependency installation', () => {
    assert.match(ci, /node-version-file:\s*\.nvmrc/);
    assert.match(ci, /run:\s*npm ci/);
    assert.match(ci, /run:\s*npm run verify:release/);
    assert.match(ci, /run:\s*npm run preflight:production/);
    assert.match(ci, /permissions:\s*\n\s+contents:\s*read/);
  }],
  ['CI runs production preflight after build and supplies isolated persistent paths', () => {
    const buildAt = ci.indexOf('npm run verify:release');
    const preflightAt = ci.indexOf('npm run preflight:production');
    assert.ok(buildAt >= 0 && preflightAt > buildAt, 'preflight must run after build');
    for (const name of ['DB_PATH', 'BACKUPS_DIR', 'UPLOADS_DIR', 'EVIDENCE_PRIVATE_DIR']) {
      assert.ok(ci.includes(`${name}:`), `CI preflight must isolate ${name}`);
    }
  }],
  ['CI provisions Python before installing native/runtime dependencies', () => {
    const pythonAt = ci.indexOf('actions/setup-python@');
    const installAt = ci.indexOf('run: npm ci');
    assert.ok(pythonAt >= 0 && installAt > pythonAt, 'Python setup must precede npm ci');
  }],
  ['Dependabot schedules npm and GitHub Actions updates', () => {
    assert.match(dependabot, /package-ecosystem: npm[\s\S]*interval: weekly/);
    assert.match(dependabot, /package-ecosystem: github-actions[\s\S]*interval: weekly/);
  }],
  ['release report and operator checklist preserve the explicit NO-GO gate', () => {
    const report = read('docs/PHASE24-VERIFICATION.md');
    const checklist = read('docs/PRODUCTION-DEPLOYMENT-CHECKLIST.md');
    assert.match(report, /NO-GO/);
    assert.match(report, /npm run verify:release/);
    assert.match(checklist, /Run `npm ci --include=dev`/);
    assert.match(checklist, /off-site backup/);
  }],
  ['wallet gateways remain disabled in the production template', () => {
    assert.match(envExample, /^PAYMENT_BKASH_ENABLED=false$/m);
    assert.match(envExample, /^PAYMENT_NAGAD_ENABLED=false$/m);
  }],
  ['bootstrap credentials and application secrets are blank in the template', () => {
    for (const name of ['JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD', 'SETUP_TOKEN', 'PAYMENT_WEBHOOK_SECRET', 'SHIPMENT_WEBHOOK_SECRET']) {
      assert.match(envExample, new RegExp(`^${name}=$`, 'm'), `${name} must be blank in .env.example`);
    }
  }],
  ['runtime data and secrets are excluded from version control', () => {
    for (const item of ['node_modules/', 'data/', 'backups/', 'uploads/', 'private-data/', '*.db', '.env*', '!.env.example']) {
      assert.ok(gitignore.includes(item), `.gitignore must contain ${item}`);
    }
  }],
  ['production launcher always gates server bundle startup', () => {
    const launcher = read('scripts/start-production.cjs');
    assert.ok(launcher.indexOf("import('./preflight-production.mjs')") >= 0);
    assert.ok(launcher.indexOf("import('../dist-server/index.js')") > launcher.indexOf("import('./preflight-production.mjs')"));
  }],
];

let passed = 0;
for (const [name, check] of checks) {
  try { check(); passed += 1; console.log(`PASS ${name}`); }
  catch (error) { console.error(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
console.log(`\n${passed}/${checks.length} Phase 24 release-contract checks passed.`);
if (passed !== checks.length) process.exit(1);
