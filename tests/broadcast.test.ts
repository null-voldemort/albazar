import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const testDbPath = path.join(os.tmpdir(), `albazar-broadcast-test-${process.pid}.db`);
process.env.DB_PATH = testDbPath;
const [{db}, {runMigrations}, controller] = await Promise.all([
  import('../server/src/db/database.ts'),
  import('../server/src/db/schema.ts'),
  import('../server/src/controllers/broadcastController.ts'),
]);
runMigrations();

type Captured = {status: number; body: any; headers: Record<string, string>; ended: boolean};
function call(handler: (req: any, res: any) => void, req: Record<string, unknown> = {}): Captured {
  const out: Captured = {status: 200, body: undefined, headers: {}, ended: false};
  const res = {
    status(code: number) { out.status = code; return res; },
    json(payload: unknown) { out.body = payload; return res; },
    setHeader(name: string, value: string) { out.headers[name.toLowerCase()] = value; return res; },
    end() { out.ended = true; return res; },
  };
  handler({body: {}, params: {}, query: {}, adminUser: {id: adminId, name: 'Test Admin'}, ...req}, res);
  return out;
}

const adminId = Number(db.prepare(
  `INSERT INTO users (name, email, password_hash, role, permissions) VALUES ('Test Admin', 'bc-admin@example.test', 'hash', 'admin', '["*"]')`
).run().lastInsertRowid);
const shopId = Number(db.prepare(`INSERT INTO shops (name, slug, status) VALUES ('Test Store', 'test-store', 'active')`).run().lastInsertRowid);
const pausedShopId = Number(db.prepare(`INSERT INTO shops (name, slug, status) VALUES ('Paused Store', 'paused-store', 'paused')`).run().lastInsertRowid);
const categoryId = Number(db.prepare(`INSERT INTO categories (name, slug) VALUES ('Test Category', 'test-category')`).run().lastInsertRowid);
const productId = Number(
  db.prepare(`INSERT INTO products (name, slug, sku, price, shop_id, category_id, stock_quantity) VALUES ('Test Product', 'test-product', 'TP-1', 10, ?, ?, 5)`)
    .run(shopId, categoryId).lastInsertRowid
);

const base = {title: 'Eid Mega Sale', image_url: '/uploads/poster.webp', target_type: 'offers'};

test('creating a broadcast resolves its destination and appears on the public list', () => {
  const created = call(controller.createBroadcast, {body: {...base, target_type: 'shop', shop_id: shopId}});
  assert.equal(created.status, 201);
  const live = call(controller.listActiveBroadcasts);
  assert.equal(live.headers['cache-control'], 'no-store');
  assert.equal(live.body.items.length, 1);
  assert.equal(live.body.items[0].link, '/shop/test-store');
  assert.equal(live.body.items[0].external, false);
  assert.equal(live.body.items[0].frequency, 'every_load');
});

test('product targets derive the owning shop and link to the product page', () => {
  const created = call(controller.createBroadcast, {body: {...base, title: 'Product deal', target_type: 'product', product_id: productId, priority: 10}});
  const row = db.prepare('SELECT shop_id FROM broadcast_offers WHERE id = ?').get(created.body.id) as {shop_id: number};
  assert.equal(row.shop_id, shopId);
  const live = call(controller.listActiveBroadcasts);
  assert.equal(live.body.items[0].link, '/product/test-product', 'higher priority is listed first');
});

test('unsafe or malformed destinations and images are rejected', () => {
  const bad = (override: Record<string, unknown>) => assert.throws(() => call(controller.createBroadcast, {body: {...base, ...override}}));
  bad({target_type: 'custom', custom_url: 'javascript:alert(1)'});
  bad({target_type: 'custom', custom_url: '//evil.example/path'});
  bad({target_type: 'custom', custom_url: 'http://insecure.example'});
  bad({target_type: 'custom', custom_url: '/ok path'});
  bad({target_type: 'shop'});
  bad({target_type: 'product', product_id: 99999});
  bad({image_url: 'data:image/png;base64,AAAA'});
  bad({image_url: '/etc/passwd'});
  bad({start_at: '2030-01-02T00:00:00Z', end_at: '2030-01-01T00:00:00Z'});
  const ok = call(controller.createBroadcast, {body: {...base, title: 'Partner', target_type: 'custom', custom_url: 'https://partner.example/deal'}});
  assert.equal(ok.status, 201);
  const live = call(controller.listActiveBroadcasts);
  const partner = live.body.items.find((i: any) => i.title === 'Partner');
  assert.equal(partner.external, true);
});

test('scheduled, expired, paused and orphaned broadcasts are never shown', () => {
  db.prepare('DELETE FROM broadcast_offers').run();
  const future = call(controller.createBroadcast, {body: {...base, title: 'Future', start_at: new Date(Date.now() + 3_600_000).toISOString()}}).body.id;
  const expired = db.prepare(
    `INSERT INTO broadcast_offers (title, image_url, target_type, end_at) VALUES ('Expired', '/uploads/a.webp', 'offers', datetime('now','-1 hour'))`
  ).run().lastInsertRowid;
  const paused = call(controller.createBroadcast, {body: {...base, title: 'Paused', is_active: false}}).body.id;
  const pausedShop = call(controller.createBroadcast, {body: {...base, title: 'Dead shop', target_type: 'shop', shop_id: shopId}}).body.id;
  db.prepare("UPDATE shops SET status = 'suspended' WHERE id = ?").run(shopId);
  const liveOffer = call(controller.createBroadcast, {body: {...base, title: 'Live'}}).body.id;

  const titles = call(controller.listActiveBroadcasts).body.items.map((i: any) => i.title);
  assert.deepEqual(titles, ['Live']);

  const admin = call(controller.listAdminBroadcasts).body.items;
  const statusOf = (id: number | bigint) => admin.find((i: any) => i.id === Number(id)).status;
  assert.equal(statusOf(future), 'scheduled');
  assert.equal(statusOf(expired), 'expired');
  assert.equal(statusOf(paused), 'paused');
  assert.equal(statusOf(liveOffer), 'live');
  assert.ok(pausedShop);
  db.prepare("UPDATE shops SET status = 'active' WHERE id = ?").run(shopId);
});

test('views and clicks are counted only for active broadcasts and ctr is reported', () => {
  db.prepare('DELETE FROM broadcast_offers').run();
  const id = call(controller.createBroadcast, {body: base}).body.id;
  for (let i = 0; i < 4; i += 1) assert.equal(call(controller.recordBroadcastView, {params: {id: String(id)}}).status, 204);
  call(controller.recordBroadcastClick, {params: {id: String(id)}});
  const item = call(controller.listAdminBroadcasts).body.items[0];
  assert.equal(item.impressions, 4);
  assert.equal(item.clicks, 1);
  assert.equal(item.ctr, 25);
  call(controller.setBroadcastActive, {params: {id: String(id)}, body: {is_active: false}});
  call(controller.recordBroadcastView, {params: {id: String(id)}});
  assert.equal(call(controller.listAdminBroadcasts).body.items[0].impressions, 4);
  assert.throws(() => call(controller.recordBroadcastView, {params: {id: 'abc'}}));
});

test('updating and deleting work, and the public list is capped at five', () => {
  db.prepare('DELETE FROM broadcast_offers').run();
  const id = call(controller.createBroadcast, {body: base}).body.id;
  call(controller.updateBroadcast, {params: {id: String(id)}, body: {...base, title: 'Renamed', frequency: 'once_per_day'}});
  const row = db.prepare('SELECT title, frequency FROM broadcast_offers WHERE id = ?').get(id) as {title: string; frequency: string};
  assert.deepEqual({...row}, {title: 'Renamed', frequency: 'once_per_day'});
  assert.throws(() => call(controller.updateBroadcast, {params: {id: '99999'}, body: base}), /not found/i);
  for (let i = 0; i < 7; i += 1) call(controller.createBroadcast, {body: {...base, title: `Offer ${i}`}});
  assert.equal(call(controller.listActiveBroadcasts).body.items.length, 5);
  call(controller.deleteBroadcast, {params: {id: String(id)}});
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM broadcast_offers WHERE id = ?').get(id).c, 0);
});

test('target search returns only live stores/products and escapes wildcards', () => {
  const shops = call(controller.searchBroadcastTargets, {query: {type: 'shop', q: 'store'}}).body.items;
  assert.deepEqual(shops.map((s: any) => s.slug), ['test-store']);
  const products = call(controller.searchBroadcastTargets, {query: {type: 'product', q: 'TP-1'}}).body.items;
  assert.equal(products[0].shop_name, 'Test Store');
  assert.equal(call(controller.searchBroadcastTargets, {query: {type: 'product', q: '%'}}).body.items.length, 0);
  assert.throws(() => call(controller.searchBroadcastTargets, {query: {type: 'users'}}));
  assert.ok(pausedShopId);
});

test.after(() => {
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${testDbPath}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
});
