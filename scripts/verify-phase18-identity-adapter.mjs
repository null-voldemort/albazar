import assert from 'node:assert/strict';
import {SqliteIdentityRepository} from '../server/src/db/sqlite/identityRepository.ts';

class FakeSqliteDatabase {
  users = new Map([[1, {
    id: 1, name: 'Customer One', email: 'customer@example.test', phone: '01711112222',
    role: 'customer', permissions: '[]', password_hash: 'hash', is_blocked: 0,
    failed_login_attempts: 0, locked_until: null, token_version: 1, login_count: 0,
  }], [2, {
    id: 2, name: 'Owner', email: 'owner@example.test', phone: null,
    role: 'admin', permissions: '["*"]', password_hash: 'hash', is_blocked: 0,
    failed_login_attempts: 0, locked_until: null, token_version: 4, login_count: 0,
  }]]);
  sellers = new Map([[10, {
    id: 10, full_name: 'Seller One', email: 'seller@example.test', phone: '01722223333',
    country: 'Bangladesh', city: 'Sylhet', business_type: 'Retail', password_hash: 'hash',
    status: 'approved', rejection_reason: '', is_blocked: 0, failed_login_attempts: 0,
    locked_until: null, token_version: 2, login_count: 0,
  }]]);
  shops = new Map([[10, {id: 20, seller_id: 10, name: 'Seller Shop', slug: 'seller-shop'}]]);
  sessions = new Map();
  securityEvents = [];

  prepare(sql) {
    const query = sql.replace(/\s+/g, ' ').trim();
    if (query.includes('FROM users') && query.includes("role = 'customer'") && query.includes('LOWER(email) = ?')) {
      return {get: (email, phone) => [...this.users.values()].find((row) => row.role === 'customer' && (row.email.toLowerCase() === email || row.phone === phone))};
    }
    if (query.includes('FROM users') && query.includes("role IN ('admin', 'staff')")) {
      return {get: (email) => [...this.users.values()].find((row) => row.email.toLowerCase() === email && ['admin', 'staff'].includes(row.role))};
    }
    if (query.includes('FROM sellers') && query.includes('LOWER(email) = ?')) {
      return {get: (email) => [...this.sellers.values()].find((row) => row.email.toLowerCase() === email)};
    }
    if (query.includes('FROM users WHERE id = ?') && !query.includes('failed_login_attempts')) {
      return {get: (id) => {
        const row = this.users.get(id);
        if (!row) return undefined;
        if (query.includes('password_hash')) return {...row};
        return {id: row.id, name: row.name, email: row.email, phone: row.phone, role: row.role, permissions: row.permissions, is_blocked: row.is_blocked, token_version: row.token_version};
      }};
    }
    if (query.includes('FROM sellers WHERE id = ?') && !query.includes('failed_login_attempts')) {
      return {get: (id) => {
        const row = this.sellers.get(id);
        if (!row) return undefined;
        if (query.includes('password_hash')) return {...row};
        const {password_hash, failed_login_attempts, locked_until, ...rest} = row;
        return rest;
      }};
    }
    if (query.includes('FROM shops WHERE seller_id = ?')) {
      return {get: (id) => this.shops.get(id)};
    }
    if (query.includes('SELECT failed_login_attempts, locked_until FROM')) {
      const table = query.match(/FROM (users|sellers)/)?.[1];
      const map = table === 'sellers' ? this.sellers : this.users;
      return {get: (id) => {
        const row = map.get(id);
        return row ? {failed_login_attempts: row.failed_login_attempts, locked_until: row.locked_until} : undefined;
      }};
    }
    if (query.startsWith('UPDATE users SET failed_login_attempts = ?, locked_until = ?') || query.startsWith('UPDATE sellers SET failed_login_attempts = ?, locked_until = ?')) {
      const table = query.startsWith('UPDATE sellers') ? 'sellers' : 'users';
      const map = table === 'sellers' ? this.sellers : this.users;
      return {run: (attempts, lockedUntil, id) => { const row = map.get(id); if (row) Object.assign(row, {failed_login_attempts: attempts, locked_until: lockedUntil}); }};
    }
    if (query.startsWith('UPDATE users SET failed_login_attempts = 0') || query.startsWith('UPDATE sellers SET failed_login_attempts = 0')) {
      const table = query.startsWith('UPDATE sellers') ? 'sellers' : 'users';
      const map = table === 'sellers' ? this.sellers : this.users;
      return {run: (id) => { const row = map.get(id); if (row) { row.failed_login_attempts = 0; row.locked_until = null; row.login_count += 1; } }};
    }
    if (query.includes('SELECT COALESCE(token_version, 1) AS token_version FROM')) {
      const table = query.match(/FROM (users|sellers)/)?.[1];
      const map = table === 'sellers' ? this.sellers : this.users;
      return {get: (id) => { const row = map.get(id); return row ? {token_version: row.token_version} : undefined; }};
    }
    if (query.startsWith('DELETE FROM auth_sessions')) {
      return {run: (expiry, revoked) => {
        for (const [id, row] of this.sessions) {
          if (row.expires_at < expiry || (row.revoked_at && row.revoked_at < revoked)) this.sessions.delete(id);
        }
      }};
    }
    if (query.startsWith('INSERT INTO auth_sessions')) {
      return {run: (...values) => {
        const [session_id, account_type, account_id, token_version, created_at, last_seen_at, expires_at, ip_address = '', user_agent = ''] = values;
        if (this.sessions.has(session_id)) throw new Error('duplicate session');
        this.sessions.set(session_id, {session_id, account_type, account_id, token_version, created_at, last_seen_at, expires_at, ip_address, user_agent, revoked_at: null, revoked_reason: ''});
      }};
    }
    if (query.startsWith('INSERT INTO security_events')) {
      return {run: (...values) => {
        const [account_type, account_id, event_type, masked_identifier, ip_address, user_agent, details, actor_admin_id, actor_name, created_at] = values;
        this.securityEvents.push({account_type, account_id, event_type, masked_identifier, ip_address, user_agent, details, actor_admin_id, actor_name, created_at});
      }};
    }
    if (query.startsWith('DELETE FROM security_events')) {
      return {run: (cutoff) => { this.securityEvents = this.securityEvents.filter((event) => event.created_at >= cutoff); }};
    }
    if (query.includes('SELECT ip_address, user_agent FROM auth_sessions')) {
      return {get: (sessionId, accountType, accountId) => {
        const row = this.sessions.get(sessionId);
        return row && row.account_type === accountType && row.account_id === accountId && !row.revoked_at
          ? {ip_address: row.ip_address || '', user_agent: row.user_agent || ''} : undefined;
      }};
    }
    if (query.includes('FROM auth_sessions') && query.includes('session_id = ?') && query.includes('revoked_at IS NULL')) {
      return {get: (sessionId, accountType, accountId, tokenVersion, now) => {
        const row = this.sessions.get(sessionId);
        return row && row.account_type === accountType && row.account_id === accountId && row.token_version === tokenVersion && !row.revoked_at && row.expires_at > now ? {session_id: row.session_id} : undefined;
      }};
    }
    if (query.startsWith('UPDATE auth_sessions SET last_seen_at = ?')) {
      return {run: (now, id) => { const row = this.sessions.get(id); if (row) row.last_seen_at = now; }};
    }
    if (query.startsWith('UPDATE auth_sessions SET revoked_at = ?') && query.includes('session_id = ?')) {
      return {run: (now, reason, sessionId, accountType, accountId) => {
        const row = this.sessions.get(sessionId);
        if (row && row.account_type === accountType && row.account_id === accountId && !row.revoked_at) Object.assign(row, {revoked_at: now, revoked_reason: reason});
      }};
    }
    if (query.startsWith('UPDATE auth_sessions SET revoked_at = ?')) {
      return {run: (now, reason, accountType, accountId) => {
        let changes = 0;
        for (const row of this.sessions.values()) {
          if (row.account_type === accountType && row.account_id === accountId && !row.revoked_at) {
            Object.assign(row, {revoked_at: now, revoked_reason: reason});
            changes += 1;
          }
        }
        return {changes};
      }};
    }
    throw new Error(`Unexpected identity repository SQL: ${query}`);
  }

  transaction(callback) {
    const wrapped = () => {
      const users = structuredClone(this.users);
      const sellers = structuredClone(this.sellers);
      const sessions = structuredClone(this.sessions);
      const securityEvents = structuredClone(this.securityEvents);
      try { return callback(); }
      catch (error) { this.users = users; this.sellers = sellers; this.sessions = sessions; this.securityEvents = securityEvents; throw error; }
    };
    wrapped.immediate = wrapped;
    return wrapped;
  }
}

const db = new FakeSqliteDatabase();
const repository = new SqliteIdentityRepository(db);

assert.equal((await repository.findCustomerForLogin('customer@example.test', '__no_phone__'))?.id, 1);
assert.equal((await repository.findAdminForLogin('owner@example.test'))?.id, 2);
assert.equal((await repository.findSellerForLogin('seller@example.test'))?.id, 10);
console.log('PASS customer, administrator and seller identity lookups remain isolated');

const now = Date.parse('2026-12-16T10:00:00.000Z');
for (let attempt = 1; attempt <= 5; attempt += 1) {
  const result = await repository.recordFailedLoginAttempt('customer', 1, now + attempt, 5, 900000);
  assert.equal(result.attempts, attempt);
  assert.equal(Boolean(result.lockedUntil), attempt === 5);
}
const locked = await repository.recordFailedLoginAttempt('customer', 1, now + 6, 5, 900000);
assert.equal(locked.newlyLocked, false);
assert.equal(locked.attempts, 5);
console.log('PASS atomic failed-login lockout threshold and active-lock handling');

const tokenVersion = await repository.recordSuccessfulLogin('customer', 1);
assert.equal(tokenVersion, 1);
assert.equal(db.users.get(1).failed_login_attempts, 0);
assert.equal(db.users.get(1).locked_until, null);
console.log('PASS successful authentication clears lockout and returns current token version');

const createdAt = new Date(now).toISOString();
const expiresAt = new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
await repository.createSession({sessionId: 'session-customer-0000000001', accountType: 'customer', accountId: 1, tokenVersion: 1, createdAt, expiresAt, ipAddress: '203.0.113.10', userAgent: 'Phase 19 test agent', eventType: 'login_success'});
assert.equal(await repository.isSessionActive('session-customer-0000000001', 'customer', 1, 1, createdAt), true);
assert.equal(await repository.isSessionActive('session-customer-0000000001', 'admin', 1, 1, createdAt), false);
assert.equal(await repository.isSessionActive('session-customer-0000000001', 'customer', 1, 2, createdAt), false);
assert.equal(db.sessions.get('session-customer-0000000001').ip_address, '203.0.113.10');
assert.equal(db.securityEvents[0].event_type, 'login_success');
await repository.revokeSession('session-customer-0000000001', 'customer', 1, 'logout', new Date(now + 1000).toISOString());
assert.equal(await repository.isSessionActive('session-customer-0000000001', 'customer', 1, 1, createdAt), false);
assert.equal(db.securityEvents.at(-1).event_type, 'session_revoked');
console.log('PASS session creation, account scoping, token-version binding and logout revocation');

await repository.createSession({sessionId: 'session-owner-000000000001', accountType: 'admin', accountId: 2, tokenVersion: 4, createdAt, expiresAt});
const revoked = await repository.revokeAllSessions('admin', 2, 'administrator_revocation', new Date(now + 2000).toISOString());
assert.equal(revoked, 1);
assert.equal(await repository.isSessionActive('session-owner-000000000001', 'admin', 2, 4, createdAt), false);
console.log('PASS administrator bulk session revocation');

console.log('\n5/5 identity repository adapter checks passed.');
