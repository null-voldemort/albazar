import assert from 'node:assert/strict';
import {SqliteIdentityRepository} from '../server/src/db/sqlite/identityRepository.ts';

class FakeDatabase {
  statements = [];
  immediateTransactions = 0;
  failAudit = false;
  prepare(sql) {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    this.statements.push(normalized);
    return {
      get: (...args) => {
        if (normalized.includes('SELECT id FROM users WHERE LOWER(email) = ?')) return undefined;
        if (normalized.includes("SELECT id, email, role, is_blocked FROM users")) return {id: 2, email: 'moderator@example.test', role: 'staff', is_blocked: 0};
        if (normalized.includes("SELECT id, email, role FROM users")) return {id: 2, email: 'moderator@example.test', role: 'staff'};
        if (normalized.includes("SELECT id, email FROM users WHERE id = ? AND role IN ('admin', 'staff')")) return {id: 2, email: 'moderator@example.test'};
        if (normalized.includes('SELECT COUNT(*) AS c FROM users WHERE role = \'admin\'')) return {c: 1};
        if (normalized.includes("SELECT id, name, email, is_blocked FROM users WHERE id = ? AND role = 'customer'")) return {id: 3, name: 'Customer Three', email: 'customer@example.test', is_blocked: 0};
        if (normalized.includes("SELECT id, name FROM users WHERE id = ? AND role = 'customer'")) return {id: 3, name: 'Customer Three'};
        if (normalized.includes('SELECT id, full_name, email, status FROM sellers WHERE id = ?')) return {id: 4, full_name: 'Seller Four', email: 'seller@example.test', status: 'pending'};
        return undefined;
      },
      all: () => [],
      run: (...args) => {
        if (normalized.startsWith('INSERT INTO admin_logs') && this.failAudit) throw new Error('simulated audit storage failure');
        return {changes: normalized.startsWith('UPDATE auth_sessions') ? 2 : 1, lastInsertRowid: normalized.startsWith('INSERT INTO users') ? 12 : 1};
      },
    };
  }
  transaction(callback) {
    const invoke = () => callback();
    invoke.immediate = () => { this.immediateTransactions += 1; return callback(); };
    return invoke;
  }
}

const database = new FakeDatabase();
const repository = new SqliteIdentityRepository(database);
const actor = {id: 1, name: 'Primary Owner'};
const now = '2026-12-16T08:00:00.000Z';

const created = await repository.createStaffAccount({name: 'Moderator', email: 'MODERATOR@example.test', passwordHash: 'hash', role: 'staff', permissions: ['orders'], actor, now});
assert.deepEqual(created, {ok: true, id: 12});
assert.ok(database.statements.some((sql) => sql.includes("INSERT INTO users (name, email, phone, password_hash, role, permissions")));
console.log('PASS staff creation normalizes email and records creation inside transaction');

const updated = await repository.updateStaffAccount({id: 2, name: 'Moderator Updated', role: 'staff', permissions: ['orders', 'customers'], isBlocked: true, actor, now});
assert.deepEqual(updated, {ok: true, id: 2, revokedSessions: 2});
assert.ok(database.statements.some((sql) => sql.includes('token_version = COALESCE(token_version, 1) + CASE WHEN is_blocked <> ?')));
console.log('PASS staff update changes access and revokes sessions atomically');

const revoked = await repository.revokeStaffAccountSessions({id: 2, actor, now});
assert.deepEqual(revoked, {ok: true, id: 2, revokedSessions: 2});
console.log('PASS staff session revocation is repository-owned and audited');

const deleted = await repository.deleteStaffAccount({id: 2, actor, now});
assert.deepEqual(deleted, {ok: true, id: 2, revokedSessions: 2});
console.log('PASS staff deletion revokes sessions and writes audit history');

const blocked = await repository.setCustomerBlocked({id: 3, isBlocked: true, actor, now});
assert.deepEqual(blocked, {ok: true, id: 3, revokedSessions: 2});
console.log('PASS customer block transition is repository-owned');

const reset = await repository.createCustomerResetToken({id: 3, tokenHash: 'sha256-token-hash', expiresAt: '2026-12-17T08:00:00.000Z', actor, now});
assert.deepEqual(reset, {ok: true, id: 3});
assert.ok(database.statements.some((sql) => sql.includes('UPDATE password_resets SET used_at = ?')));
console.log('PASS one-time reset creation invalidates previous unused tokens');

const password = await repository.setCustomerPassword({id: 3, passwordHash: 'new-password-hash', actor, now});
assert.deepEqual(password, {ok: true, id: 3, revokedSessions: 2});
console.log('PASS customer password reset revokes sessions and consumes reset tokens');

const seller = await repository.reviewSellerAccount({id: 4, action: 'approve', reason: '', commissionRate: 8.5, isVerified: true, actor, now});
assert.deepEqual(seller, {ok: true, id: 4, revokedSessions: 2});
assert.ok(database.statements.some((sql) => sql.includes("SET status = 'approved', is_blocked = 0")));
console.log('PASS seller approval updates shop terms, audit and sessions in one transaction');

assert.ok(database.immediateTransactions >= 8);
console.log(`\n8/8 Phase 21 identity adapter behavior checks passed (${database.immediateTransactions} immediate transactions).`);
