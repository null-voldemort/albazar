import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8');
const contract = read('server/src/repositories/platformSettingsRepository.ts');
const adapter = read('server/src/db/sqlite/platformSettingsRepository.ts');
const composition = read('server/src/repositories/index.ts');
const controller = read('server/src/controllers/adminCatalogController.ts');
const routes = read('server/src/routes/adminRoutes.ts');
const audit = read('scripts/audit-postgresql-readiness.mjs');
const roadmap = read('docs/POSTGRESQL-MIGRATION-ROADMAP.md');
const packageJson = JSON.parse(read('package.json'));

const checks = [
  ['platform settings repository exposes Promise-based methods', () => {
    assert.match(contract, /listAll\(\): Promise<PlatformSetting\[\]>/);
    assert.match(contract, /updateMany\([\s\S]*\): Promise<string\[\]>/);
    const declarations = contract.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(declarations, /better-sqlite3|sqlite|\bSELECT\b|\bINSERT\b|\bUPDATE\b/i);
  }],
  ['SQLite implementation is the only registered adapter', () => {
    assert.match(adapter, /implements PlatformSettingsRepository/);
    assert.match(composition, /new SqlitePlatformSettingsRepository\(db\)/);
    assert.match(composition, /SQLite remains the only supported database adapter/);
    assert.doesNotMatch(composition, /DATABASE_URL|postgres/i);
  }],
  ['settings update and audit share an immediate transaction', () => {
    assert.match(adapter, /this\.database\.transaction\(\(\) =>/);
    assert.match(adapter, /transaction\.immediate\(\)/);
    assert.match(adapter, /INSERT INTO admin_logs/);
    assert.match(adapter, /INSERT INTO settings/);
    assert.ok(adapter.indexOf('insertAudit.run(') > adapter.indexOf('const transaction = this.database.transaction'));
  }],
  ['settings controller delegates database operations to repository', () => {
    assert.match(controller, /await platformSettingsRepository\.listAll\(\)/);
    assert.match(controller, /await platformSettingsRepository\.updateMany\(body/);
    assert.doesNotMatch(controller.slice(controller.indexOf('// --- SETTINGS ---'), controller.indexOf('// --- SQLITE BACKUPS ---')), /db\.prepare\(['"`]SELECT key, value FROM settings/);
    assert.doesNotMatch(controller.slice(controller.indexOf('// --- SETTINGS ---'), controller.indexOf('// --- SQLITE BACKUPS ---')), /db\.transaction\(/);
  }],
  ['async admin settings handlers are wrapped for Express 4 error propagation', () => {
    assert.match(routes, /router\.get\('\/settings', requirePermission\('settings'\), wrap\(getAdminSettings\)\)/);
    assert.match(routes, /router\.put\('\/settings', requirePermission\('settings'\), wrap\(updateAdminSettings\)\)/);
  }],
  ['owner-only settings policy is centralized and used for reads and writes', () => {
    assert.equal((controller.match(/const OWNER_ONLY_SETTING_KEYS = new Set/g) || []).length, 1);
    assert.match(controller, /!OWNER_ONLY_SETTING_KEYS\.has\(row\.key\)/);
    assert.match(controller, /OWNER_ONLY_SETTING_KEYS\.has\(key\)/);
  }],
  ['PostgreSQL coupling audit separates adapter from application SQL', () => {
    assert.match(audit, /nonAdapterTotals/);
    assert.match(audit, /adapterTotals/);
    assert.match(audit, /server\/src\/db\/sqlite\//);
    assert.match(audit, /Non-adapter source files still coupled to SQLite/);
  }],
  ['architecture guide documents safe repository and transaction boundaries', () => {
    assert.match(roadmap, /Phase 17/);
    assert.match(roadmap, /platform-settings|platform settings/i);
    assert.match(roadmap, /immediate transaction/i);
    assert.match(roadmap, /not PostgreSQL runtime support/i);
  }],
  ['repository verification is included in the release verification chain', () => {
    assert.match(packageJson.scripts['verify:repository'], /verify-phase17-repository\.mjs/);
    assert.match(packageJson.scripts['verify:release'], /verify:contracts/);
    assert.match(packageJson.scripts['verify:contracts'], /verify:phase17/);
  }],
];

let passed = 0;
for (const [name, run] of checks) {
  try {
    run();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
console.log(`\n${passed}/${checks.length} repository contract checks passed.`);
