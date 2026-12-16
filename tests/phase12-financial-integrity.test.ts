import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(os.tmpdir(), `albazar-phase12-financial-${process.pid}.db`);
const [{db}, {runMigrations}, finance, payments] = await Promise.all([
  import('../server/src/db/database.ts'),
  import('../server/src/db/schema.ts'),
  import('../server/src/services/finance.ts'),
  import('../server/src/services/payments.ts'),
]);
runMigrations();

test('bank-transfer order amount and line items are immutable after payment intent creation', () => {
  const userId = Number(db.prepare(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ('Phase 12 Customer', 'phase12-customer@example.test', 'test-hash', 'customer')`
  ).run().lastInsertRowid);
  const sellerId = Number(db.prepare(
    `INSERT INTO sellers (full_name, email, phone, password_hash, status)
     VALUES ('Phase 12 Seller', 'phase12-seller@example.test', '01700001234', 'test-hash', 'approved')`
  ).run().lastInsertRowid);
  const shopId = Number(db.prepare(
    `INSERT INTO shops (seller_id, name, slug, status, currency_code)
     VALUES (?, 'Phase 12 Shop', 'phase12-shop', 'active', 'BDT')`
  ).run(sellerId).lastInsertRowid);
  const orderId = Number(db.prepare(
    `INSERT INTO orders (
      order_number, shop_id, shop_name, user_id, customer_name, customer_phone,
      delivery_zone_name, delivery_address, payment_method, status,
      subtotal, discount_amount, tax_amount, delivery_charge, service_fee,
      total_amount, platform_commission, seller_net_amount
    ) VALUES (
      'PHASE12-BANK-001', ?, 'Phase 12 Shop', ?, 'Phase 12 Customer', '01700000000',
      'Test Zone', 'Test Address', 'Bank Transfer', 'pending',
      100, 0, 0, 0, 0, 100, 5, 95
    )`
  ).run(shopId, userId).lastInsertRowid);

  // Initial checkout item persistence happens before the immutable payment intent.
  const initialItemId = Number(db.prepare(
    `INSERT INTO order_items (order_id, shop_id, product_id, product_name, product_sku, product_unit, unit_price, quantity, line_total)
     VALUES (?, ?, NULL, 'Test item', 'PHASE12-ITEM', 'piece', 100, 1, 100)`
  ).run(orderId, shopId).lastInsertRowid);

  // Payment intents are created by the checkout repository; insert the same row shape directly
  // so this test exercises only the database-level immutability guards.
  const intentId = Number(db.prepare(
    `INSERT INTO payment_intents
      (intent_number, order_id, user_id, method_code, provider_code, amount_minor, currency_code)
     VALUES ('PHASE12-INTENT-001', ?, ?, 'bank_transfer', 'manual', 10000, 'BDT')`
  ).run(orderId, userId).lastInsertRowid);
  const intent = db.prepare('SELECT amount_minor FROM payment_intents WHERE id = ?').get(intentId) as {amount_minor: number};
  assert.equal(intent.amount_minor, 10000);

  assert.throws(
    () => db.prepare('DELETE FROM order_items WHERE id = ?').run(initialItemId),
    /Order items are immutable after payment intent creation or financial posting/
  );
  assert.throws(
    () => db.prepare(
      `INSERT INTO order_items (order_id, shop_id, product_id, product_name, product_sku, product_unit, unit_price, quantity, line_total)
       VALUES (?, ?, NULL, 'Changed item', 'PHASE12-ITEM-2', 'piece', 120, 1, 120)`
    ).run(orderId, shopId),
    /Order items are immutable after payment intent creation or financial posting/
  );
  assert.throws(
    () => db.prepare('UPDATE orders SET total_amount = 120 WHERE id = ?').run(orderId),
    /Order financial amounts are immutable after payment intent creation or financial posting/
  );
  assert.throws(
    () => db.prepare("UPDATE orders SET payment_method = 'Cash on Delivery' WHERE id = ?").run(orderId),
    /Order payment identity is immutable after payment intent creation or financial posting/
  );

  // Non-financial administrative notes must remain editable.
  assert.doesNotThrow(() => db.prepare('UPDATE orders SET order_note = ? WHERE id = ?').run('Leave at reception', orderId));
  const unchanged = db.prepare(
    `SELECT o.total_amount_minor, p.amount_minor FROM orders o JOIN payment_intents p ON p.order_id = o.id WHERE o.id = ?`
  ).get(orderId) as {total_amount_minor: number; amount_minor: number};
  assert.deepEqual(unchanged, {total_amount_minor: 10000, amount_minor: 10000});
});

test('journal idempotency rejects a retry with different financial entries', () => {
  const input = {
    journalType: 'phase12_idempotency',
    sourceType: 'phase12_test',
    sourceId: 'journal-source-001',
    currencyCode: 'BDT',
    memo: 'Idempotency check',
    entries: [
      {accountCode: '1000', debitMinor: 5000},
      {accountCode: '3000', creditMinor: 5000},
    ],
  };
  const id = finance.postJournal(input);
  assert.equal(finance.postJournal({...input, entries: [...input.entries].reverse()}), id);
  assert.throws(
    () => finance.postJournal({...input, entries: [
      {accountCode: '1000', debitMinor: 6000},
      {accountCode: '3000', creditMinor: 6000},
    ]}),
    /already exists for this source, but its currency or financial entries differ/
  );
  assert.equal(
    (db.prepare('SELECT COUNT(*) AS count FROM financial_journals WHERE source_type = ? AND source_id = ?')
      .get(input.sourceType, input.sourceId) as {count: number}).count,
    1,
  );
});

test('seller payout approval requires a clean ledger reconciliation', () => {
  assert.doesNotThrow(() => finance.assertLedgerReadyForPayout());
  db.prepare(
    `INSERT INTO financial_journals (journal_number, journal_type, source_type, source_id, currency_code, memo, status)
     VALUES ('JRN-PHASE12-DRAFT', 'diagnostic_draft', 'phase12_test', 'draft-source', 'BDT', 'Unposted draft test', 'draft')`
  ).run();
  assert.equal(finance.getLedgerReconciliation().orphanDraftJournals, 1);
  assert.throws(() => finance.assertLedgerReadyForPayout(), /Seller payout approval\/payment is locked/);
  db.prepare("DELETE FROM financial_journals WHERE journal_number = 'JRN-PHASE12-DRAFT'").run();
  assert.doesNotThrow(() => finance.assertLedgerReadyForPayout());
});

test('Phase 12 migration installs direct-SQL financial identity guards', () => {
  const migration = db.prepare('SELECT name FROM schema_migrations WHERE id = 16').get() as {name: string} | undefined;
  assert.equal(migration?.name, 'financial_identity_guards');
  const triggerNames = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'").all() as Array<{name: string}>).map((row) => row.name);
  for (const name of [
    'trg_order_financial_amounts_immutable',
    'trg_order_payment_identity_immutable',
    'trg_order_items_no_insert_after_financial_start',
    'trg_order_items_no_update_after_financial_start',
    'trg_order_items_no_delete_after_financial_start',
  ]) assert.ok(triggerNames.includes(name), `Missing ${name}`);
});
