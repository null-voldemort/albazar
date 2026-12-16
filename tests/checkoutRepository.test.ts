import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(os.tmpdir(), `albazar-checkout-${process.pid}.db`);
const [{db}, {runMigrations}, {SqliteCheckoutRepository}, {calculateMarketplaceOrder}] = await Promise.all([
  import('../server/src/db/database.ts'),
  import('../server/src/db/schema.ts'),
  import('../server/src/db/sqlite/checkoutRepository.ts'),
  import('../server/src/utils/checkoutPricing.ts'),
]);
runMigrations();

const repository = new SqliteCheckoutRepository(db);
let firstCreatedOrderNumber = '';
const customerId = Number(db.prepare(
  `INSERT INTO users (name, email, password_hash, role)
   VALUES ('Checkout Customer', 'checkout-customer@example.test', 'test-hash', 'customer')`
).run().lastInsertRowid);
const sellerId = Number(db.prepare(
  `INSERT INTO sellers (full_name, email, phone, password_hash, status)
   VALUES ('Checkout Seller', 'checkout-seller@example.test', '01710000001', 'test-hash', 'approved')`
).run().lastInsertRowid);
const shopId = Number(db.prepare(
  `INSERT INTO shops (seller_id, name, slug, status, commission_rate, handling_fee)
   VALUES (?, 'Checkout Test Shop', 'checkout-test-shop', 'active', 10, 5)`
).run(sellerId).lastInsertRowid);
const locationId = Number(db.prepare(
  `INSERT INTO shop_service_locations (shop_id, country, region_city, shipping_fee, min_order_amount)
   VALUES (?, 'Bangladesh', 'Sylhet', 10, 0)`
).run(shopId).lastInsertRowid);
db.prepare(
  `INSERT INTO shop_fees (shop_id, name, fee_type, amount) VALUES (?, 'Packing', 'fixed', 2)`
).run(shopId);
const productId = Number(db.prepare(
  `INSERT INTO products (shop_id, name, slug, sku, price, discount_price, extra_fee, stock_quantity, is_active)
   VALUES (?, 'Checkout Product', 'checkout-product', 'CHECKOUT-001', 100, 90, 2, 20, 1)`
).run(shopId).lastInsertRowid);
db.prepare(
  `INSERT INTO coupons (code, discount_type, discount_value, min_order_amount, usage_limit, used_count, is_active)
   VALUES ('CHECKOUT10', 'percentage', 10, 0, 1, 0, 1)`
).run();
db.prepare('INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, 2)').run(customerId, productId);

const commonInput = {
  items: [{productId, quantity: 2}],
  shopLocations: {[String(shopId)]: locationId},
  couponCode: 'CHECKOUT10',
  customerName: 'Checkout Customer',
  customerPhone: '01710000002',
  customerEmail: 'checkout-customer@example.test',
  deliveryAddress: 'House 10, Road 2, Sylhet',
  deliveryTimeSlot: 'Morning',
  orderNote: 'Call before delivery',
  paymentMethod: 'cash_on_delivery' as const,
  userId: customerId,
  idempotencyScope: `customer:${customerId}`,
  idempotencyKey: 'checkout-key-00000001',
  requestHash: 'checkout-request-hash-001',
};
const buildSummary = (snapshot: Parameters<typeof calculateMarketplaceOrder>[1]) =>
  calculateMarketplaceOrder({items: commonInput.items, shopLocations: commonInput.shopLocations, couponCode: commonInput.couponCode}, snapshot);

// Ensure deterministic settings even when migrations provide only safe defaults.
for (const [key, value] of Object.entries({
  accepting_orders: 'true', cod_enabled: 'true', bank_transfer_enabled: 'true',
  guest_checkout_enabled: 'true', stock_tracking_enabled: 'true',
  max_distinct_items_per_order: '50', max_quantity_per_item: '99',
  order_minimum_subtotal: '0', order_maximum_total: '1000000', tax_rate: '5',
  free_delivery_global_min: '0', order_prefix: 'TST', currency_code: 'BDT',
})) {
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);
}

test('checkout pricing snapshot is complete and contains only the requested catalog records', async () => {
  const snapshot = await repository.loadPricingSnapshot(commonInput);
  assert.equal(snapshot.products.length, 1);
  assert.equal(snapshot.products[0].id, productId);
  assert.equal(snapshot.serviceLocations[0].id, locationId);
  assert.equal(snapshot.shopFees.length, 1);
  assert.equal(snapshot.coupon?.code, 'CHECKOUT10');
  assert.equal(snapshot.settings.accepting_orders, 'true');
});

test('order, stock, coupon, cart, order history and idempotency commit together', async () => {
  const beforeStock = (db.prepare('SELECT stock_quantity FROM products WHERE id = ?').get(productId) as {stock_quantity: number}).stock_quantity;
  const result = await repository.createOrderBatch(commonInput, buildSummary);
  assert.equal(result.replayed, false);
  assert.equal(result.payload.orders.length, 1);
  firstCreatedOrderNumber = result.payload.order.orderNumber;
  assert.equal(result.orderIds.length, 1);
  const order = db.prepare('SELECT id, status, payment_method FROM orders WHERE id = ?').get(result.orderIds[0]) as {
    id: number; status: string; payment_method: string;
  };
  assert.equal(order.status, 'pending');
  assert.equal(order.payment_method, 'Cash on Delivery');
  assert.equal((db.prepare('SELECT stock_quantity FROM products WHERE id = ?').get(productId) as {stock_quantity: number}).stock_quantity, beforeStock - 2);
  assert.equal((db.prepare("SELECT used_count FROM coupons WHERE code = 'CHECKOUT10'").get() as {used_count: number}).used_count, 1);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM order_items WHERE order_id = ?').get(order.id) as {count: number}).count, 1);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM order_status_history WHERE order_id = ?').get(order.id) as {count: number}).count, 1);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM cart_items WHERE user_id = ?').get(customerId) as {count: number}).count, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM idempotency_keys WHERE request_key = ?').get(commonInput.idempotencyKey) as {count: number}).count, 1);
});

test('idempotent retry returns the original response without recalculating or mutating stock', async () => {
  db.prepare("UPDATE settings SET value = 'false' WHERE key = 'accepting_orders'").run();
  const beforeStock = (db.prepare('SELECT stock_quantity FROM products WHERE id = ?').get(productId) as {stock_quantity: number}).stock_quantity;
  let builderCalled = false;
  const replay = await repository.createOrderBatch(commonInput, () => {
    builderCalled = true;
    throw new Error('A replay must not recalculate checkout pricing.');
  });
  assert.equal(replay.replayed, true);
  assert.equal(builderCalled, false);
  assert.equal(replay.orderIds.length, 0);
  assert.equal(replay.payload.order.orderNumber, firstCreatedOrderNumber);
  assert.equal((db.prepare('SELECT stock_quantity FROM products WHERE id = ?').get(productId) as {stock_quantity: number}).stock_quantity, beforeStock);
  db.prepare("UPDATE settings SET value = 'true' WHERE key = 'accepting_orders'").run();
});

test('reusing an idempotency key with a different request hash is rejected', async () => {
  await assert.rejects(
    repository.createOrderBatch({...commonInput, requestHash: 'different-request-hash'}, buildSummary),
    (error: unknown) => error instanceof Error && (error as Error & {status?: number}).status === 409
  );
});

test('failed order insert rolls back stock deduction and coupon consumption', async () => {
  // Restore a single available coupon use and put stock at a known value.
  db.prepare("UPDATE coupons SET used_count = 0 WHERE code = 'CHECKOUT10'").run();
  db.prepare('UPDATE products SET stock_quantity = 10 WHERE id = ?').run(productId);
  db.exec(`CREATE TRIGGER force_checkout_order_failure BEFORE INSERT ON orders
    WHEN NEW.customer_name = 'Force Failure'
    BEGIN SELECT RAISE(ABORT, 'forced checkout failure'); END;`);
  const beforeStock = (db.prepare('SELECT stock_quantity FROM products WHERE id = ?').get(productId) as {stock_quantity: number}).stock_quantity;
  await assert.rejects(repository.createOrderBatch({
    ...commonInput,
    customerName: 'Force Failure',
    idempotencyKey: 'checkout-key-00000002',
    requestHash: 'checkout-request-hash-002',
  }, buildSummary), /forced checkout failure/);
  assert.equal((db.prepare('SELECT stock_quantity FROM products WHERE id = ?').get(productId) as {stock_quantity: number}).stock_quantity, beforeStock);
  assert.equal((db.prepare("SELECT used_count FROM coupons WHERE code = 'CHECKOUT10'").get() as {used_count: number}).used_count, 0);
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM orders WHERE customer_name = 'Force Failure'").get() as {count: number}).count, 0);
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM idempotency_keys WHERE request_key = 'checkout-key-00000002'").get() as {count: number}).count, 0);
  db.exec('DROP TRIGGER force_checkout_order_failure');
});

test('bank-transfer checkout creates its payment intent and creation event atomically', async () => {
  db.prepare("UPDATE coupons SET used_count = 0 WHERE code = 'CHECKOUT10'").run();
  db.prepare('UPDATE products SET stock_quantity = 10 WHERE id = ?').run(productId);
  const input = {...commonInput, couponCode: undefined, paymentMethod: 'bank_transfer' as const,
    idempotencyKey: 'checkout-bank-00000001', requestHash: 'checkout-bank-hash-001'};
  const result = await repository.createOrderBatch(input, (snapshot) => calculateMarketplaceOrder({
    items: input.items,
    shopLocations: input.shopLocations,
  }, snapshot));
  const intent = db.prepare('SELECT id, order_id, status, amount_minor, currency_code FROM payment_intents WHERE order_id = ?').get(result.orderIds[0]) as {
    id: number; order_id: number; status: string; amount_minor: number; currency_code: string;
  };
  assert.equal(intent.status, 'awaiting_reference');
  assert.ok(intent.amount_minor > 0);
  assert.equal(intent.currency_code, 'BDT');
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM payment_intent_events WHERE payment_intent_id = ? AND event_type = 'created'").get(intent.id) as {count: number}).count, 1);
});
