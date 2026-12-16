import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(os.tmpdir(), `albazar-hardening-${process.pid}.db`);
const [{toMinorUnits, round2}, {db}, {runMigrations}, {notificationPreferenceAllows}] = await Promise.all([
  import('../server/src/utils/orderCalc.ts'),
  import('../server/src/db/database.ts'),
  import('../server/src/db/schema.ts'),
  import('../server/src/services/notifications.ts'),
]);
runMigrations();

/** Exact reference: parse the decimal string, round half away from zero, no float multiplication. */
function referenceMinor(cents: number, thousandths: number): number {
  // value = cents/100 + thousandths/1000, built from integers: round(total thousandths / 10)
  const total = cents * 10 + thousandths;
  return Math.round(total / 10 + 1e-9);
}

test('toMinorUnits rounds every half-cent value correctly, including larger amounts', () => {
  assert.equal(toMinorUnits(10.075), 1008);
  assert.equal(toMinorUnits(1.005), 101);
  assert.equal(toMinorUnits(-10.075), -1008);
  assert.equal(toMinorUnits(0), 0);
  assert.equal(toMinorUnits(1e-7), 0);
  for (let cents = 0; cents < 200000; cents += 7) {
    const value = Number(`${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}5`);
    assert.equal(toMinorUnits(value), referenceMinor(cents, 5), `half-cent ${value}`);
    const exact = cents / 100;
    assert.equal(toMinorUnits(exact), cents, `exact ${exact}`);
  }
});

test('round2 is idempotent and symmetric around zero', () => {
  for (const v of [0.005, 1.005, 10.075, 99.995, 1234.565]) {
    assert.equal(round2(round2(v)), round2(v));
    assert.equal(round2(-v), -round2(v));
  }
});

test('notification preference lookups only accept allowlisted column names', () => {
  db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES ('T', 't@example.com', 'x', 'customer')").run();
  const userId = Number((db.prepare("SELECT id FROM users WHERE email = 't@example.com'").get() as {id: number}).id);
  assert.equal(typeof notificationPreferenceAllows(userId, 'order_updates', 'email'), 'boolean');
  assert.throws(() => notificationPreferenceAllows(userId, "order_updates; DROP TABLE users; --" as never, 'email'), /Unknown notification preference/);
  assert.throws(() => notificationPreferenceAllows(userId, 'order_updates', 'pigeon' as never), /Unknown notification preference/);
  assert.ok(db.prepare("SELECT 1 FROM users WHERE email = 't@example.com'").get(), 'users table is intact');
});
