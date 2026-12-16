import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {readSchemaSources} from './helpers/schemaSource.ts';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const spec = JSON.parse(read('docs/openapi.json'));

test('Phase 8 routes are documented with endpoint-specific schemas', () => {
  const required: Array<[string,string,string?]> = [
    ['/api/store/products/{slug}/questions','get'],
    ['/api/account/products/{productId}/questions','post'],
    ['/api/account/questions','get'],
    ['/api/seller/questions','get'],
    ['/api/seller/questions/{id}/answer','post'],
    ['/api/admin/trust/questions','get'],
    ['/api/admin/trust/questions/{id}','patch'],
    ['/api/account/wishlist','get'],
    ['/api/account/wishlist/{productId}','post'],
    ['/api/account/saved-carts','post'],
    ['/api/account/saved-carts/{id}/restore','post'],
    ['/api/account/products/{productId}/alerts','post'],
    ['/api/account/notification-preferences','put'],
    ['/api/account/reports','post'],
    ['/api/admin/trust/reports','get'],
  ];
  for (const [route, method] of required) {
    assert.ok(spec.paths[route]?.[method], `${method.toUpperCase()} ${route} missing from OpenAPI`);
  }
  for (const schema of ['CustomerQuestionListResponse','AdminProductQuestionListResponse','WishlistListResponse','SavedCartListResponse','ProductAlertListResponse','NotificationPreferencesResponse','AdminMarketplaceReportListResponse']) {
    assert.ok(spec.components.schemas[schema], `Missing schema ${schema}`);
  }
});

test('owner-configured customer limits are allowlisted, validated and exposed only as private settings', () => {
  const controller = read('server/src/controllers/adminCatalogController.ts');
  const schema = readSchemaSources();
  const adminSettings = spec.components.schemas.AdminSettingsRequest.properties;
  const keys = ['wishlist_items_per_customer','product_alerts_per_customer','questions_per_customer_daily','abuse_reports_per_customer_daily'];
  for (const key of keys) {
    assert.ok(adminSettings[key], `OpenAPI missing ${key}`);
    assert.ok(controller.includes(`'${key}'`), `Admin settings allowlist missing ${key}`);
    assert.ok(schema.includes(`'${key}'`), `Database defaults/guards missing ${key}`);
  }
  assert.match(schema, /trg_customer_wishlist_insert_policy/);
  assert.match(schema, /trg_customer_saved_carts_insert_policy/);
  assert.match(schema, /trg_product_alerts_policy/);
  assert.match(schema, /trg_product_question_insert_policy/);
  assert.match(schema, /trg_marketplace_report_policy/);
});

test('notification preferences gate order, shipment, support and product-alert messages', () => {
  const notifications = read('server/src/services/notifications.ts');
  assert.match(notifications, /notificationPreferenceAllows/);
  assert.match(read('server/src/controllers/orderController.ts'), /notificationPreferenceAllows\(userId, 'order_updates'/);
  assert.match(read('server/src/controllers/shipmentController.ts'), /notificationPreferenceAllows\(result\.customerUserId/);
  assert.match(read('server/src/controllers/trustSafetyController.ts'), /notificationPreferenceAllows\(committedNotice\.userId/);
  assert.match(read('server/src/services/marketplaceEngagement.ts'), /product_alerts_email/);
  assert.match(read('client/src/pages/store/AccountEngagementTab.tsx'), /notification-preferences/);
});

test('public bootstrap exposes feature switches but not numeric per-customer caps', () => {
  const store = read('server/src/controllers/storeController.ts');
  for (const key of ['questions_enabled','product_alerts_enabled','wishlists_enabled','saved_carts_enabled','abuse_reports_enabled']) {
    assert.match(store, new RegExp(`'${key}'`));
  }
  for (const key of ['wishlist_items_per_customer','product_alerts_per_customer','questions_per_customer_daily','abuse_reports_per_customer_daily']) {
    assert.doesNotMatch(store, new RegExp(`'${key}'`));
  }
});


test('moderation endpoints explicitly enforce database status transitions', () => {
  const controller = read('server/src/controllers/engagementController.ts');
  assert.match(controller, /pending: \['published', 'rejected'\], published: \['hidden'\], hidden: \['published'\], rejected: \[\]/);
  assert.match(controller, /open: \['reviewing', 'resolved', 'rejected'\], reviewing: \['open', 'resolved', 'rejected'\], resolved: \[\], rejected: \[\]/);
});

test('customer account tabs select an available feature when the owner disables one', () => {
  const ui = read('client/src/pages/store/AccountEngagementTab.tsx');
  assert.match(ui, /if \(!tabs\.some\(\(tab\)=>tab\.id===section\)\) setSection\(tabs\[0\]\?\.id \|\| 'preferences'\)/);
});

test('product alert worker honors the owner feature switch before processing queued jobs', () => {
  const worker = read('server/src/services/marketplaceEngagement.ts');
  assert.match(worker, /alertsEnabled\?\.value === 'false'/);
});


test('admin moderation notes are isolated between questions and reports', () => {
  const ui = read('client/src/pages/admin/AdminMarketplaceEngagementPage.tsx');
  assert.match(ui, /notes\[`q:\$\{id\}`\]/);
  assert.match(ui, /notes\[`r:\$\{id\}`\]/);
});

test('shop directory exposes aggregate verified-purchase ratings', () => {
  const storeController = read('server/src/controllers/storeController.ts');
  const shopType = read('client/src/types/index.ts');
  const directory = read('client/src/pages/store/ShopsDirectoryPage.tsx');
  const detail = read('client/src/pages/store/ShopStorefrontPage.tsx');
  assert.match(storeController, /AS review_count/);
  assert.match(storeController, /AS average_rating/);
  assert.match(shopType, /review_count\?: number/);
  assert.match(directory, /verified reviews/);
  assert.match(detail, /Verified reviews/);
  assert.ok(spec.paths['/api/store/shops'].get.responses['200'].content['application/json'].schema.$ref.endsWith('/StoreShopListResponse'));
  assert.ok(spec.components.schemas.StoreShopDirectoryItem.properties.average_rating);
});
