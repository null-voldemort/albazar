import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8');
const contract = read('server/src/repositories/identityRepository.ts');
const adapter = read('server/src/db/sqlite/identityRepository.ts');
const composition = read('server/src/repositories/index.ts');
const middleware = read('server/src/middleware/auth.ts');
const crypto = read('server/src/utils/crypto.ts');
const sessions = read('server/src/services/authSessions.ts');
const migrations = read('server/src/db/migrations/index.ts');
const migration = read('server/src/db/migrations/19_persistent_auth_sessions.ts');
const controllers = {
  customer: read('server/src/controllers/authController.ts'),
  admin: read('server/src/controllers/adminAuthController.ts'),
  seller: read('server/src/controllers/sellerAuthController.ts'),
  account: read('server/src/controllers/accountController.ts'),
  customerAdmin: read('server/src/controllers/adminOrdersController.ts'),
  sellerAdmin: read('server/src/controllers/adminMarketplaceController.ts'),
};
const routes = {
  customer: read('server/src/routes/authRoutes.ts'),
  admin: read('server/src/routes/adminRoutes.ts'),
  seller: read('server/src/routes/sellerRoutes.ts'),
};
const packageJson = JSON.parse(read('package.json'));

const checks = [
  ['identity repository contract is asynchronous and database-neutral', () => {
    for (const method of ['findCustomerForLogin', 'findAdminForLogin', 'findSellerForLogin', 'findUserById', 'findSellerById', 'createSession', 'isSessionActive', 'revokeSession', 'revokeAllSessions']) {
      assert.match(contract, new RegExp(`${method}\\([\\s\\S]*?Promise<`), `${method} must be Promise-based`);
    }
    assert.doesNotMatch(contract, /better-sqlite3|sqlite|\bSELECT\b|\bINSERT\b|\bUPDATE\b/i);
  }],
  ['SQLite identity adapter is registered as the only supported implementation', () => {
    assert.match(adapter, /implements IdentityRepository/);
    assert.match(composition, /new SqliteIdentityRepository\(db\)/);
    assert.doesNotMatch(composition, /DATABASE_URL|PostgresRepository/);
  }],
  ['all three identity types share the persistent session table', () => {
    assert.match(migration, /CREATE TABLE IF NOT EXISTS auth_sessions/);
    for (const type of ['customer', 'admin', 'seller']) assert.ok(migration.includes(`'${type}'`));
    assert.match(migration, /idx_auth_sessions_account_active/);
    assert.match(migrations, /m19/);
  }],
  ['JWTs are bound to a server-side session identifier', () => {
    assert.match(crypto, /sid: string/);
    assert.match(crypto, /typeof decoded\.sid !== 'string'/);
    assert.match(sessions, /randomUUID\(\)/);
    assert.match(sessions, /identityRepository\.createSession/);
  }],
  ['customer, admin and seller authentication middleware validate persistent sessions', () => {
    for (const name of ['optionalCustomerAuth', 'requireCustomerAuth', 'requireAdminAuth', 'requireSellerAuth']) {
      assert.match(middleware, new RegExp(`export const ${name} = asyncAuthMiddleware`));
    }
    assert.ok((middleware.match(/identityRepository\.isSessionActive\(/g) || []).length >= 4);
  }],
  ['all login and registration flows issue persistent sessions', () => {
    assert.match(controllers.customer, /createAuthSession\('customer'/);
    assert.match(controllers.admin, /createAuthSession\('admin'/);
    assert.match(controllers.seller, /createAuthSession\('seller'/);
    for (const [name, source] of Object.entries(controllers)) {
      if (name === 'account') continue;
      for (const match of source.matchAll(/signJwt\(\{([\s\S]*?)\}\)/g)) assert.match(match[1], /sid/);
    }
  }],
  ['logout revokes the server-side session and Express 4 routes propagate errors', () => {
    assert.match(controllers.customer, /revokeAuthSessionFromCookie/);
    assert.match(controllers.admin, /revokeAuthSessionFromCookie/);
    assert.match(controllers.seller, /revokeAuthSessionFromCookie/);
    assert.match(routes.customer, /router\.post\('\/logout', wrap\(logout\)\)/);
    assert.match(routes.admin, /router\.post\('\/auth\/logout', wrap\(adminLogout\)\)/);
    assert.match(routes.seller, /router\.post\('\/auth\/logout', wrap\(sellerLogout\)\)/);
    assert.match(routes.admin, /router\.post\('\/staff\/:id\/revoke', adminSensitiveLimiter, requireSuperAdmin, wrap\(revokeStaffSessions\)\)/);
  }],
  ['password changes and resets revoke old sessions and rotate the current session', () => {
    assert.match(controllers.customer, /revokeAllAuthSessions\('customer', resetRow.user_id, 'password_reset'\)/);
    assert.match(controllers.account, /revokeAllAuthSessions\('customer', userId, 'password_change'\)/);
    assert.match(controllers.admin, /revokeAllAuthSessions\('admin', admin\.id, 'password_change'\)/);
    assert.match(controllers.seller, /revokeAllAuthSessions\('seller', seller\.id, 'password_change'\)/);
  }],
  ['administrator account actions revoke sessions inside audited repository transactions', () => {
    assert.match(controllers.customerAdmin, /identityRepository\.setCustomerBlocked/);
    assert.match(controllers.customerAdmin, /identityRepository\.setCustomerPassword/);
    assert.match(controllers.sellerAdmin, /identityRepository\.reviewSellerAccount/);
    assert.match(controllers.admin, /identityRepository\.updateStaffAccount/);
    assert.match(controllers.admin, /identityRepository\.deleteStaffAccount/);
    for (const method of ['setCustomerBlocked', 'setCustomerPassword', 'reviewSellerAccount', 'updateStaffAccount', 'deleteStaffAccount']) {
      assert.match(adapter, new RegExp(`async ${method}\\([\\s\\S]*?revokeSessionsInsideTransaction`));
    }
    assert.match(routes.admin, /router\.post\('\/staff\/:id\/revoke', adminSensitiveLimiter, requireSuperAdmin, wrap\(revokeStaffSessions\)\)/);
  }],
  ['block and seller access-state transitions invalidate prior token versions', () => {
    assert.match(migration, /trg_users_revoke_sessions_on_block_change/);
    assert.match(migration, /trg_sellers_revoke_sessions_on_access_change/);
    assert.match(migration, /OLD\.status <> NEW\.status/);
    assert.match(migration, /trg_users_delete_auth_sessions/);
    assert.match(migration, /trg_sellers_delete_auth_sessions/);
  }],
  ['lockout state is persisted through the identity repository', () => {
    assert.match(adapter, /transaction\.immediate\(\)/);
    assert.match(adapter, /recordFailedLoginAttempt\(/);
    assert.match(controllers.customer, /recordFailedLoginAttempt\('customer'/);
    assert.match(controllers.admin, /recordFailedLoginAttempt\('admin'/);
    assert.match(controllers.seller, /recordFailedLoginAttempt\('seller'/);
  }],
  ['release verification includes identity contract, adapter and migration tests', () => {
    assert.match(packageJson.scripts['verify:identity'], /verify-phase18-identity\.mjs/);
    assert.match(packageJson.scripts['verify:identity'], /verify-phase18-identity-adapter\.mjs/);
    assert.match(packageJson.scripts['verify:identity'], /verify-phase19-identity\.py/);
    assert.match(packageJson.scripts['verify:release'], /verify:contracts/);
    assert.match(packageJson.scripts['verify:contracts'], /verify:identity/);
  }],
];

let passed = 0;
for (const [name, run] of checks) {
  try { run(); passed += 1; console.log(`PASS ${name}`); }
  catch (error) { console.error(`FAIL ${name}`); console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
}
console.log(`\n${passed}/${checks.length} identity architecture contract checks passed.`);
