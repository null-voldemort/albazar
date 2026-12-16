import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(path, 'utf8');
const contract = read('server/src/repositories/identityRepository.ts');
const adapter = read('server/src/db/sqlite/identityRepository.ts');
const customers = read('server/src/controllers/adminOrdersController.ts');
const sellers = read('server/src/controllers/adminMarketplaceController.ts');
const staff = read('server/src/controllers/adminAuthController.ts');
const security = read('server/src/controllers/adminSecurityController.ts');
const routes = read('server/src/routes/adminRoutes.ts');
const migrationIndex = read('server/src/db/migrations/index.ts');
const migration = read('server/src/db/migrations/21_identity_timeline_indexes.ts');
const customerPage = read('client/src/pages/admin/AdminCustomersPage.tsx');
const sellerPage = read('client/src/pages/admin/AdminSellersShopsPage.tsx');
const staffPage = read('client/src/pages/admin/AdminStaffPage.tsx');
const timeline = read('client/src/components/admin/AdminIdentityTimeline.tsx');
const openapi = JSON.parse(read('docs/openapi.json'));
const docs = read('docs/API.md');
const pkg = JSON.parse(read('package.json'));

const checks = [
  ['identity directory and timeline operations are database-neutral Promise contracts', () => {
    for (const method of ['listAdminCustomers','listAdminSellers','listAdminStaff','getAdminIdentityTimeline']) {
      assert.match(contract, new RegExp(`${method}\\([\\s\\S]*?Promise<`));
      assert.match(adapter, new RegExp(`async ${method}\\(`));
    }
    assert.doesNotMatch(contract, /\b(?:SELECT|INSERT|UPDATE)\s+[A-Z*]/i);
  }],
  ['customer, seller and staff directory endpoints delegate to the identity repository', () => {
    assert.match(customers, /identityRepository\.listAdminCustomers\(query\)/);
    assert.match(sellers, /identityRepository\.listAdminSellers\(query\)/);
    assert.match(staff, /identityRepository\.listAdminStaff\(\)/);
    assert.match(routes, /router\.get\('\/customers', requirePermission\('customers'\), wrap\(listCustomers\)\)/);
    assert.match(routes, /router\.get\('\/sellers', requirePermission\('sellers'\), wrap\(listAdminSellers\)\)/);
    assert.match(routes, /router\.get\('\/staff', requireSuperAdmin, wrap\(listStaff\)\)/);
  }],
  ['customer directory retains search filters, sorting, pagination and existing summary metrics', () => {
    for (const term of ['normalizeBdPhone','query.filter === \'active\'','query.filter === \'repeat\'','query.filter === \'blocked\'','query.sort === \'active\'','query.sort === \'orders\'','query.sort === \'spent\'','totalRegistered','active30d','repeatBuyers','blockedCount','visitors30d','guestOrders','registeredOrders']) assert.ok(adapter.includes(term), `Missing customer directory behavior: ${term}`);
  }],
  ['seller directory retains status filters, search fields, counts and commerce metrics', () => {
    for (const term of ['sel.status = ?','sel.full_name LIKE ?','sh.name LIKE ?','product_count','order_count','gross_revenue','pending: Number','approved: Number','rejected: Number','suspended: Number']) assert.ok(adapter.includes(term), `Missing seller directory behavior: ${term}`);
  }],
  ['timeline validates account identity and merges account, security, admin and customer order history', () => {
    assert.match(security, /z\.enum\(\['customer', 'seller', 'staff'\]\)/);
    assert.match(security, /identityRepository\.getAdminIdentityTimeline/);
    assert.match(security, /VIEW_IDENTITY_TIMELINE/);
    assert.match(adapter, /security_events WHERE account_type = \? AND account_id = \?/);
    assert.match(adapter, /admin_logs WHERE entity_type = \? AND entity_id = \?/);
    assert.match(adapter, /order_status_history h JOIN orders o/);
    assert.match(adapter, /accountType === 'staff' \? 'admin' : 'customer'/);
    assert.match(adapter, /safeLimit = Math\.max\(1, Math\.min\(100/);
  }],
  ['identity timeline endpoint is owner-only and Express 4 async errors are forwarded', () => {
    assert.match(security, /requiredActor\(req\)/);
    assert.match(routes, /router\.get\('\/identity\/:accountType\/:accountId\/timeline', requireSuperAdmin, wrap\(getAdminIdentityTimeline\)\)/);
  }],
  ['customer, seller and staff interfaces expose timeline actions only in owner views', () => {
    assert.match(customerPage, /admin\?\.role === 'admin'/);
    assert.match(customerPage, /AdminIdentityTimeline accountType="customer"/);
    assert.match(sellerPage, /admin\?\.role === 'admin'/);
    assert.match(sellerPage, /AdminIdentityTimeline accountType="seller"/);
    assert.match(staffPage, /AdminIdentityTimeline accountType="staff"/);
    assert.match(timeline, /role="dialog" aria-modal="true"/);
    assert.match(timeline, /AbortController/);
    assert.match(timeline, /Visible to the primary administrator only/);
  }],
  ['migration 21 adds timeline indexes and is registered after migration 20', () => {
    assert.match(migration, /id: 21/);
    for (const index of ['idx_admin_logs_entity_timeline','idx_orders_user_timeline','idx_order_history_timeline']) assert.ok(migration.includes(index));
    assert.match(migrationIndex, /m21/);
    assert.match(migrationIndex, /m20,\s*m21/);
  }],
  ['OpenAPI and documentation cover the owner-only identity timeline route', () => {
    const path = openapi.paths['/api/admin/identity/{accountType}/{accountId}/timeline'];
    assert.ok(path?.get);
    assert.equal(path.get['x-authentication'], 'superadmin');
    const names = path.get.parameters.map((item) => item.name);
    for (const name of ['accountType','accountId','limit']) assert.ok(names.includes(name));
    assert.match(docs, /GET \| `\/admin\/identity\/:accountType\/:accountId\/timeline`/);
  }],
  ['release verification includes the Phase 20 identity directory checks', () => {
    assert.match(pkg.scripts['verify:identity'], /verify:identity:directory/);
    assert.ok(pkg.scripts['verify:identity:directory']);
  }],
];

let passed = 0;
for (const [name, run] of checks) {
  try { run(); passed += 1; console.log(`PASS ${name}`); }
  catch (error) { console.error(`FAIL ${name}`); console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
}
console.log(`\n${passed}/${checks.length} Phase 20 identity-center contracts passed.`);
