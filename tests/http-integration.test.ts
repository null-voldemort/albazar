import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * End-to-end tests against a real server process on a throwaway database:
 * authorization boundaries, CSRF, checkout, stock handling and idempotent retries.
 */
const root = process.cwd();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'albazar-http-'));
const port = 3200 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;
const ADMIN = {email: 'owner@example.com', password: 'Passw0rd-Test'};
const env = {
  ...process.env,
  NODE_ENV: 'development',
  PORT: String(port),
  DB_PATH: path.join(dir, 'test.db'),
  BACKUPS_DIR: path.join(dir, 'backups'),
  UPLOADS_DIR: path.join(dir, 'uploads'),
  ADMIN_EMAIL: ADMIN.email,
  ADMIN_PASSWORD: ADMIN.password,
  JWT_SECRET: 'integration-test-secret-integration-test-secret',
};
let server: ChildProcess;
let registeredCustomerCookie = '';
let guestOrderNumber = '';
let approvedSellerCookie = '';
let approvedSellerShopId = 0;

const sameOrigin = {'content-type': 'application/json', origin: base};

async function api(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + url, {method, headers: {...sameOrigin, ...headers}, body: body === undefined ? undefined : JSON.stringify(body)});
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return {status: res.status, json, cookie: (res.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ')};
}

before(async () => {
  const seed = spawnSync(process.execPath, ['--import', 'tsx', 'server/src/db/seed.ts', '--demo'], {cwd: root, env, encoding: 'utf8'});
  assert.equal(seed.status, 0, `seed failed: ${seed.stderr}`);
  server = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {cwd: root, env, stdio: 'ignore'});
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${base}/api/store/bootstrap`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not start');
});

after(() => { server?.kill(); fs.rmSync(dir, {recursive: true, force: true}); });

test('admin, seller and account APIs reject unauthenticated callers', async () => {
  for (const url of ['/api/admin/orders', '/api/admin/products', '/api/admin/customers', '/api/admin/finance/summary', '/api/seller/orders', '/api/account/orders']) {
    const res = await api('GET', url);
    assert.ok([401, 403, 404].includes(res.status), `${url} returned ${res.status}`);
    assert.notEqual(res.status, 200, `${url} must not be public`);
  }
});

test('CSRF: cross-site and foreign-origin writes are rejected', async () => {
  const cross = await api('POST', '/api/auth/login', {identifier: 'a@b.co', password: 'x'}, {'sec-fetch-site': 'cross-site'});
  assert.equal(cross.status, 403);
  const foreign = await api('POST', '/api/auth/login', {identifier: 'a@b.co', password: 'x'}, {origin: 'https://evil.example'});
  assert.equal(foreign.status, 403);
  const spoofedForwardedHost = await api(
    'POST', '/api/auth/login',
    {identifier: 'a@b.co', password: 'x'},
    {origin: 'https://evil.example', 'x-forwarded-host': 'evil.example'},
  );
  assert.equal(spoofedForwardedHost.status, 403, 'raw X-Forwarded-Host must not bypass CSRF origin validation');
});

test('customer signup, login, and a customer cannot use admin endpoints', async () => {
  const signup = await api('POST', '/api/auth/signup', {name: 'Test Customer', email: 'cust@example.com', password: 'Str0ng-Passw0rd!'});
  assert.ok([200, 201].includes(signup.status), JSON.stringify(signup.json));
  const login = await api('POST', '/api/auth/login', {identifier: 'cust@example.com', password: 'Str0ng-Passw0rd!'});
  assert.equal(login.status, 200);
  assert.ok(login.cookie, 'login sets a session cookie');
  registeredCustomerCookie = login.cookie;
  const bad = await api('POST', '/api/auth/login', {identifier: 'cust@example.com', password: 'wrong-password'});
  assert.equal(bad.status, 401);
  const asAdmin = await api('GET', '/api/admin/orders', undefined, {cookie: login.cookie});
  assert.ok([401, 403].includes(asAdmin.status), `customer cookie must not reach admin (${asAdmin.status})`);
});

test('admin can sign in and list orders', async () => {
  const login = await api('POST', '/api/admin/auth/login', ADMIN);
  assert.equal(login.status, 200, JSON.stringify(login.json));
  const orders = await api('GET', '/api/admin/orders', undefined, {cookie: login.cookie});
  assert.equal(orders.status, 200);
});

test('finance staff can read payout queue but cannot approve or mark payouts paid', async () => {
  const ownerLogin = await api('POST', '/api/admin/auth/login', ADMIN);
  assert.equal(ownerLogin.status, 200, JSON.stringify(ownerLogin.json));

  const created = await api('POST', '/api/admin/staff', {
    name: 'Finance Operator',
    email: 'finance-operator@example.com',
    password: 'Fin4nce-Operator-Pass',
    role: 'staff',
    permissions: ['finance'],
  }, {cookie: ownerLogin.cookie});
  assert.equal(created.status, 201, JSON.stringify(created.json));

  const staffLogin = await api('POST', '/api/admin/auth/login', {
    email: 'finance-operator@example.com',
    password: 'Fin4nce-Operator-Pass',
  });
  assert.equal(staffLogin.status, 200, JSON.stringify(staffLogin.json));

  const readable = await api('GET', '/api/admin/finance/payout-requests', undefined, {cookie: staffLogin.cookie});
  assert.equal(readable.status, 200, JSON.stringify(readable.json));

  const forbidden = await api('PATCH', '/api/admin/finance/payout-requests/1', {
    action: 'approve', admin_note: 'Should be blocked for staff',
  }, {cookie: staffLogin.cookie});
  assert.equal(forbidden.status, 403, JSON.stringify(forbidden.json));
});

test('seller onboarding is gated until approval and seller catalogue is tenant-isolated', async () => {
  const ownerLogin = await api('POST', '/api/admin/auth/login', ADMIN);
  assert.equal(ownerLogin.status, 200, JSON.stringify(ownerLogin.json));

  const registered = await api('POST', '/api/seller/auth/register', {
    fullName: 'Phase Four Seller',
    email: 'phase4-seller@example.com',
    phone: '01722223333',
    country: 'Bangladesh',
    city: 'Sylhet',
    businessType: 'Retail',
    shopName: 'Phase Four Seller Shop',
    password: 'Seller-Phase4-Pass',
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.json));
  assert.ok(registered.json.seller?.id);
  assert.ok(registered.cookie);

  const blocked = await api('GET', '/api/seller/dashboard', undefined, {cookie: registered.cookie});
  assert.equal(blocked.status, 403, 'pending seller cannot enter the operational portal');

  const approved = await api('PATCH', `/api/admin/sellers/${registered.json.seller.id}/review`, {action: 'approve', is_verified: true}, {cookie: ownerLogin.cookie});
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  // Approval is a security-sensitive transition: the pre-approval session is revoked by design,
  // so the seller must sign in again to obtain a fresh session.
  const staleSession = await api('GET', '/api/seller/dashboard', undefined, {cookie: registered.cookie});
  assert.equal(staleSession.status, 401, 'pre-approval seller session must be revoked after approval');
  const sellerLogin = await api('POST', '/api/seller/auth/login', {
    email: 'phase4-seller@example.com', password: 'Seller-Phase4-Pass',
  });
  assert.equal(sellerLogin.status, 200, JSON.stringify(sellerLogin.json));
  assert.ok(sellerLogin.cookie);
  approvedSellerCookie = sellerLogin.cookie;

  const dashboard = await api('GET', '/api/seller/dashboard', undefined, {cookie: approvedSellerCookie});
  assert.equal(dashboard.status, 200, JSON.stringify(dashboard.json));
  approvedSellerShopId = Number(dashboard.json.shop?.id);
  assert.ok(approvedSellerShopId > 0, 'approved seller is linked to its own shop');

  const locations = await api('POST', '/api/seller/locations', {
    country: 'Bangladesh', region_city: 'Sylhet', area_code: 'SYL', shipping_fee: 50,
    min_order_amount: 0, estimated_delivery: '1-2 days', is_active: true, sort_order: 1,
  }, {cookie: approvedSellerCookie});
  assert.equal(locations.status, 201, JSON.stringify(locations.json));

  const adminCategories = await api('GET', '/api/admin/categories', undefined, {cookie: ownerLogin.cookie});
  const foreignCategory = (adminCategories.json.items || []).find((category: any) => Number(category.shop_id) !== approvedSellerShopId);
  if (foreignCategory) {
    const crossTenantCategory = await api('POST', '/api/seller/categories', {name: 'Invalid Parent Test', parent_id: foreignCategory.id}, {cookie: approvedSellerCookie});
    assert.equal(crossTenantCategory.status, 403, 'seller cannot reference another shop category');
  }

  const category = await api('POST', '/api/seller/categories', {name: 'Phase Four Goods', description: 'Workflow test category', is_active: true}, {cookie: approvedSellerCookie});
  assert.equal(category.status, 201, JSON.stringify(category.json));
  const product = await api('POST', '/api/seller/products', {
    category_id: category.json.id, name: 'Phase Four Workflow Product', sku: 'P4-WORKFLOW-001',
    description: 'Temporary integration test product', price: 500, discount_price: null,
    extra_fee: 0, unit: 'piece', stock_quantity: 100, low_stock_threshold: 5, is_active: true, images: [],
  }, {cookie: approvedSellerCookie});
  assert.equal(product.status, 201, JSON.stringify(product.json));

  const ownProducts = await api('GET', '/api/seller/products', undefined, {cookie: approvedSellerCookie});
  assert.equal(ownProducts.status, 200);
  assert.ok(ownProducts.json.items.some((item: any) => item.id === product.json.id));

  const publicProduct = await api('GET', '/api/store/products?limit=48');
  const anotherShopProduct = (publicProduct.json.items || publicProduct.json.products || []).find((item: any) => Number(item.shop_id) !== approvedSellerShopId);
  if (anotherShopProduct) {
    const crossTenantUpdate = await api('PUT', `/api/seller/products/${anotherShopProduct.id}`, {
      category_id: category.json.id, name: 'Attempted Foreign Edit', sku: 'P4-FOREIGN-EDIT', price: 1,
      extra_fee: 0, unit: 'piece', stock_quantity: 1, low_stock_threshold: 1, is_active: true, images: [],
    }, {cookie: approvedSellerCookie});
    assert.equal(crossTenantUpdate.status, 404, 'seller cannot update another shop product');
  }
});

async function firstStockedProduct(): Promise<{id: number; price: number; stock: number; qty: number; shopLocations: Record<string, number>}> {
  const res = await api('GET', '/api/store/products?limit=48');
  assert.equal(res.status, 200);
  const items: any[] = res.json.products || res.json.items || res.json.data || [];
  // Meet the shop's minimum order (demo default 300) while leaving room for a larger conflicting request.
  const qtyFor = (x: any) => Math.ceil(400 / Number(x.discount_price ?? x.price));
  // Skip the shop created by the seller-onboarding test so "foreign shop" assertions stay meaningful.
  const p = items.find((x) => Number(x.stock_quantity) >= qtyFor(x) + 1 && (!approvedSellerShopId || Number(x.shop_id) !== approvedSellerShopId));
  assert.ok(p, 'demo catalogue has a product that can satisfy the minimum order');
  const shopId = Number(p.shop_id);
  const locs = await api('GET', `/api/store/shop-locations?shopIds=${shopId}`);
  const locationId = locs.json?.shops?.[0]?.locations?.[0]?.id;
  assert.ok(locationId, 'shop has an active delivery location');
  return {id: p.id, price: Number(p.discount_price ?? p.price), stock: Number(p.stock_quantity), qty: qtyFor(p), shopLocations: {[String(shopId)]: Number(locationId)}};
}

const customer = {customerName: 'Guest Buyer', customerPhone: '01712345678', deliveryAddress: 'House 1, Road 2, Dhaka', paymentMethod: 'cash_on_delivery'};

test('checkout totals match the preview and stock decreases once', async () => {
  const p = await firstStockedProduct();
  const items = [{productId: p.id, quantity: p.qty}];
  const shopLocations = p.shopLocations;
  const preview = await api('POST', '/api/orders/preview', {items, shopLocations});
  assert.equal(preview.status, 200, JSON.stringify(preview.json));
  const key = 'checkout-key-0000000001';
  const deliveryTimeSlot = 'Morning 9:00 AM – 12:00 PM';
  const placed = await api('POST', '/api/orders', {...customer, deliveryTimeSlot, items, shopLocations}, {'Idempotency-Key': key});
  assert.ok([200, 201].includes(placed.status), JSON.stringify(placed.json));
  const order = placed.json.order;
  assert.match(order.orderNumber, /^[A-Z0-9]+-\d{6}-[0-9A-F]{8}$/);
  assert.equal(placed.json.orders.length, 1);
  assert.equal(order.totalAmount, preview.json.totalAmount, 'placed total equals previewed total');
  assert.equal(order.deliveryTimeSlot, deliveryTimeSlot, 'selected delivery slot is retained on the order');
  guestOrderNumber = order.orderNumber;
  assert.equal(order.totalAmount, Math.round((order.subtotal - order.discountAmount + order.taxAmount + order.serviceFee + order.deliveryCharge) * 100) / 100, 'total is the sum of its parts');

  const tracked = await api('GET', `/api/orders/track?orderNumber=${encodeURIComponent(order.orderNumber)}&phone=${encodeURIComponent(customer.customerPhone)}`);
  assert.equal(tracked.status, 200, JSON.stringify(tracked.json));
  assert.equal(tracked.json.order.delivery_time_slot, deliveryTimeSlot);

  const after = await firstStockedProductById(p.id);
  assert.equal(after, p.stock - p.qty, 'stock reduced by the ordered quantity');

  // Same key + same body replays; stock must not drop again.
  const replay = await api('POST', '/api/orders', {...customer, deliveryTimeSlot, items, shopLocations}, {'Idempotency-Key': key});
  assert.ok([200, 201].includes(replay.status), JSON.stringify(replay.json));
  assert.equal(replay.json.order.orderNumber, order.orderNumber, 'replay returns the original order, not a new one');
  assert.equal(await firstStockedProductById(p.id), p.stock - p.qty, 'retry does not double-deduct stock');

  // Same key + different body is a conflict.
  const conflict = await api('POST', '/api/orders', {...customer, deliveryTimeSlot, items: [{productId: p.id, quantity: p.qty + 1}], shopLocations}, {'Idempotency-Key': key});
  assert.equal(conflict.status, 409);

  // Exercise the administrator fulfillment workflow against the real API.
  const ownerLogin = await api('POST', '/api/admin/auth/login', ADMIN);
  assert.equal(ownerLogin.status, 200, JSON.stringify(ownerLogin.json));
  const adminOrders = await api('GET', `/api/admin/orders?search=${encodeURIComponent(order.orderNumber)}`, undefined, {cookie: ownerLogin.cookie});
  assert.equal(adminOrders.status, 200, JSON.stringify(adminOrders.json));
  const adminOrder = adminOrders.json.items.find((entry: any) => entry.order_number === order.orderNumber);
  assert.ok(adminOrder?.id, 'administrator can locate the order');

  const skipAhead = await api('PATCH', `/api/admin/orders/${adminOrder.id}/status`, {status: 'delivered'}, {cookie: ownerLogin.cookie});
  assert.equal(skipAhead.status, 409, 'pending order cannot skip fulfillment stages');

  for (const status of ['confirmed', 'packed', 'out_for_delivery', 'delivered']) {
    const updated = await api('PATCH', `/api/admin/orders/${adminOrder.id}/status`, {status}, {cookie: ownerLogin.cookie});
    assert.equal(updated.status, 200, `${status}: ${JSON.stringify(updated.json)}`);
  }
  const collected = await api('PATCH', `/api/admin/orders/${adminOrder.id}/cash`, {cash_collected: true}, {cookie: ownerLogin.cookie});
  assert.equal(collected.status, 200, JSON.stringify(collected.json));
  const cannotCancelDelivered = await api('PATCH', `/api/admin/orders/${adminOrder.id}/status`, {status: 'cancelled'}, {cookie: ownerLogin.cookie});
  assert.equal(cannotCancelDelivered.status, 409, 'delivered COD order cannot be cancelled instead of refunded/returned');
});

test('registered customer cart, order history, ownership and cancellation work end to end', async () => {
  assert.ok(registeredCustomerCookie, 'customer signup test created an authenticated session');
  assert.ok(approvedSellerShopId > 0, 'seller onboarding created an approved seller shop');

  const sellerProductResponse = await api('GET', '/api/seller/products', undefined, {cookie: approvedSellerCookie});
  const sellerProduct = sellerProductResponse.json.items.find((item: any) => item.name === 'Phase Four Workflow Product');
  assert.ok(sellerProduct?.id);
  const sellerLocations = await api('GET', '/api/seller/locations', undefined, {cookie: approvedSellerCookie});
  const locationId = sellerLocations.json.items?.[0]?.id;
  assert.ok(locationId, 'seller has an active delivery location');

  const cartSet = await api('PUT', '/api/cart/items', {productId: sellerProduct.id, quantity: 1}, {cookie: registeredCustomerCookie});
  assert.equal(cartSet.status, 200, JSON.stringify(cartSet.json));
  assert.equal(cartSet.json.items.length, 1);
  const cartRead = await api('GET', '/api/cart', undefined, {cookie: registeredCustomerCookie});
  assert.equal(cartRead.status, 200);
  assert.equal(cartRead.json.items[0].productId, sellerProduct.id);

  const body = {
    ...customer, customerName: 'Registered Buyer', customerEmail: 'cust@example.com',
    items: [{productId: sellerProduct.id, quantity: 1}],
    shopLocations: {[String(approvedSellerShopId)]: Number(locationId)},
  };
  const placed = await api('POST', '/api/orders', body, {cookie: registeredCustomerCookie, 'Idempotency-Key': 'registered-customer-order-0001'});
  assert.equal(placed.status, 201, JSON.stringify(placed.json));
  const orderNumber = placed.json.order.orderNumber;

  const cartAfterOrder = await api('GET', '/api/cart', undefined, {cookie: registeredCustomerCookie});
  assert.equal(cartAfterOrder.status, 200);
  assert.equal(cartAfterOrder.json.items.length, 0, 'successful checkout clears the authenticated cart');

  const history = await api('GET', '/api/account/orders', undefined, {cookie: registeredCustomerCookie});
  assert.equal(history.status, 200, JSON.stringify(history.json));
  assert.ok(history.json.items.some((item: any) => item.order_number === orderNumber));

  const ownDetail = await api('GET', `/api/account/orders/${encodeURIComponent(orderNumber)}`, undefined, {cookie: registeredCustomerCookie});
  assert.equal(ownDetail.status, 200, JSON.stringify(ownDetail.json));
  assert.ok(Number.isInteger(Number(ownDetail.json.order.user_id)), 'customer order is associated with the authenticated account');

  const otherCustomerDetail = await api('GET', `/api/account/orders/${encodeURIComponent(guestOrderNumber)}`, undefined, {cookie: registeredCustomerCookie});
  assert.equal(otherCustomerDetail.status, 404, 'registered customer cannot read a guest order owned by another phone/session');

  const cancelled = await api('POST', `/api/account/orders/${encodeURIComponent(orderNumber)}/cancel`, {}, {cookie: registeredCustomerCookie});
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  const afterCancel = await api('GET', `/api/account/orders/${encodeURIComponent(orderNumber)}`, undefined, {cookie: registeredCustomerCookie});
  assert.equal(afterCancel.status, 200);
  assert.equal(afterCancel.json.order.status, 'cancelled');

  // Place a second order from the seller's shop and exercise seller-owned order access.
  const sellerPlaced = await api('POST', '/api/orders', body, {cookie: registeredCustomerCookie, 'Idempotency-Key': 'registered-customer-order-0002'});
  assert.equal(sellerPlaced.status, 201, JSON.stringify(sellerPlaced.json));
  const sellerOrderNumber = sellerPlaced.json.order.orderNumber;

  const sellerOrders = await api('GET', '/api/seller/orders', undefined, {cookie: approvedSellerCookie});
  assert.equal(sellerOrders.status, 200, JSON.stringify(sellerOrders.json));
  const sellerOrder = sellerOrders.json.items.find((entry: any) => entry.order_number === sellerOrderNumber);
  assert.ok(sellerOrder?.id, 'seller sees the order for its own shop');

  const ownerLogin = await api('POST', '/api/admin/auth/login', ADMIN);
  const guestAdminOrders = await api('GET', `/api/admin/orders?search=${encodeURIComponent(guestOrderNumber)}`, undefined, {cookie: ownerLogin.cookie});
  const guestAdminOrder = guestAdminOrders.json.items.find((entry: any) => entry.order_number === guestOrderNumber);
  assert.ok(guestAdminOrder?.id);
  const foreignSellerOrder = await api('GET', `/api/seller/orders/${guestAdminOrder.id}`, undefined, {cookie: approvedSellerCookie});
  assert.equal(foreignSellerOrder.status, 404, 'seller cannot read a different shop order');

  const sellerSkipAhead = await api('PATCH', `/api/seller/orders/${sellerOrder.id}/status`, {status: 'delivered'}, {cookie: approvedSellerCookie});
  assert.equal(sellerSkipAhead.status, 409, 'seller cannot skip required fulfillment stages');
  for (const status of ['confirmed', 'packed', 'out_for_delivery', 'delivered']) {
    const updated = await api('PATCH', `/api/seller/orders/${sellerOrder.id}/status`, {status}, {cookie: approvedSellerCookie});
    assert.equal(updated.status, 200, `seller ${status}: ${JSON.stringify(updated.json)}`);
  }

  const deliveredDetail = await api('GET', `/api/account/orders/${encodeURIComponent(sellerOrderNumber)}`, undefined, {cookie: registeredCustomerCookie});
  assert.equal(deliveredDetail.status, 200);
  assert.equal(deliveredDetail.json.order.status, 'delivered');
});

async function firstStockedProductById(id: number): Promise<number> {
  const res = await api('GET', '/api/store/products?limit=48');
  const items: any[] = res.json.products || res.json.items || res.json.data || [];
  return Number(items.find((x) => x.id === id).stock_quantity);
}

test('checkout rejects over-stock quantities, empty carts and malformed input', async () => {
  const p = await firstStockedProduct();
  const tooMany = await api('POST', '/api/orders', {...customer, items: [{productId: p.id, quantity: 999}], shopLocations: p.shopLocations});
  assert.ok(tooMany.status >= 400 && tooMany.status < 500, `over-stock returned ${tooMany.status}`);
  const empty = await api('POST', '/api/orders', {...customer, items: []});
  assert.equal(empty.status, 400);
  const badQty = await api('POST', '/api/orders', {...customer, items: [{productId: p.id, quantity: -1}]});
  assert.equal(badQty.status, 400);
  const badMethod = await api('POST', '/api/orders', {...customer, paymentMethod: 'bitcoin', items: [{productId: p.id, quantity: 1}]});
  assert.equal(badMethod.status, 400);
});

test('order tracking requires the matching phone number', async () => {
  const res = await api('GET', '/api/orders/track?orderNumber=ALB-000000-NOPE&phone=01799999999');
  assert.ok([400, 404].includes(res.status));
});
