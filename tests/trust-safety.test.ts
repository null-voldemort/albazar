import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const testDbPath = path.join(os.tmpdir(), `albazar-trust-test-${process.pid}.db`);
process.env.DB_PATH = testDbPath;
const [{db}, {runMigrations}] = await Promise.all([
  import('../server/src/db/database.ts'),
  import('../server/src/db/schema.ts'),
]);
runMigrations();

const customerId = Number(db.prepare(
  `INSERT INTO users(name,email,password_hash,role,permissions)
   VALUES ('Trust Customer','trust-customer@example.test','test-hash','customer','[]')`
).run().lastInsertRowid);
const adminId = Number(db.prepare(
  `INSERT INTO users(name,email,password_hash,role,permissions)
   VALUES ('Trust Admin','trust-admin@example.test','test-hash','admin','["*"]')`
).run().lastInsertRowid);
const sellerId = Number(db.prepare(
  `INSERT INTO sellers(full_name,email,phone,password_hash,status)
   VALUES ('Trust Seller','trust-seller@example.test','01700000991','test-hash','approved')`
).run().lastInsertRowid);
const shopId = Number(db.prepare(
  `INSERT INTO shops(seller_id,name,slug,status,currency_code)
   VALUES (?,'Trust Test Shop','trust-test-shop','active','BDT')`
).run(sellerId).lastInsertRowid);
const productId = Number(db.prepare(
  `INSERT INTO products(name,slug,sku,price,stock_quantity,shop_id)
   VALUES ('Trust Test Product','trust-test-product','TRUST-TEST-001',100,5,?)`
).run(shopId).lastInsertRowid);
const orderId = Number(db.prepare(
  `INSERT INTO orders(order_number,user_id,shop_id,shop_name,customer_name,customer_phone,
    delivery_zone_name,delivery_address,payment_method,status,subtotal,total_amount)
   VALUES ('TRUST-ORDER-001',?,?,'Trust Test Shop','Trust Customer','01700000992',
    'Test Zone','Test Address','Cash on Delivery','delivered',100,100)`
).run(customerId, shopId).lastInsertRowid);
const orderItemId = Number(db.prepare(
  `INSERT INTO order_items(order_id,product_id,shop_id,product_name,product_sku,unit_price,quantity,line_total)
   VALUES (?,?,?,'Trust Test Product','TRUST-TEST-001',100,1,100)`
).run(orderId, productId, shopId).lastInsertRowid);

function setSetting(key: string, value: string) {
  db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
}

 test('Phase 5 migration is installed and trust/safety tables are indexed', () => {
  const migration = db.prepare('SELECT name FROM schema_migrations WHERE id = 10').get() as {name: string} | undefined;
  assert.equal(migration?.name, 'reviews_support_disputes_and_risk_controls');
  for (const table of ['product_reviews','support_tickets','support_messages','support_ticket_events','order_disputes','risk_flags']) {
    assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table), `Missing ${table}`);
  }
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_disputes_one_active_order_item'").get());
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_support_ticket_reopen_policy'").get());
  assert.equal((db.pragma('foreign_key_check') as unknown[]).length, 0);
});

test('reviews require a delivered purchase, start pending, and preserve submitted evidence', () => {
  const insertReview = db.prepare(
    `INSERT INTO product_reviews(order_id,order_item_id,product_id,shop_id,seller_id,user_id,rating,title,review_text)
     VALUES (?,?,?,?,?,?,?,'Verified item','The item matched the listing and arrived in good condition.')`
  );
  assert.throws(() => insertReview.run(orderId, orderItemId, productId, shopId, sellerId, adminId, 5), /delivered purchase/);
  assert.throws(() => insertReview.run(orderId, orderItemId, productId, null, sellerId, customerId, 5), /correct seller/);
  const reviewId = Number(insertReview.run(orderId, orderItemId, productId, shopId, sellerId, customerId, 5).lastInsertRowid);
  assert.equal((db.prepare('SELECT status FROM product_reviews WHERE id=?').get(reviewId) as {status: string}).status, 'pending');
  assert.throws(() => db.prepare("UPDATE product_reviews SET status='hidden' WHERE id=?").run(reviewId), /Invalid review moderation transition/);
  db.prepare("UPDATE product_reviews SET status='published', moderated_by_admin_id=?, moderated_at=datetime('now') WHERE id=?").run(adminId, reviewId);
  assert.throws(() => db.prepare("UPDATE product_reviews SET review_text='Changed purchase evidence' WHERE id=?").run(reviewId), /immutable/);
  db.prepare("UPDATE product_reviews SET seller_response='Thank you for your feedback.' WHERE id=?").run(reviewId);
  assert.throws(() => db.prepare("UPDATE product_reviews SET seller_response='Changed response' WHERE id=?").run(reviewId), /added once/);
  assert.throws(() => db.prepare('DELETE FROM product_reviews WHERE id=?').run(reviewId), /cannot be deleted/);
});

test('support messages and ticket history are append-only and internal messages are admin-only', () => {
  setSetting('support_enabled','true');
  setSetting('support_max_open_tickets','1');
  const ticketId = Number(db.prepare(
    `INSERT INTO support_tickets(ticket_number,user_id,order_id,category,subject)
     VALUES ('SUP-TRUST-001',?,?,'order','Order assistance')`
  ).run(customerId, orderId).lastInsertRowid);
  const unrelatedCustomerId = Number(db.prepare(
    `INSERT INTO users(name,email,password_hash,role,permissions)
     VALUES ('Unrelated Customer','unrelated-trust-customer@example.test','test-hash','customer','[]')`
  ).run().lastInsertRowid);
  assert.throws(() => db.prepare(
    `INSERT INTO support_tickets(ticket_number,user_id,order_id,category,subject)
     VALUES ('SUP-TRUST-WRONG-OWNER',?,?,'order','Wrong order owner')`
  ).run(unrelatedCustomerId, orderId), /must belong to the ticket customer/);
  assert.throws(() => db.prepare(
    `INSERT INTO support_tickets(ticket_number,user_id,category,subject) VALUES ('SUP-TRUST-002',?,'general','Another ticket')`
  ).run(customerId), /Support request policy limit reached/);
  assert.throws(() => db.prepare(
    `INSERT INTO support_messages(ticket_id,sender_type,sender_id,body,is_internal) VALUES (?,'customer',?,'Private flag abuse',1)`
  ).run(ticketId, customerId), /CHECK constraint failed/);
  const publicMessageId = Number(db.prepare(
    `INSERT INTO support_messages(ticket_id,sender_type,sender_id,body) VALUES (?,'customer',?,'Please help with my order.')`
  ).run(ticketId, customerId).lastInsertRowid);
  const internalMessageId = Number(db.prepare(
    `INSERT INTO support_messages(ticket_id,sender_type,sender_id,body,is_internal) VALUES (?,'admin',?,'Internal case note.',1)`
  ).run(ticketId, adminId).lastInsertRowid);
  const customerVisible = db.prepare('SELECT id FROM support_messages WHERE ticket_id=? AND is_internal=0 ORDER BY id').all(ticketId) as Array<{id: number}>;
  assert.deepEqual(customerVisible.map((row) => row.id), [publicMessageId]);
  assert.throws(() => db.prepare("UPDATE support_messages SET body='Edited' WHERE id=?").run(publicMessageId), /immutable/);
  assert.throws(() => db.prepare('DELETE FROM support_messages WHERE id=?').run(internalMessageId), /cannot be deleted/);
  assert.throws(() => db.prepare('DELETE FROM support_tickets WHERE id=?').run(ticketId), /cannot be deleted/);
  db.prepare("UPDATE support_tickets SET status='resolved' WHERE id=?").run(ticketId);
  const secondTicketId = Number(db.prepare(
    `INSERT INTO support_tickets(ticket_number,user_id,category,subject)
     VALUES ('SUP-TRUST-003',?,'general','Second open case')`
  ).run(customerId).lastInsertRowid);
  assert.throws(() => db.prepare("UPDATE support_tickets SET status='open' WHERE id=?").run(ticketId), /Support request policy limit reached/);
  db.prepare("UPDATE support_tickets SET status='closed' WHERE id=?").run(secondTicketId);
  db.prepare("UPDATE support_tickets SET status='open' WHERE id=?").run(ticketId);
  db.prepare("UPDATE support_tickets SET status='closed' WHERE id=?").run(ticketId);
  assert.throws(() => db.prepare("UPDATE support_tickets SET status='open' WHERE id=?").run(ticketId), /Invalid support ticket status transition/);
});

test('disputes require a customer-owned delivered order and retain immutable evidence', () => {
  const insertDispute = db.prepare(
    `INSERT INTO order_disputes(dispute_number,order_id,order_item_id,customer_user_id,shop_id,seller_id,reason_code,description)
     VALUES (?, ?, ?, ?, ?, ?, 'quality_issue', 'The item quality differs from the listing description.')`
  );
  assert.throws(() => insertDispute.run('DSP-TRUST-BAD', orderId, orderItemId, adminId, shopId, sellerId), /customer own delivered order/);
  assert.throws(() => insertDispute.run('DSP-TRUST-WRONG-SHOP', orderId, orderItemId, customerId, null, sellerId), /matching item/);
  const disputeId = Number(insertDispute.run('DSP-TRUST-001', orderId, orderItemId, customerId, shopId, sellerId).lastInsertRowid);
  assert.throws(() => insertDispute.run('DSP-TRUST-DUP', orderId, orderItemId, customerId, shopId, sellerId), /UNIQUE constraint failed/);
  assert.throws(() => db.prepare("UPDATE order_disputes SET description='Altered evidence that should never be accepted.' WHERE id=?").run(disputeId), /immutable/);
  db.prepare("UPDATE order_disputes SET seller_reply='We reviewed the listing and order records carefully.' WHERE id=?").run(disputeId);
  assert.throws(() => db.prepare("UPDATE order_disputes SET seller_reply='short' WHERE id=?").run(disputeId), /10 to 2000 characters/);
  assert.throws(() => db.prepare("UPDATE order_disputes SET seller_reply='Replace seller response.' WHERE id=?").run(disputeId), /added once/);
  db.prepare("UPDATE order_disputes SET status='under_review' WHERE id=?").run(disputeId);
  assert.throws(() => db.prepare("UPDATE order_disputes SET status='open' WHERE id=?").run(disputeId), /Invalid dispute status transition/);
  assert.throws(() => db.prepare('DELETE FROM order_disputes WHERE id=?').run(disputeId), /cannot be deleted/);

  setSetting('dispute_window_days','1');
  const expiredOrderId = Number(db.prepare(
    `INSERT INTO orders(order_number,user_id,shop_id,shop_name,customer_name,customer_phone,
      delivery_zone_name,delivery_address,payment_method,status,subtotal,total_amount,updated_at)
     VALUES ('TRUST-ORDER-EXPIRED',?,?,'Trust Test Shop','Trust Customer','01700000992',
      'Test Zone','Test Address','Cash on Delivery','delivered',100,100,datetime('now','-3 days'))`
  ).run(customerId, shopId).lastInsertRowid);
  db.prepare("INSERT INTO order_status_history(order_id,status,note,created_at) VALUES (?,'delivered','Old delivery',datetime('now','-3 days'))").run(expiredOrderId);
  const expiredItemId = Number(db.prepare(
    `INSERT INTO order_items(order_id,product_id,shop_id,product_name,product_sku,unit_price,quantity,line_total)
     VALUES (?,?,?,'Trust Test Product','TRUST-TEST-EXPIRED',100,1,100)`
  ).run(expiredOrderId, productId, shopId).lastInsertRowid);
  assert.throws(() => insertDispute.run('DSP-TRUST-EXPIRED', expiredOrderId, expiredItemId, customerId, shopId, sellerId), /customer own delivered order/);
});

test('risk flags preserve evidence and never impose automatic account restrictions', () => {
  const riskId = Number(db.prepare(
    `INSERT INTO risk_flags(dedupe_key,source,signal_code,severity,entity_type,entity_id,user_id,order_id,details_json)
     VALUES ('trust-risk-key-001','manual','test_signal','medium','user',?,?,?,'{"review_only":true}')`
  ).run(String(customerId), customerId, orderId).lastInsertRowid);
  assert.throws(() => db.prepare("UPDATE risk_flags SET severity='critical' WHERE id=?").run(riskId), /immutable/);
  db.prepare("UPDATE risk_flags SET status='reviewing',review_note='Manual review started.' WHERE id=?").run(riskId);
  db.prepare("UPDATE risk_flags SET status='confirmed' WHERE id=?").run(riskId);
  assert.throws(() => db.prepare("UPDATE risk_flags SET status='cleared' WHERE id=?").run(riskId), /Invalid risk review status transition/);
  assert.throws(() => db.prepare('DELETE FROM risk_flags WHERE id=?').run(riskId), /cannot be deleted/);
  assert.equal((db.prepare('SELECT is_blocked FROM users WHERE id=?').get(customerId) as {is_blocked: number}).is_blocked, 0);
});

const {hashRiskPhone, normalizeRiskPhone} = await import('../server/src/services/risk.ts');

test('phone risk identifiers are normalized and stored as keyed tokens, not raw phone numbers', () => {
  const rawPhone = '01700-000-991';
  const normalized = normalizeRiskPhone(rawPhone);
  const token = hashRiskPhone(rawPhone);
  assert.equal(normalized, '01700000991');
  assert.equal(token.length, 64);
  assert.notEqual(token, normalized);
  assert.equal(token, hashRiskPhone('01700000991'));
});

test.after(() => {
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${testDbPath}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
});
