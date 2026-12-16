import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(path, 'utf8');
const contract = read('server/src/repositories/identityRepository.ts');
const adapter = read('server/src/db/sqlite/identityRepository.ts');
const staffController = read('server/src/controllers/adminAuthController.ts');
const customerController = read('server/src/controllers/adminOrdersController.ts');
const sellerController = read('server/src/controllers/adminMarketplaceController.ts');
const routes = read('server/src/routes/adminRoutes.ts');
const pkg = JSON.parse(read('package.json'));
const staffPage = read('client/src/pages/admin/AdminStaffPage.tsx');
const customerPage = read('client/src/pages/admin/AdminCustomersPage.tsx');
const sellerPage = read('client/src/pages/admin/AdminSellersShopsPage.tsx');
const authPage = read('client/src/pages/store/AuthPage.tsx');
const htmlShell = read('client/index.html');

function body(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing ${startMarker}`);
  const end = endMarker ? source.indexOf(endMarker, start + startMarker.length) : source.length;
  assert.notEqual(end, -1, `Missing ${endMarker}`);
  return source.slice(start, end);
}

const checks = [
  ['identity write operations use database-neutral Promise contracts', () => {
    for (const method of ['createStaffAccount','updateStaffAccount','deleteStaffAccount','revokeStaffAccountSessions','setCustomerBlocked','createCustomerResetToken','setCustomerPassword','reviewSellerAccount']) {
      assert.match(contract, new RegExp(`${method}\\(input: [A-Za-z]+Input\\): Promise<`));
      assert.match(adapter, new RegExp(`async ${method}\\(input: [A-Za-z]+Input\\)`));
    }
    assert.doesNotMatch(contract, /\b(?:SELECT|INSERT|UPDATE)\s+[A-Z*]/i);
  }],
  ['staff create, update and delete are repository-only controller operations', () => {
    for (const [method, next] of [
      ['export async function createStaff(', '\nconst staffUpdateSchema'],
      ['export async function updateStaff(', '\nexport async function revokeStaffSessions'],
      ['export async function deleteStaff(', null],
    ]) {
      const section = body(staffController, method, next);
      assert.match(section, /identityRepository\./);
      assert.doesNotMatch(section, /db\.prepare|db\.transaction/);
    }
  }],
  ['customer block and password recovery writes are repository-only', () => {
    for (const [method, next] of [
      ['export async function toggleCustomerBlock(', '\nexport async function generateCustomerResetToken'],
      ['export async function generateCustomerResetToken(', '\nexport async function setCustomerTempPassword'],
      ['export async function setCustomerTempPassword(', null],
    ]) {
      const section = body(customerController, method, next);
      assert.match(section, /identityRepository\./);
      assert.doesNotMatch(section, /db\.prepare|db\.transaction/);
    }
  }],
  ['seller approval, rejection and suspension use the identity repository', () => {
    const section = body(sellerController, 'export async function reviewSellerApplication(', '\n// --- SHOPS DIRECTORY');
    assert.match(section, /identityRepository\.reviewSellerAccount/);
    assert.doesNotMatch(section, /db\.prepare|db\.transaction|revokeAllAuthSessions/);
  }],
  ['all identity mutations commit audit and session invalidation in one immediate transaction', () => {
    for (const method of ['createStaffAccount','updateStaffAccount','deleteStaffAccount','revokeStaffAccountSessions','setCustomerBlocked','createCustomerResetToken','setCustomerPassword','reviewSellerAccount']) {
      const section = body(adapter, `async ${method}(`, '\n  async ');
      assert.match(section, /this\.database\.transaction/);
      assert.match(section, /tx\.immediate\(\)/);
      assert.match(section, /insertAdminAudit/);
    }
    for (const method of ['updateStaffAccount','deleteStaffAccount','revokeStaffAccountSessions','setCustomerBlocked','setCustomerPassword','reviewSellerAccount']) {
      const section = body(adapter, `async ${method}(`, '\n  async ');
      assert.match(section, /revokeSessionsInsideTransaction/);
    }
  }],
  ['staff safeguards prevent self-disable, self-downgrade and removal of the last active owner', () => {
    const section = body(adapter, 'async updateStaffAccount(', '\n  async deleteStaffAccount');
    assert.match(section, /self_disable/);
    assert.match(section, /self_downgrade/);
    assert.match(section, /last_active_admin/);
    const deletion = body(adapter, 'async deleteStaffAccount(', '\n  async revokeStaffAccountSessions');
    assert.match(deletion, /self_delete/);
    assert.match(deletion, /last_active_admin/);
  }],
  ['administrator reset credentials are rotated, hash-only at rest, non-cacheable and removed from browser history', () => {
    const section = body(adapter, 'async createCustomerResetToken(', '\n  async setCustomerPassword');
    assert.match(section, /UPDATE password_resets SET used_at = \?/);
    assert.match(section, /input\.tokenHash/);
    assert.doesNotMatch(section, /rawToken|resetToken/);
    const response = body(customerController, 'export async function generateCustomerResetToken(', '\nexport async function setCustomerTempPassword');
    assert.match(response, /Cache-Control', 'no-store, private'/);
    assert.match(response, /Pragma', 'no-cache'/);
    assert.match(response, /Referrer-Policy', 'no-referrer'/);
    assert.match(response, /resetToken: raw/);
    assert.match(authPage, /setSearchParams\(\{mode: 'reset'\}, \{replace: true\}\)/);
    assert.match(htmlShell, /name="referrer" content="no-referrer"/);
  }],
  ['Express 4 async handlers are wrapped for identity mutation routes', () => {
    assert.match(routes, /router\.post\('\/staff', adminSensitiveLimiter, requireSuperAdmin, wrap\(createStaff\)\)/);
    assert.match(routes, /router\.put\('\/staff\/:id', adminSensitiveLimiter, requireSuperAdmin, wrap\(updateStaff\)\)/);
    assert.match(routes, /router\.post\('\/staff\/:id\/revoke', adminSensitiveLimiter, requireSuperAdmin, wrap\(revokeStaffSessions\)\)/);
    assert.match(routes, /router\.delete\('\/staff\/:id', adminSensitiveLimiter, requireSuperAdmin, wrap\(deleteStaff\)\)/);
    assert.match(routes, /wrap\(generateCustomerResetToken\)/);
  }],
  ['administrator UI reports actual session revocation counts and corrected account states', () => {
    assert.match(staffPage, /result\.revokedSessions \|\| 0/);
    assert.match(customerPage, /Customer blocked\. \$\{result\.revokedSessions \|\| 0\}/);
    assert.match(sellerPage, /result\.revokedSessions \|\| 0/);
    assert.doesNotMatch(staffPage, /<p className=\"font-mono text-2xl font-bold tabular-nums text-heading\">\s*<p className=/);
  }],
  ['release verification includes the Phase 21 identity mutation checks', () => {
    assert.match(pkg.scripts['verify:identity'], /verify:identity:mutations/);
    assert.ok(pkg.scripts['verify:identity:mutations']);
  }],
];

let passed = 0;
for (const [name, run] of checks) {
  try { run(); passed += 1; console.log(`PASS ${name}`); }
  catch (error) { console.error(`FAIL ${name}`); console.error(error instanceof Error ? error.stack : String(error)); process.exitCode = 1; }
}
console.log(`\n${passed}/${checks.length} Phase 21 identity-mutation contracts passed.`);
