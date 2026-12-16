import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {normalizeBdPhone} from '../server/src/utils/phone.ts';

const testDbPath = path.join(os.tmpdir(), `albazar-test-${process.pid}.db`);
process.env.DB_PATH = testDbPath;
const [{round2, toMinorUnits, fromMinorUnits}, {getOrderStatusEffect}, {db}, {runMigrations}] = await Promise.all([
  import('../server/src/utils/orderCalc.ts'),
  import('../server/src/utils/orderTransitions.ts'),
  import('../server/src/db/database.ts'),
  import('../server/src/db/schema.ts'),
]);
runMigrations();
const loginAttempts = await import('../server/src/services/loginAttempts.ts');

test('Bangladeshi phone numbers normalize consistently', () => {
  assert.equal(normalizeBdPhone('01712345678'), '01712345678');
  assert.equal(normalizeBdPhone('+8801712345678'), '01712345678');
  assert.equal(normalizeBdPhone('8801712345678'), '01712345678');
  assert.equal(normalizeBdPhone('12345'), null);
});

test('failed-login lockout increments serialize and reset after expiry for customer and seller accounts', async () => {
  const userId = Number(db.prepare(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ('Lockout Test User', 'lockout-customer@example.test', 'test-hash', 'customer')`
  ).run().lastInsertRowid);
  const sellerId = Number(db.prepare(
    `INSERT INTO sellers (full_name, email, phone, password_hash)
     VALUES ('Lockout Test Seller', 'lockout-seller@example.test', '01711112222', 'test-hash')`
  ).run().lastInsertRowid);
  const baseTime = Date.parse('2026-12-16T00:00:00.000Z');

  for (let index = 1; index < 5; index += 1) {
    const result = await loginAttempts.recordFailedLoginAttempt('customer', userId, baseTime + index);
    assert.equal(result.attempts, index);
    assert.equal(result.lockedUntil, null);
  }
  const fifth = await loginAttempts.recordFailedLoginAttempt('customer', userId, baseTime + 5);
  assert.equal(fifth.attempts, 5);
  assert.ok(fifth.newlyLocked);
  assert.ok(fifth.lockedUntil);

  const duringLock = await loginAttempts.recordFailedLoginAttempt('customer', userId, baseTime + 6);
  assert.equal(duringLock.attempts, 5);
  assert.equal(duringLock.lockedUntil, fifth.lockedUntil);
  assert.equal(duringLock.newlyLocked, false);

  const afterExpiry = await loginAttempts.recordFailedLoginAttempt(
    'customer', userId,
    Date.parse(fifth.lockedUntil!) + 1,
  );
  assert.equal(afterExpiry.attempts, 1);
  assert.equal(afterExpiry.lockedUntil, null);

  for (let index = 1; index <= 5; index += 1) {
    const result = await loginAttempts.recordFailedLoginAttempt('seller', sellerId, baseTime + index);
    assert.equal(result.attempts, index);
    assert.equal(Boolean(result.lockedUntil), index === 5);
  }
});

test('currency calculations round to two decimal places', () => {
  assert.equal(round2(10.005), 10.01);
  assert.equal(round2(10.004), 10);
  assert.equal(round2(-1.236), -1.24);
});

test('minor-unit conversion rejects unsafe financial values', () => {
  assert.equal(toMinorUnits(12.34), 1234);
  assert.equal(toMinorUnits(1.005), 101);
  assert.equal(fromMinorUnits(1234), 12.34);
  assert.throws(() => toMinorUnits(Number.NaN), /finite number/);
  assert.throws(() => fromMinorUnits(Number.MAX_SAFE_INTEGER + 1), /safe integer/);
});



test('order status transitions enforce the full fulfillment lifecycle and inventory effects', () => {
  assert.equal(getOrderStatusEffect('pending', 'confirmed'), 'none');
  assert.equal(getOrderStatusEffect('pending', 'cancelled'), 'cancel');
  assert.equal(getOrderStatusEffect('confirmed', 'packed'), 'none');
  assert.equal(getOrderStatusEffect('packed', 'out_for_delivery'), 'none');
  assert.equal(getOrderStatusEffect('out_for_delivery', 'delivered'), 'none');
  assert.equal(getOrderStatusEffect('cancelled', 'pending'), 'reactivate');
  assert.equal(getOrderStatusEffect('cancelled', 'confirmed'), 'reactivate');
  assert.equal(getOrderStatusEffect('delivered', 'returned'), 'return');
  assert.equal(getOrderStatusEffect('delivered', 'delivered'), 'none');
  assert.equal(getOrderStatusEffect('returned', 'returned'), 'none');

  assert.throws(() => getOrderStatusEffect('pending', 'packed'), /can only move to confirmed/);
  assert.throws(() => getOrderStatusEffect('pending', 'delivered'), /can only move to confirmed/);
  assert.throws(() => getOrderStatusEffect('confirmed', 'delivered'), /can only move to packed/);
  assert.throws(() => getOrderStatusEffect('packed', 'delivered'), /can only move to out for delivery/);
  assert.throws(() => getOrderStatusEffect('returned', 'confirmed'), /final and cannot be reopened/);
  assert.throws(() => getOrderStatusEffect('packed', 'returned'), /Only delivered orders/);
  assert.throws(() => getOrderStatusEffect('out_for_delivery', 'cancelled'), /already dispatched/);
  assert.throws(() => getOrderStatusEffect('cancelled', 'delivered'), /only be reopened as pending or confirmed/);
  assert.throws(() => getOrderStatusEffect('delivered', 'cancelled'), /can only transition to returned/);
});

test('database migrations create idempotency storage and supporting indexes', () => {
  const columns = db.pragma('table_info(idempotency_keys)') as Array<{name: string}>;
  assert.deepEqual(columns.map((column) => column.name), [
    'scope', 'request_key', 'request_hash', 'response_json', 'http_status', 'created_at', 'expires_at',
  ]);
  const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?").get('idx_idempotency_expiry');
  assert.ok(indexes);
  const applied = db.prepare('SELECT name FROM schema_migrations WHERE id = 6').get() as {name: string};
  assert.equal(applied.name, 'checkout_controls_and_idempotency');
  const financialMigration = db.prepare('SELECT name FROM schema_migrations WHERE id = 7').get() as {name: string};
  assert.equal(financialMigration.name, 'integer_money_and_double_entry_financial_ledger');
  const operationsMigration = db.prepare('SELECT name FROM schema_migrations WHERE id = 8').get() as {name: string};
  assert.equal(operationsMigration.name, 'customer_refunds_and_shipment_operations');
  const refundGuardsMigration = db.prepare('SELECT name FROM schema_migrations WHERE id = 9').get() as {name: string};
  assert.equal(refundGuardsMigration.name, 'refund_request_serialization_and_reference_integrity');
  const trustSafetyMigration = db.prepare('SELECT name FROM schema_migrations WHERE id = 10').get() as {name: string};
  assert.equal(trustSafetyMigration.name, 'reviews_support_disputes_and_risk_controls');
});

const finance = await import('../server/src/services/finance.ts');

test('financial migrations create integer minor-unit mirrors and enforce mirror triggers', () => {
  const cols = db.pragma('table_info(orders)') as Array<{name: string}>;
  assert.ok(cols.some((c) => c.name === 'total_amount_minor'));
  assert.ok(cols.some((c) => c.name === 'currency_code'));
  const insert = db.prepare(
    `INSERT INTO products (name, slug, sku, price, discount_price, extra_fee, stock_quantity)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run('Finance test product', 'finance-test-product', 'FIN-TEST-001', 19.99, 17.5, 1.25, 10);
  const product = db.prepare('SELECT price_minor, discount_price_minor, extra_fee_minor FROM products WHERE id = ?').get(insert.lastInsertRowid) as {
    price_minor: number; discount_price_minor: number; extra_fee_minor: number;
  };
  assert.deepEqual(product, {price_minor: 1999, discount_price_minor: 1750, extra_fee_minor: 125});
  db.prepare('UPDATE products SET price = ? WHERE id = ?').run(21.35, insert.lastInsertRowid);
  assert.equal((db.prepare('SELECT price_minor FROM products WHERE id = ?').get(insert.lastInsertRowid) as {price_minor: number}).price_minor, 2135);
});

test('double-entry journals must balance and posted entries are immutable', () => {
  const id = finance.postJournal({
    journalType: 'test_journal', sourceType: 'test', sourceId: 'balanced-1', currencyCode: 'BDT',
    memo: 'Unit test balanced journal', actor: {role: 'system'},
    entries: [
      {accountCode: '1000', debitMinor: 1234},
      {accountCode: '3000', creditMinor: 1234},
    ],
  });
  const posted = db.prepare('SELECT status FROM financial_journals WHERE id = ?').get(id) as {status: string};
  assert.equal(posted.status, 'posted');
  assert.throws(() => finance.postJournal({
    journalType: 'bad_journal', sourceType: 'test', sourceId: 'unbalanced-1', currencyCode: 'BDT',
    memo: 'Unbalanced journal must be rejected', entries: [
      {accountCode: '1000', debitMinor: 100},
      {accountCode: '3000', creditMinor: 99},
    ],
  }), /not balanced/);
  const entry = db.prepare('SELECT id FROM financial_entries WHERE journal_id = ? LIMIT 1').get(id) as {id: number};
  assert.throws(() => db.prepare('UPDATE financial_entries SET debit_minor = debit_minor + 1 WHERE id = ?').run(entry.id), /immutable/);
  assert.throws(() => db.prepare('DELETE FROM financial_journals WHERE id = ?').run(id), /cannot be deleted/);
});

test('delivered order, COD collection and return events post balanced immutable journals', () => {
  const sellerId = Number(db.prepare(
    `INSERT INTO sellers (full_name, email, phone, password_hash, status)
     VALUES ('Ledger Test Seller', 'ledger-seller@example.test', '01700000002', 'test-hash', 'approved')`
  ).run().lastInsertRowid);
  const shopId = Number(db.prepare(
    `INSERT INTO shops (seller_id, name, slug, status, currency_code)
     VALUES (?, 'Ledger Test Shop', 'ledger-test-shop', 'active', 'BDT')`
  ).run(sellerId).lastInsertRowid);
  const orderId = Number(db.prepare(
    `INSERT INTO orders (
      order_number, shop_id, shop_name, customer_name, customer_phone,
      delivery_zone_name, delivery_address, payment_method, status,
      subtotal, discount_amount, tax_amount, delivery_charge, service_fee,
      total_amount, platform_commission, seller_net_amount
    ) VALUES ('LEDGER-ORDER-001', ?, 'Ledger Test Shop', 'Test Customer', '01700000003',
      'Test Zone', 'Test Address', 'Cash on Delivery', 'pending',
      1000, 0, 0, 0, 0, 1000, 50, 950)`
  ).run(shopId).lastInsertRowid);
  db.prepare("UPDATE orders SET status = 'delivered' WHERE id = ?").run(orderId);
  const deliveryJournal = finance.postOrderDeliveryJournal(orderId, {role: 'system'});
  assert.ok(deliveryJournal);
  assert.equal(finance.getSellerPayableMinor(sellerId, shopId, 'BDT'), 95000);

  finance.postCodCollectionJournal(orderId, {role: 'admin'});
  db.prepare('UPDATE orders SET cash_collected = 1 WHERE id = ?').run(orderId);
  db.prepare("UPDATE orders SET status = 'returned' WHERE id = ?").run(orderId);
  finance.postOrderReturnJournal(orderId, {role: 'admin'});

  const refundAccount = db.prepare(
    `SELECT COALESCE(SUM(e.credit_minor - e.debit_minor), 0) AS amount
     FROM financial_entries e JOIN financial_accounts a ON a.id = e.account_id
     WHERE a.code = '2010'`
  ).get() as {amount: number};
  assert.equal(refundAccount.amount, 100000);
  const journalCheck = db.prepare(
    `SELECT COUNT(*) AS c FROM (
      SELECT j.id FROM financial_journals j JOIN financial_entries e ON e.journal_id = j.id
      WHERE j.status = 'posted' GROUP BY j.id
      HAVING SUM(e.debit_minor) != SUM(e.credit_minor)
    )`
  ).get() as {c: number};
  assert.equal(journalCheck.c, 0);
});

test('seller payout requests reserve available balance and posting debits seller payable', () => {
  const sellerId = Number(db.prepare(
    `INSERT INTO sellers (full_name, email, phone, password_hash, status)
     VALUES ('Payout Test Seller', 'payout-seller@example.test', '01700000004', 'test-hash', 'approved')`
  ).run().lastInsertRowid);
  const shopId = Number(db.prepare(
    `INSERT INTO shops (seller_id, name, slug, status, currency_code)
     VALUES (?, 'Payout Test Shop', 'payout-test-shop', 'active', 'BDT')`
  ).run(sellerId).lastInsertRowid);
  finance.postJournal({
    journalType: 'seller_earning_test', sourceType: 'test_seller', sourceId: sellerId, currencyCode: 'BDT', memo: 'Create seller payable for payout test',
    entries: [
      {accountCode: '1010', debitMinor: 10000},
      {accountCode: '2000', creditMinor: 10000, sellerId, shopId},
    ],
  });
  const requestId = finance.createSellerPayoutRequest({
    sellerId, shopId, amountMinor: 6000, currencyCode: 'BDT', payoutMethod: 'mobile_financial_service', sellerNote: 'Test request',
    idempotencyKey: 'payout-request-test-0001', requestHash: 'same-hash',
  });
  assert.equal(finance.createSellerPayoutRequest({
    sellerId, shopId, amountMinor: 6000, currencyCode: 'BDT', payoutMethod: 'mobile_financial_service', sellerNote: 'Test request',
    idempotencyKey: 'payout-request-test-0001', requestHash: 'same-hash',
  }), requestId);
  assert.throws(() => finance.createSellerPayoutRequest({
    sellerId, shopId, amountMinor: 5000, currencyCode: 'BDT', payoutMethod: 'bank_transfer', sellerNote: 'Changed',
    idempotencyKey: 'payout-request-test-0001', requestHash: 'different-hash',
  }), /already used for a different payout request/);
  assert.equal(finance.getReservedPayoutMinor(sellerId, shopId, 'BDT'), 6000);
  assert.throws(() => finance.createSellerPayoutRequest({
    sellerId, shopId, amountMinor: 5000, currencyCode: 'BDT', payoutMethod: 'bank_transfer', sellerNote: '',
    idempotencyKey: 'payout-request-test-0002', requestHash: 'another-hash',
  }), /exceeds the available payable balance/);
  db.prepare("UPDATE seller_payout_requests SET status = 'approved' WHERE id = ?").run(requestId);
  finance.postSellerPayoutJournal(requestId, {role: 'admin'});
  db.prepare("UPDATE seller_payout_requests SET status = 'paid', external_reference = 'MANUAL-TRANSFER-TEST', paid_at = datetime('now') WHERE id = ?").run(requestId);
  assert.equal(finance.getSellerPayableMinor(sellerId, shopId, 'BDT'), 4000);
  assert.throws(() => db.prepare("UPDATE seller_payout_requests SET status = 'requested' WHERE id = ?").run(requestId), /Invalid payout request status transition/);
});

test('legacy seller delivery requires an evidence-backed opening balance reconciliation', () => {
  const sellerId = Number(db.prepare(
    `INSERT INTO sellers (full_name, email, phone, password_hash, status)
     VALUES ('Opening Balance Seller', 'opening-seller@example.test', '01700000005', 'test-hash', 'approved')`
  ).run().lastInsertRowid);
  const shopId = Number(db.prepare(
    `INSERT INTO shops (seller_id, name, slug, status, currency_code)
     VALUES (?, 'Opening Balance Shop', 'opening-balance-shop', 'active', 'BDT')`
  ).run(sellerId).lastInsertRowid);
  db.prepare(
    `INSERT INTO orders (
      order_number, shop_id, shop_name, customer_name, customer_phone,
      delivery_zone_name, delivery_address, payment_method, status,
      subtotal, discount_amount, tax_amount, delivery_charge, service_fee,
      total_amount, platform_commission, seller_net_amount
    ) VALUES ('OPENING-LEGACY-001', ?, 'Opening Balance Shop', 'Old Customer', '01700000006',
      'Old Zone', 'Old Address', 'Cash on Delivery', 'delivered',
      100, 0, 0, 0, 0, 100, 5, 95)`
  ).run(shopId);
  const candidate = finance.getOpeningBalanceCandidates().find((row) => row.shop_id === shopId);
  assert.ok(candidate);
  assert.equal(candidate?.legacy_order_count, 1);
  assert.equal(finance.getLedgerReconciliation().legacyDeliveredOrdersNotPosted, 1);
  const adminId = Number(db.prepare(
    `INSERT INTO users (name, email, password_hash, role, permissions)
     VALUES ('Finance Test Admin', 'finance-admin@example.test', 'test-hash', 'admin', '["*"]')`
  ).run().lastInsertRowid);
  const recordId = db.transaction(() => finance.createSellerOpeningBalance({
    sellerId, shopId, amountMinor: 8000, currencyCode: 'BDT', legacyOrderCount: 1,
    evidenceReference: 'SELLER-STATEMENT-2026-12', adminNote: 'Verified after comparing prior transfers.', adminId,
  })).immediate();
  assert.ok(recordId > 0);
  assert.equal(finance.getSellerPayableMinor(sellerId, shopId, 'BDT'), 8000);
  assert.equal(finance.getLedgerReconciliation().legacyDeliveredOrdersNotPosted, 0);
  assert.throws(() => db.prepare('UPDATE seller_opening_balances SET amount_minor = 1 WHERE id = ?').run(recordId), /immutable/);
  assert.throws(() => finance.createSellerOpeningBalance({
    sellerId, shopId, amountMinor: 0, currencyCode: 'BDT', legacyOrderCount: 1,
    evidenceReference: 'DUPLICATE', adminNote: '', adminId,
  }), /Legacy delivered-order set changed|already been recorded/);
});

const refunds = await import('../server/src/services/refunds.ts');
const shipmentService = await import('../server/src/services/shipments.ts');

test('refund approval respects payout reservations and partial refund plus return accounting settles exactly once', () => {
  const customerId = Number(db.prepare(
    `INSERT INTO users (name, email, password_hash, role, permissions)
     VALUES ('Refund Test Customer', 'refund-customer@example.test', 'test-hash', 'customer', '[]')`
  ).run().lastInsertRowid);
  const adminId = Number(db.prepare(
    `INSERT INTO users (name, email, password_hash, role, permissions)
     VALUES ('Refund Test Admin', 'refund-admin@example.test', 'test-hash', 'admin', '["*"]')`
  ).run().lastInsertRowid);
  const sellerId = Number(db.prepare(
    `INSERT INTO sellers (full_name, email, phone, password_hash, status)
     VALUES ('Refund Test Seller', 'refund-seller@example.test', '01700000008', 'test-hash', 'approved')`
  ).run().lastInsertRowid);
  const shopId = Number(db.prepare(
    `INSERT INTO shops (seller_id, name, slug, status, currency_code)
     VALUES (?, 'Refund Test Shop', 'refund-test-shop', 'active', 'BDT')`
  ).run(sellerId).lastInsertRowid);
  const orderId = Number(db.prepare(
    `INSERT INTO orders (
      order_number, user_id, shop_id, shop_name, customer_name, customer_phone,
      delivery_zone_name, delivery_address, payment_method, status,
      subtotal, discount_amount, tax_amount, delivery_charge, service_fee,
      total_amount, platform_commission, seller_net_amount
    ) VALUES ('REFUND-ORDER-001', ?, ?, 'Refund Test Shop', 'Refund Customer', '01700000009',
      'Test Zone', 'Test Address', 'Cash on Delivery', 'pending',
      100, 0, 0, 0, 0, 100, 10, 90)`
  ).run(customerId, shopId).lastInsertRowid);
  db.prepare("UPDATE orders SET status = 'delivered' WHERE id = ?").run(orderId);
  finance.postOrderDeliveryJournal(orderId, {role: 'system'});
  finance.postCodCollectionJournal(orderId, {role: 'admin'});
  db.prepare('UPDATE orders SET cash_collected = 1 WHERE id = ?').run(orderId);

  const payoutId = finance.createSellerPayoutRequest({
    sellerId, shopId, amountMinor: 8000, currencyCode: 'BDT', payoutMethod: 'bank_transfer',
    sellerNote: 'Reservation test', idempotencyKey: 'refund-payout-reserve-001', requestHash: 'refund-payout-hash',
  });
  const requestId = refunds.createRefundRequest({
    orderId, userId: customerId, amountMinor: 2500, reasonCode: 'damaged_item',
    customerNote: 'Partial refund test', idempotencyKey: 'refund-request-partial-001', requestHash: 'refund-request-hash-1',
  });
  assert.equal(refunds.createRefundRequest({
    orderId, userId: customerId, amountMinor: 2500, reasonCode: 'damaged_item',
    customerNote: 'Partial refund test', idempotencyKey: 'refund-request-partial-001', requestHash: 'refund-request-hash-1',
  }), requestId);
  assert.throws(() => db.transaction(() => {
    db.prepare("UPDATE orders SET status = 'returned' WHERE id = ?").run(orderId);
    finance.postOrderReturnJournal(orderId, {role: 'admin'});
  }).immediate(), /reserved for an outstanding payout/);
  assert.equal((db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId) as {status: string}).status, 'delivered');
  assert.throws(() => refunds.reviewRefundRequest({
    requestId, action: 'approve', adminId, adminName: 'Refund Test Admin', adminNote: 'Attempt while payout is reserved',
  }), /reserved for an existing payout/);
  assert.equal((db.prepare('SELECT status FROM order_refund_requests WHERE id = ?').get(requestId) as {status: string}).status, 'requested');
  db.prepare("UPDATE seller_payout_requests SET status = 'rejected', reviewed_by_admin_id = ?, reviewed_at = datetime('now') WHERE id = ?")
    .run(adminId, payoutId);
  assert.equal(refunds.reviewRefundRequest({
    requestId, action: 'approve', adminId, adminName: 'Refund Test Admin', adminNote: 'Approved after payout reservation released',
  }), 'approved');
  assert.equal(refunds.reviewRefundRequest({
    requestId, action: 'mark_paid', adminId, adminName: 'Refund Test Admin', adminNote: 'Recorded manual transfer',
    refundMethod: 'bank_transfer', externalReference: 'REFUND-TRANSFER-001',
  }), 'paid');

  db.prepare("UPDATE orders SET status = 'returned' WHERE id = ?").run(orderId);
  finance.postOrderReturnJournal(orderId, {role: 'admin'});
  const secondRequestId = refunds.createRefundRequest({
    orderId, userId: customerId, amountMinor: 7500, reasonCode: 'quality_issue',
    customerNote: 'Remaining return amount', idempotencyKey: 'refund-request-return-002', requestHash: 'refund-request-hash-2',
  });
  assert.equal(refunds.reviewRefundRequest({
    requestId: secondRequestId, action: 'approve', adminId, adminName: 'Refund Test Admin', adminNote: 'Approved against return liability',
  }), 'approved');
  assert.equal(refunds.reviewRefundRequest({
    requestId: secondRequestId, action: 'mark_paid', adminId, adminName: 'Refund Test Admin', adminNote: 'Recorded final refund',
    refundMethod: 'cash', externalReference: 'REFUND-CASH-002',
  }), 'paid');

  const refundLiability = db.prepare(
    `SELECT COALESCE(SUM(e.credit_minor - e.debit_minor), 0) AS balance
     FROM financial_entries e JOIN financial_accounts a ON a.id = e.account_id
     JOIN financial_journals j ON j.id = e.journal_id
     WHERE a.code = '2010' AND j.status = 'posted' AND e.currency_code = 'BDT'
       AND ((j.source_type = 'order' AND j.source_id = ?) OR
         (j.source_type = 'refund_request' AND CAST(j.source_id AS INTEGER) IN
           (SELECT id FROM order_refund_requests WHERE order_id = ?)))`
  ).get(String(orderId), orderId) as {balance: number};
  assert.equal(refundLiability.balance, 0);
  assert.equal(finance.getSellerPayableMinor(sellerId, shopId, 'BDT'), 0);
  const unbalanced = db.prepare(
    `SELECT COUNT(*) AS c FROM (
      SELECT j.id FROM financial_journals j JOIN financial_entries e ON e.journal_id = j.id
      WHERE j.status = 'posted' GROUP BY j.id
      HAVING SUM(e.debit_minor) != SUM(e.credit_minor)
    )`
  ).get() as {c: number};
  assert.equal(unbalanced.c, 0);
});

test('shipment status rules and append-only migration protections are enforced', () => {
  const columns = db.pragma('table_info(order_shipments)') as Array<{name: string}>;
  assert.ok(columns.some((column) => column.name === 'tracking_number'));
  const applied = db.prepare('SELECT name FROM schema_migrations WHERE id = 8').get() as {name: string};
  assert.equal(applied.name, 'customer_refunds_and_shipment_operations');
  assert.doesNotThrow(() => shipmentService.assertShipmentTransition('label_created', 'picked_up'));
  assert.doesNotThrow(() => shipmentService.assertShipmentTransition('picked_up', 'in_transit'));
  assert.throws(() => shipmentService.assertShipmentTransition('label_created', 'delivered'), /cannot move/);
  const orderId = Number(db.prepare(
    `INSERT INTO orders (
      order_number, customer_name, customer_phone, delivery_zone_name, delivery_address,
      payment_method, status, subtotal, discount_amount, tax_amount, delivery_charge, total_amount
    ) VALUES ('SHIPMENT-ORDER-001', 'Shipment Customer', '01700000010', 'Zone', 'Address',
      'Cash on Delivery', 'confirmed', 100, 0, 0, 0, 100)`
  ).run().lastInsertRowid);
  const shipmentId = Number(db.prepare(
    `INSERT INTO order_shipments (order_id, carrier_name, tracking_number, tracking_url)
     VALUES (?, 'Local Carrier', 'TRACK-TEST-001', 'https://tracking.example.test/001')`
  ).run(orderId).lastInsertRowid);
  const eventId = Number(db.prepare(
    `INSERT INTO shipment_events (shipment_id, status, note, source, event_key)
     VALUES (?, 'label_created', 'Shipment registered', 'admin', 'shipment-event-test-001')`
  ).run(shipmentId).lastInsertRowid);
  assert.throws(() => db.prepare("UPDATE order_shipments SET status = 'delivered' WHERE id = ?").run(shipmentId), /Invalid shipment status transition|before the order delivery journal/);
  db.prepare("UPDATE order_shipments SET status = 'picked_up' WHERE id = ?").run(shipmentId);
  assert.throws(() => db.prepare("UPDATE order_shipments SET tracking_number = 'TAMPERED' WHERE id = ?").run(shipmentId), /locked after pickup/);
  assert.throws(() => db.prepare("UPDATE order_shipments SET tracking_url = 'http://tracking.example.test/unsafe' WHERE id = ?").run(shipmentId), /CHECK constraint failed/);
  db.prepare("UPDATE order_shipments SET status = 'in_transit' WHERE id = ?").run(shipmentId);
  db.prepare("UPDATE order_shipments SET status = 'out_for_delivery' WHERE id = ?").run(shipmentId);
  assert.throws(() => db.prepare("UPDATE order_shipments SET status = 'delivered' WHERE id = ?").run(shipmentId), /before the order delivery journal is posted/);
  assert.throws(() => db.prepare('UPDATE shipment_events SET note = ? WHERE id = ?').run('tampered', eventId), /immutable/);
  assert.throws(() => db.prepare('DELETE FROM shipment_events WHERE id = ?').run(eventId), /cannot be deleted/);
  assert.throws(() => db.prepare('DELETE FROM order_shipments WHERE id = ?').run(shipmentId), /cannot be deleted/);
});


test('database-level refund policy guards serialize reservations and preserve nullable audit references', () => {
  const originalSettings = new Map<string, string | null>();
  for (const [key, value] of [
    ['refunds_enabled', 'true'],
    ['refund_window_days', '30'],
    ['refund_max_requests_per_order', '5'],
  ]) {
    const previous = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as {value: string} | undefined;
    originalSettings.set(key, previous?.value ?? null);
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  const customerId = Number(db.prepare(
    `INSERT INTO users (name, email, password_hash, role, permissions)
     VALUES ('Refund Policy Customer', 'refund-policy-customer@example.test', 'test-hash', 'customer', '[]')`
  ).run().lastInsertRowid);
  const orderId = Number(db.prepare(
    `INSERT INTO orders (
      order_number, user_id, customer_name, customer_phone, delivery_zone_name, delivery_address,
      status, subtotal, total_amount, total_amount_minor, created_at
    ) VALUES ('REFUND-POLICY-ORDER', ?, 'Policy Customer', '01700000011', 'Zone', 'Address',
      'delivered', 100, 100, 10000, datetime('now'))`
  ).run(customerId).lastInsertRowid);
  const insertRefund = db.prepare(
    `INSERT INTO order_refund_requests (
      refund_number, order_id, user_id, amount_minor, currency_code, reason_code, idempotency_key, request_hash
    ) VALUES (?, ?, ?, ?, 'BDT', 'other', ?, ?)`
  );
  insertRefund.run('RFD-POLICY-001', orderId, customerId, 4000, 'refund-policy-key-0001', 'policy-hash-1');
  insertRefund.run('RFD-POLICY-002', orderId, customerId, 4000, 'refund-policy-key-0002', 'policy-hash-2');
  assert.throws(() => insertRefund.run(
    'RFD-POLICY-003', orderId, customerId, 3000, 'refund-policy-key-0003', 'policy-hash-3'
  ), /Refund reservations exceed order total/);

  db.prepare("UPDATE settings SET value = 'false' WHERE key = 'refunds_enabled'").run();
  assert.throws(() => insertRefund.run(
    'RFD-POLICY-DISABLED', orderId, customerId, 100, 'refund-policy-key-0004', 'policy-hash-4'
  ), /refund requests are disabled/);
  db.prepare("UPDATE settings SET value = 'true' WHERE key = 'refunds_enabled'").run();
  db.prepare("UPDATE settings SET value = '2' WHERE key = 'refund_max_requests_per_order'").run();
  assert.throws(() => insertRefund.run(
    'RFD-POLICY-LIMIT', orderId, customerId, 100, 'refund-policy-key-0005', 'policy-hash-5'
  ), /Maximum refund requests per order reached/);
  db.prepare("UPDATE settings SET value = '5' WHERE key = 'refund_max_requests_per_order'").run();
  db.prepare("UPDATE settings SET value = '1' WHERE key = 'refund_window_days'").run();

  const oldOrderId = Number(db.prepare(
    `INSERT INTO orders (
      order_number, user_id, customer_name, customer_phone, delivery_zone_name, delivery_address,
      status, subtotal, total_amount, total_amount_minor, created_at
    ) VALUES ('REFUND-POLICY-OLD', ?, 'Policy Customer', '01700000011', 'Zone', 'Address',
      'delivered', 10, 10, 1000, datetime('now', '-3 days'))`
  ).run(customerId).lastInsertRowid);
  assert.throws(() => insertRefund.run(
    'RFD-POLICY-OLD', oldOrderId, customerId, 500, 'refund-policy-key-0006', 'policy-hash-6'
  ), /Refund request window has expired/);

  const sellerId = Number(db.prepare(
    `INSERT INTO sellers (full_name, email, phone, password_hash, status)
     VALUES ('FK Reference Seller', 'fk-reference-seller@example.test', '01700000012', 'test-hash', 'approved')`
  ).run().lastInsertRowid);
  const shopId = Number(db.prepare(
    `INSERT INTO shops (seller_id, name, slug, status)
     VALUES (?, 'FK Reference Shop', 'fk-reference-shop', 'active')`
  ).run(sellerId).lastInsertRowid);
  const adminId = Number(db.prepare(
    `INSERT INTO users (name, email, password_hash, role, permissions)
     VALUES ('FK Reference Admin', 'fk-reference-admin@example.test', 'test-hash', 'admin', '["*"]')`
  ).run().lastInsertRowid);
  db.prepare(
    `INSERT INTO seller_opening_balances (seller_id, shop_id, amount_minor, evidence_reference, reconciled_by_admin_id)
     VALUES (?, ?, 0, 'BANK-STATEMENT-FK-001', ?)`
  ).run(sellerId, shopId, adminId);
  db.prepare('DELETE FROM users WHERE id = ?').run(adminId);
  assert.equal((db.prepare('SELECT reconciled_by_admin_id FROM seller_opening_balances WHERE shop_id = ?').get(shopId) as {reconciled_by_admin_id: number | null}).reconciled_by_admin_id, null);

  db.prepare('DELETE FROM users WHERE id = ?').run(customerId);
  assert.equal((db.prepare('SELECT user_id FROM order_refund_requests WHERE order_id = ? LIMIT 1').get(orderId) as {user_id: number | null}).user_id, null);

  for (const [key, value] of originalSettings) {
    if (value === null) db.prepare('DELETE FROM settings WHERE key = ?').run(key);
    else db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(value, key);
  }
  assert.equal((db.pragma('quick_check') as Array<{quick_check: string}>)[0].quick_check, 'ok');
  assert.deepEqual(db.pragma('foreign_key_check'), []);
});

// Clean up on process exit rather than in a root-level test.after hook: top-level awaits split the
// run, and some Node 22 releases fire root hooks before the last tests, closing the shared database early.
process.once('exit', () => {
  try { db.close(); } catch { /* already closed */ }
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${testDbPath}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
});
