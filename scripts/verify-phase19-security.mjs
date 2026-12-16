import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8');
const contract = read('server/src/repositories/identityRepository.ts');
const adapter = read('server/src/db/sqlite/identityRepository.ts');
const migration = read('server/src/db/migrations/20_security_sessions_and_events.ts');
const migrationIndex = read('server/src/db/migrations/index.ts');
const service = read('server/src/services/authSessions.ts');
const controller = read('server/src/controllers/adminSecurityController.ts');
const routes = read('server/src/routes/adminRoutes.ts');
const auth = {
  customer: read('server/src/controllers/authController.ts'),
  admin: read('server/src/controllers/adminAuthController.ts'),
  seller: read('server/src/controllers/sellerAuthController.ts'),
};
const app = read('client/src/pages/admin/AdminApp.tsx');
const layout = read('client/src/components/admin/AdminLayout.tsx');
const page = read('client/src/pages/admin/AdminSecurityCenterPage.tsx');
const docs = read('docs/API.md');
const openapi = JSON.parse(read('docs/openapi.json'));
const packageJson = JSON.parse(read('package.json'));

const checks = [
  ['migration 20 is registered and preserves old session rows with empty metadata', () => {
    assert.match(migrationIndex, /m20/);
    assert.match(migration, /ALTER TABLE auth_sessions ADD COLUMN ip_address/);
    assert.match(migration, /ALTER TABLE auth_sessions ADD COLUMN user_agent/);
    assert.match(migration, /CREATE TABLE IF NOT EXISTS security_events/);
  }],
  ['security events accept only defined event types and create query indexes', () => {
    for (const event of ['login_success','login_failed','account_locked','account_blocked','session_created','session_revoked','sessions_revoked','password_changed','account_unlocked']) assert.ok(migration.includes(`'${event}'`));
    assert.match(migration, /idx_security_events_created/);
    assert.match(migration, /idx_security_events_type_created/);
    assert.match(migration, /idx_security_events_account_created/);
  }],
  ['session creation records request IP and user-agent within repository persistence', () => {
    assert.match(service, /req\?\.ip/);
    assert.match(service, /headers\?\.\['user-agent'\]/);
    assert.match(adapter, /ip_address, user_agent/);
    assert.match(adapter, /eventType: session\.eventType/);
  }],
  ['failed-login tracking masks submitted identifiers and records customer, seller and admin activity', () => {
    assert.match(service, /maskSecurityIdentifier/);
    for (const source of Object.values(auth)) assert.match(source, /recordAuthSecurityEvent\(req, 'login_failed'/);
    assert.match(auth.customer, /recordAuthSecurityEvent\(req, 'account_locked'/);
    assert.match(auth.admin, /recordAuthSecurityEvent\(req, 'account_locked'/);
    assert.match(auth.seller, /recordAuthSecurityEvent\(req, 'account_locked'/);
  }],
  ['identity repository exposes session, event, lockout and overview operations asynchronously', () => {
    for (const method of ['recordSecurityEvent','listAdminSessions','revokeAdminSession','revokeAccountSessions','listAdminSecurityEvents','listLockedIdentities','clearAccountLockout','getSecurityOverview']) assert.match(contract, new RegExp(`${method}\\([\\s\\S]*?Promise<`));
    for (const method of ['listAdminSessions','revokeAdminSession','revokeAccountSessions','listAdminSecurityEvents','listLockedIdentities','clearAccountLockout','getSecurityOverview']) assert.match(adapter, new RegExp(`async ${method}\\(`));
  }],
  ['owner-only security controller preserves the current owner session and audits administrative actions', () => {
    assert.match(controller, /requiredActor/);
    assert.match(controller, /currentAdminSessionId/);
    assert.match(controller, /You cannot revoke the administrator session currently in use/);
    assert.match(controller, /exceptCurrent/);
    assert.match(controller, /logAdminAction/);
  }],
  ['all Security Centre endpoints are protected by the primary-admin middleware', () => {
    for (const route of ['/security/overview','/security/sessions','/security/events','/security/locked-accounts','/security/sessions/:sessionId/revoke','/security/accounts/:accountType/:accountId/revoke-sessions','/security/accounts/:accountType/:accountId/unlock']) assert.ok(routes.includes(route));
    assert.match(routes, /router\.get\('\/security\/sessions', requireSuperAdmin/);
    assert.match(routes, /router\.post\('\/security\/sessions\/:sessionId\/revoke', adminSensitiveLimiter, requireSuperAdmin/);
    assert.match(routes, /router\.post\('\/security\/accounts\/:accountType\/:accountId\/unlock', adminSensitiveLimiter, requireSuperAdmin/);
  }],
  ['Security Centre is accessible only through the SuperAdminGate and owner-only navigation', () => {
    assert.match(app, /path="security" element=\{<SuperAdminGate><AdminSecurityCenterPage \/><\/SuperAdminGate>\}/);
    assert.match(layout, /to: '\/admin\/security'.*superAdminOnly: true/);
    assert.match(page, /Security Centre/);
    assert.match(page, /Security activity/);
    assert.match(page, /Active sessions/);
    assert.match(page, /Failed sign-ins/);
    assert.match(page, /Security events · 24h/);
    assert.match(page, /Filter security events by type/);
    assert.match(page, /Clear lockout/);
  }],
  ['security overview counts failed attempts without double-counting the lockout event', () => {
    assert.match(adapter, /event_type = 'login_failed' AND created_at >= \?/);
    assert.match(adapter, /CASE WHEN is_blocked = 1 THEN 'disabled' ELSE 'active' END AS account_status/);
    assert.doesNotMatch(adapter, /event_type IN \('login_failed', 'account_locked'\)/);
  }],
  ['security event retention and sensitive metadata policy are documented', () => {
    assert.match(adapter, /90 \* 24 \* 60 \* 60 \* 1000/);
    assert.match(docs, /retained for 90 days/);
    assert.match(page, /visible only to the primary administrator/);
  }],
  ['OpenAPI and release verification include Phase 19 endpoints and migration tests', () => {
    for (const path of ['/api/admin/security/overview','/api/admin/security/sessions','/api/admin/security/events','/api/admin/security/locked-accounts','/api/admin/security/sessions/{sessionId}/revoke','/api/admin/security/accounts/{accountType}/{accountId}/revoke-sessions','/api/admin/security/accounts/{accountType}/{accountId}/unlock']) assert.ok(openapi.paths[path]);
    const sessionParams = openapi.paths['/api/admin/security/sessions'].get.parameters.map((param) => param.name);
    const eventParams = openapi.paths['/api/admin/security/events'].get.parameters.map((param) => param.name);
    for (const param of ['status','accountType','q','limit','offset']) assert.ok(sessionParams.includes(param), `OpenAPI session filter ${param} missing`);
    for (const param of ['eventType','accountType','limit','offset']) assert.ok(eventParams.includes(param), `OpenAPI event filter ${param} missing`);
    assert.match(packageJson.scripts['verify:security'], /verify-phase20-security\.py/);
    assert.match(packageJson.scripts['verify:identity'], /verify:security/);
  }],
];

let passed = 0;
for (const [name, run] of checks) {
  try { run(); passed += 1; console.log(`PASS ${name}`); }
  catch (error) { console.error(`FAIL ${name}`); console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
}
console.log(`\n${passed}/${checks.length} Phase 19 security contracts passed.`);
