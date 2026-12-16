import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8');
const migration = read('server/src/db/migrations/18_platform_runtime_controls.ts');
const migrationIndex = read('server/src/db/migrations/index.ts');
const adminRoutes = read('server/src/routes/adminRoutes.ts');
const adminCatalog = read('server/src/controllers/adminCatalogController.ts');
const middleware = read('server/src/middleware/platformControls.ts');
const server = read('server/src/index.ts');
const signup = read('server/src/controllers/authController.ts');
const sellerSignup = read('server/src/controllers/sellerAuthController.ts');
const order = read('server/src/controllers/orderController.ts');
const publicSettings = read('server/src/controllers/storeController.ts');
const controlPage = read('client/src/pages/admin/AdminControlCenterPage.tsx');
const customerAuth = read('client/src/pages/store/AuthPage.tsx');
const storefrontLayout = read('client/src/components/layout/StoreLayout.tsx');
const cartContext = read('client/src/context/CartContext.tsx');
const adminApp = read('client/src/pages/admin/AdminApp.tsx');
const adminLayout = read('client/src/components/admin/AdminLayout.tsx');
const exporter = read('scripts/export-sqlite-migration-data.mjs');
const pgPlan = read('docs/POSTGRESQL-MIGRATION-ROADMAP.md');
const gitignore = read('.gitignore');

const cases = [
  ['migration 18 is registered in ascending history', () => {
    assert.match(migration, /id:\s*18/);
    assert.match(migrationIndex, /m18/);
    assert.match(migrationIndex, /  m18,\s*\n  m19,\s*\n  m20,\s*\n  m21,\s*\n  m22,\s*\n\];/);
    assert.ok(migrationIndex.indexOf('m18,') < migrationIndex.indexOf('m19,'), 'migration 19 must follow migration 18');
    assert.ok(migrationIndex.indexOf('m19,') < migrationIndex.indexOf('m20,'), 'migration 20 must follow migration 19');
    assert.ok(migrationIndex.indexOf('m20,') < migrationIndex.indexOf('m21,'), 'migration 21 must follow migration 20');
    assert.ok(migrationIndex.indexOf('m21,') < migrationIndex.indexOf('m22,'), 'migration 22 must follow migration 21');
  }],
  ['new platform controls have conservative defaults', () => {
    assert.match(migration, /platform_maintenance_enabled', 'false'/);
    assert.match(migration, /customer_registration_enabled', 'true'/);
  }],
  ['server settings API allowlists and owner-protects runtime controls', () => {
    for (const key of ['platform_maintenance_enabled', 'platform_maintenance_message', 'customer_registration_enabled', 'seller_registration_enabled']) {
      assert.ok(adminCatalog.includes(`'${key}'`), `${key} missing from settings controller`);
    }
    assert.match(adminRoutes, /router\.put\('\/settings', requirePermission\('settings'\), wrap\(updateAdminSettings\)\)/);
    assert.match(adminRoutes, /router\.get\('\/settings', requirePermission\('settings'\), wrap\(getAdminSettings\)\)/);
    assert.equal((adminCatalog.match(/const OWNER_ONLY_SETTING_KEYS = new Set/g) || []).length, 1);
    assert.equal((adminCatalog.match(/OWNER_ONLY_SETTING_KEYS\.has/g) || []).length, 2, 'the shared owner-only policy must protect both reads and writes');
    assert.ok(adminCatalog.includes("'seller_registration_enabled'"), 'seller registration must remain owner-only');
  }],
  ['maintenance middleware is mounted after CSRF and before application routers', () => {
    assert.match(server, /enforcePlatformMaintenance/);
    assert.match(server, /app\.use\('\/api', generalApiLimiter, verifyCsrf, enforcePlatformMaintenance\)/);
    assert.match(middleware, /path\.startsWith\('\/admin\/'\)/);
    assert.match(middleware, /\/auth\/logout/);
    assert.match(middleware, /PLATFORM_MAINTENANCE/);
  }],
  ['maintenance keeps signed webhooks outside the write pause', () => {
    const webhookPosition = server.indexOf("app.post('/api/webhooks/payments'");
    const maintenancePosition = server.indexOf("app.use('/api', generalApiLimiter, verifyCsrf, enforcePlatformMaintenance)");
    assert.ok(webhookPosition >= 0 && maintenancePosition > webhookPosition);
  }],
  ['customer registration is enforced on the server', () => {
    assert.match(signup, /customer_registration_enabled/);
    assert.match(signup, /New customer registrations are temporarily closed/);
  }],
  ['seller registration and checkout intake are enforced server-side', () => {
    assert.match(sellerSignup, /seller_registration_enabled/);
    assert.match(order, /settings\.accepting_orders === 'false'/);
    assert.match(order, /temporarily not accepting new orders/);
  }],
  ['public settings expose only the maintenance notice and feature-state values', () => {
    assert.match(publicSettings, /'platform_maintenance_enabled'/);
    assert.match(publicSettings, /'platform_maintenance_message'/);
    assert.match(publicSettings, /'customer_registration_enabled'/);
  }],
  ['control center route is owner-only and visible in admin navigation', () => {
    assert.match(adminApp, /path="control-center"[\s\S]*?<SuperAdminGate>/);
    assert.match(adminLayout, /\/admin\/control-center/);
    assert.match(controlPage, /Changes are saved immediately/);
    assert.match(controlPage, /Primary administrator only/);
    assert.match(controlPage, /aria-label=\{label\}/);
    assert.match(customerAuth, /Sign-in, registration and password recovery are temporarily paused/);
    assert.match(storefrontLayout, /sign-in, account changes, cart updates and new orders are paused/);
    assert.equal((cartContext.match(/Cart updates are paused during marketplace maintenance/g) || []).length, 3, 'all local and server cart mutation actions must pause');
  }],
  ['control center covers the existing policy inventory', () => {
    for (const key of ['accepting_orders', 'seller_registration_enabled', 'guest_checkout_enabled', 'cod_enabled', 'bank_transfer_enabled', 'stock_tracking_enabled', 'reviews_enabled', 'refunds_enabled', 'risk_monitoring_enabled', 'notifications_enabled', 'automatic_backups_enabled']) {
      assert.ok(controlPage.includes(`key: '${key}'`), `${key} missing from Control Center`);
    }
  }],
  ['SQLite migration export is read-only, consistent and integrity-gated', () => {
    assert.match(exporter, /readonly:\s*true/);
    assert.match(exporter, /BEGIN DEFERRED/);
    assert.match(exporter, /integrity_check/);
    assert.match(exporter, /foreign_key_check/);
    assert.match(exporter, /sha256/);
    assert.match(exporter, /schema\.json/);
    assert.match(exporter, /writeAll/);
    assert.match(exporter, /symbolic-link path component/);
    assert.match(exporter, /mode:\s*0o600/);
    assert.match(gitignore, /private-data\//);
  }],
  ['PostgreSQL documentation does not claim unsupported runtime compatibility', () => {
    assert.match(pgPlan, /preparation only, not PostgreSQL runtime support/i);
    assert.match(pgPlan, /do not configure a `DATABASE_URL`/i);
    assert.match(pgPlan, /synchronous `db\.prepare\(\)`/);
  }],
];

let passed = 0;
for (const [name, fn] of cases) {
  try {
    fn();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
console.log(`\n${passed}/${cases.length} platform contract checks passed.`);
