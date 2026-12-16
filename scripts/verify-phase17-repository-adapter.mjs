import assert from 'node:assert/strict';
import {SqlitePlatformSettingsRepository} from '../server/src/db/sqlite/platformSettingsRepository.ts';

class FakeSqliteDatabase {
  settings = new Map([['store_name', 'AlBazar']]);
  audits = [];
  rejectAudit = false;

  prepare(sql) {
    if (sql.includes('SELECT key, value FROM settings')) {
      return {all: () => [...this.settings.entries()].map(([key, value]) => ({key, value}))};
    }
    if (sql.includes('SELECT value FROM settings WHERE key = ?')) {
      return {get: (key) => this.settings.has(key) ? {value: this.settings.get(key)} : undefined};
    }
    if (sql.includes('INSERT INTO settings')) {
      return {run: (key, value) => this.settings.set(key, value)};
    }
    if (sql.includes('INSERT INTO admin_logs')) {
      return {run: (...values) => {
        if (this.rejectAudit) throw new Error('audit storage unavailable');
        this.audits.push(values);
      }};
    }
    throw new Error(`Unexpected SQL in adapter test: ${sql}`);
  }

  transaction(callback) {
    const wrapped = () => {
      const beforeSettings = new Map(this.settings);
      const beforeAuditCount = this.audits.length;
      try {
        return callback();
      } catch (error) {
        this.settings = beforeSettings;
        this.audits.length = beforeAuditCount;
        throw error;
      }
    };
    wrapped.immediate = wrapped;
    return wrapped;
  }
}

const database = new FakeSqliteDatabase();
const repository = new SqlitePlatformSettingsRepository(database);

const rows = await repository.listAll();
assert.deepEqual(rows, [{key: 'store_name', value: 'AlBazar'}]);
console.log('PASS listAll returns platform settings through the repository contract');

const changed = await repository.updateMany(
  {store_name: 'AlBazar Marketplace', currency_code: 'BDT'},
  {id: 7, name: 'Primary Owner'}
);
assert.deepEqual(changed, ['store_name', 'currency_code']);
assert.equal(database.audits.length, 1);
assert.deepEqual(database.audits[0], [7, 'Primary Owner', 'UPDATE_SETTINGS', 'settings', 'global', 'Changed settings: store_name, currency_code']);
console.log('PASS changed keys and audit details are returned from one transaction');

const noOp = await repository.updateMany(
  {store_name: 'AlBazar Marketplace'},
  {id: 7, name: 'Primary Owner'}
);
assert.deepEqual(noOp, []);
assert.equal(database.audits.length, 2);
assert.equal(database.audits[1][5], 'Settings saved with no value changes.');
console.log('PASS no-op saves remain auditable without false changed keys');

const auditCountBeforeFailure = database.audits.length;
const settingBeforeFailure = database.settings.get('store_name');
database.rejectAudit = true;
await assert.rejects(
  repository.updateMany({store_name: 'Must Roll Back'}, {id: 7, name: 'Primary Owner'}),
  /audit storage unavailable/
);
assert.equal(database.settings.get('store_name'), settingBeforeFailure);
assert.equal(database.audits.length, auditCountBeforeFailure);
console.log('PASS adapter propagates audit errors and relies on transaction rollback');

console.log('\n4/4 SQLite adapter behavior tests passed.');
