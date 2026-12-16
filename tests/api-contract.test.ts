import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {readSchemaSources} from './helpers/schemaSource.ts';

const root = process.cwd();
const routePrefixes: Record<string, string> = {
  accountRoutes: '/api/account',
  adminRoutes: '/api/admin',
  authRoutes: '/api/auth',
  cartRoutes: '/api/cart',
  orderRoutes: '/api/orders',
  sellerRoutes: '/api/seller',
  storeRoutes: '/api/store',
};

test('OpenAPI inventory contains every registered Express route', () => {
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'docs/openapi.json'), 'utf8'));
  const missing: string[] = [];
  for (const [file, prefix] of Object.entries(routePrefixes)) {
    const source = fs.readFileSync(path.join(root, 'server/src/routes', `${file}.ts`), 'utf8');
    const routePattern = /router\.(get|post|put|patch|delete)\(\s*[\'"]([^\'"]+)[\'"]/g;
    for (const match of source.matchAll(routePattern)) {
      const method = match[1];
      const route = match[2].replace(/:([A-Za-z0-9_]+)/g, '{$1}');
      const fullPath = `${prefix}${route === '/' ? '' : route}`;
      if (!spec.paths?.[fullPath]?.[method]) missing.push(`${method.toUpperCase()} ${fullPath}`);
    }
  }
  assert.deepEqual(missing, []);
  assert.ok(spec.paths['/api/health']?.get);
  assert.ok(spec.paths['/api/ready']?.get);
  assert.ok(spec.paths['/api/openapi.json']?.get);
});


test('administrative checkout, inventory and backup controls match the API contract', () => {
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'docs/openapi.json'), 'utf8'));
  const controller = fs.readFileSync(path.join(root, 'server/src/controllers/adminCatalogController.ts'), 'utf8');
  const reference = fs.readFileSync(path.join(root, 'docs/API.md'), 'utf8');
  const properties = spec.components.schemas.AdminSettingsRequest.properties;
  const settings = [
    'cod_enabled',
    'guest_checkout_enabled',
    'stock_tracking_enabled',
    'order_minimum_subtotal',
    'order_maximum_total',
    'max_distinct_items_per_order',
    'max_quantity_per_item',
    'automatic_backups_enabled',
    'backup_interval_hours',
    'backup_retention_count',
    'refunds_enabled',
    'refund_window_days',
    'refund_max_requests_per_order',
    'shipment_tracking_enabled',
    'reviews_enabled',
    'review_auto_publish',
    'support_enabled',
    'support_max_open_tickets',
    'disputes_enabled',
    'dispute_window_days',
    'risk_monitoring_enabled',
    'risk_orders_per_hour_threshold',
    'risk_order_total_threshold_minor',
    'risk_refund_requests_24h_threshold',
    'questions_enabled',
    'product_alerts_enabled',
    'wishlists_enabled',
    'saved_carts_enabled',
    'abuse_reports_enabled',
    'saved_carts_per_customer',
    'wishlist_items_per_customer',
    'product_alerts_per_customer',
    'questions_per_customer_daily',
    'abuse_reports_per_customer_daily',
  ];
  for (const key of settings) {
    assert.ok(properties[key], `OpenAPI schema missing ${key}`);
    assert.ok(controller.includes(`'${key}'`), `Server allowlist/validator missing ${key}`);
    assert.ok(reference.includes(`\`${key}\``), `API reference missing ${key}`);
  }
});

test('order idempotency and read-only database diagnostics are documented', () => {
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'docs/openapi.json'), 'utf8'));
  assert.ok(spec.paths['/api/orders'].post.parameters.some((parameter: {name: string}) => parameter.name === 'Idempotency-Key'));
  assert.ok(spec.paths['/api/admin/database/health']?.get);
  assert.ok(spec.paths['/api/admin/backups/{filename}/verify']?.post);
});


test('order lifecycle protections are represented in source and API documentation', () => {
  const admin = fs.readFileSync(path.join(root, 'server/src/controllers/adminOrdersController.ts'), 'utf8');
  const seller = fs.readFileSync(path.join(root, 'server/src/controllers/sellerPortalController.ts'), 'utf8');
  const transitions = fs.readFileSync(path.join(root, 'server/src/utils/orderTransitions.ts'), 'utf8');
  const api = fs.readFileSync(path.join(root, 'docs/API.md'), 'utf8');
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'docs/openapi.json'), 'utf8'));
  assert.ok(admin.includes('getOrderStatusEffect'));
  assert.ok(seller.includes('getOrderStatusEffect'));
  assert.ok(transitions.includes('Returned stock is never automatically'));
  assert.ok(api.includes('Only a delivered order can be marked returned'));
  assert.ok(spec.paths['/api/admin/orders/{id}/status'].patch.description.includes('Returned orders are final'));
  assert.ok(spec.paths['/api/admin/orders/{id}/cash'].patch.description.includes('only for Cash on Delivery orders after delivery'));
});

test('financial ledger and seller settlement routes are fully represented in OpenAPI', () => {
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'docs/openapi.json'), 'utf8'));
  const api = fs.readFileSync(path.join(root, 'docs/API.md'), 'utf8');
  const schema = readSchemaSources(root);
  const finance = fs.readFileSync(path.join(root, 'server/src/services/finance.ts'), 'utf8');
  assert.ok(spec.paths['/api/admin/finance/overview']?.get);
  assert.ok(spec.paths['/api/admin/finance/payout-requests']?.get);
  assert.ok(spec.paths['/api/admin/finance/payout-requests/{id}']?.patch);
  assert.ok(spec.paths['/api/admin/finance/opening-balances/shops']?.get);
  assert.ok(spec.paths['/api/admin/finance/opening-balances']?.post);
  assert.ok(spec.paths['/api/seller/finance']?.get);
  assert.ok(spec.paths['/api/seller/finance/payout-requests']?.post);
  assert.ok(spec.components.schemas.FinancialOverviewResponse);
  assert.ok(spec.components.schemas.SellerFinanceResponse);
  assert.ok(spec.components.schemas.AdminPayoutReviewRequest);
  assert.ok(spec.components.schemas.SellerOpeningBalanceRequest);
  assert.ok(spec.paths['/api/seller/finance/payout-requests'].post.parameters.some((parameter: {name: string}) => parameter.name === 'Idempotency-Key'));
  assert.ok(api.includes('deliberately does not post historical delivered/returned orders'));
  assert.ok(api.includes('one permanent, evidence-backed opening balance per seller shop'));
  assert.ok(api.includes('does not initiate a bank or mobile-financial-service transfer'));
  assert.ok(schema.includes('integer_money_and_double_entry_financial_ledger'));
  assert.ok(schema.includes('Posted financial entries are immutable'));
  assert.ok(finance.includes('postOrderDeliveryJournal'));
  assert.ok(finance.includes('postOrderReturnJournal'));
});

test('Phase 4 refund and shipment routes expose complete request and response schemas', () => {
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'docs/openapi.json'), 'utf8'));
  const api = fs.readFileSync(path.join(root, 'docs/API.md'), 'utf8');
  const requirements: Array<[string, string]> = [
    ['/api/account/orders/{orderNumber}/refund-requests', 'get'],
    ['/api/account/orders/{orderNumber}/refund-requests', 'post'],
    ['/api/account/orders/{orderNumber}/shipment', 'get'],
    ['/api/admin/finance/refund-requests', 'get'],
    ['/api/admin/finance/refund-requests/{id}', 'patch'],
    ['/api/admin/orders/{id}/shipment', 'get'],
    ['/api/admin/orders/{id}/shipment', 'put'],
    ['/api/admin/orders/{id}/shipment/events', 'post'],
    ['/api/admin/shipments', 'get'],
  ];
  for (const [pathName, method] of requirements) {
    assert.ok(spec.paths[pathName]?.[method], `Missing OpenAPI operation ${method.toUpperCase()} ${pathName}`);
    assert.ok(spec.paths[pathName][method].responses['400']);
    assert.ok(spec.paths[pathName][method].responses['401']);
  }
  const requestSchemas = [
    'CustomerRefundCreateRequest', 'AdminRefundReviewRequest', 'ShipmentUpsertRequest', 'ShipmentEventRequest',
  ];
  for (const name of requestSchemas) assert.ok(spec.components.schemas[name], `Missing schema ${name}`);
  const responseSchemas = [
    'CustomerRefundCreateResponse', 'CustomerRefundRequestItem', 'CustomerRefundListResponse', 'AdminRefundListResponse',
    'AdminRefundReviewResponse', 'AdminShipmentResponse', 'CustomerShipmentResponse',
    'AdminShipmentListResponse', 'AdminShipmentUpsertResponse', 'AdminShipmentEventResponse',
  ];
  for (const name of responseSchemas) assert.ok(spec.components.schemas[name], `Missing schema ${name}`);
  const customerRefundFields = Object.keys(spec.components.schemas.CustomerRefundRequestItem.properties);
  for (const privateField of ['admin_note', 'refund_method', 'external_reference', 'reviewed_by_admin_id', 'paid_by_admin_id']) {
    assert.ok(!customerRefundFields.includes(privateField), `Customer refund schema must not expose ${privateField}`);
  }
  assert.ok(Object.keys(spec.components.schemas.RefundRequestItem.properties).includes('admin_note'), 'Admin refund schema retains internal review notes');
  assert.ok(spec.paths['/api/account/orders/{orderNumber}/refund-requests'].post.parameters.some((p: {name: string}) => p.name === 'Idempotency-Key'));
  assert.equal(spec.paths['/api/admin/finance/refund-requests/{id}'].patch['x-authentication'], 'admin');
  assert.equal(spec.paths['/api/admin/finance/refund-requests/{id}'].patch['x-required-admin-permission'], 'finance');
  assert.ok(api.includes('Refund approvals check the seller payable allocation against outstanding seller payout reservations'));
  assert.ok(api.includes('Tracking URLs must use HTTPS'));
  assert.ok(api.includes("visible in the customer's tracking timeline"));
});


test('refund and manual shipment controls are owner-gated, configurable and documented', () => {
  const controller = fs.readFileSync(path.join(root, 'server/src/controllers/adminCatalogController.ts'), 'utf8');
  const seed = fs.readFileSync(path.join(root, 'server/src/db/seed.ts'), 'utf8');
  const refundService = fs.readFileSync(path.join(root, 'server/src/services/refunds.ts'), 'utf8');
  const shipmentController = fs.readFileSync(path.join(root, 'server/src/controllers/shipmentController.ts'), 'utf8');
  const settingsPage = fs.readFileSync(path.join(root, 'client/src/pages/admin/AdminSettingsPage.tsx'), 'utf8');
  const deliveryPage = fs.readFileSync(path.join(root, 'client/src/pages/admin/AdminDeliveryPage.tsx'), 'utf8');
  const api = fs.readFileSync(path.join(root, 'docs/API.md'), 'utf8');
  for (const key of ['refunds_enabled', 'refund_window_days', 'refund_max_requests_per_order', 'shipment_tracking_enabled']) {
    assert.ok(controller.includes(`'${key}'`), `Missing server validation for ${key}`);
    assert.ok(seed.includes(`${key}:`), `Missing default for ${key}`);
    assert.ok(settingsPage.includes(key), `Missing admin control for ${key}`);
    assert.ok(api.includes(`\`${key}\``), `Missing API documentation for ${key}`);
  }
  assert.ok(controller.includes("req.adminUser?.role !== 'admin'"));
  assert.ok(refundService.includes('enforceCustomerRefundPolicy'));
  assert.ok(shipmentController.includes('assertShipmentTrackingEnabled'));
  assert.ok(deliveryPage.includes("settings.shipment_tracking_enabled === 'false'"));
});

test('Phase 5 trust, customer-support and seller-dispute routes have field-level OpenAPI contracts', () => {
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'docs/openapi.json'), 'utf8'));
  const api = fs.readFileSync(path.join(root, 'docs/API.md'), 'utf8');
  const operations: Array<[string, string, string]> = [
    ['/api/account/reviews/eligible','get','CustomerEligibleReviewItemsResponse'],
    ['/api/account/reviews','get','CustomerReviewListResponse'],
    ['/api/account/orders/{orderNumber}/items/{itemId}/reviews','post','CustomerReviewCreateResponse'],
    ['/api/account/support/tickets','get','CustomerSupportTicketListResponse'],
    ['/api/account/support/tickets','post','CustomerSupportTicketCreateResponse'],
    ['/api/account/support/tickets/{id}/messages','get','CustomerSupportMessageListResponse'],
    ['/api/account/support/tickets/{id}/messages','post','ActionOkResponse'],
    ['/api/account/disputes','get','CustomerDisputeListResponse'],
    ['/api/account/disputes','post','CustomerDisputeCreateResponse'],
    ['/api/seller/reviews','get','SellerReviewListResponse'],
    ['/api/seller/reviews/{id}/response','post','ActionOkResponse'],
    ['/api/seller/disputes','get','SellerDisputeListResponse'],
    ['/api/seller/disputes/{id}/reply','post','ActionOkResponse'],
    ['/api/admin/trust/overview','get','TrustSafetyOverviewResponse'],
    ['/api/admin/trust/reviews','get','AdminReviewListResponse'],
    ['/api/admin/trust/reviews/{id}','patch','AdminReviewModerationResponse'],
    ['/api/admin/trust/tickets','get','AdminSupportTicketListResponse'],
    ['/api/admin/trust/assignees','get','AdminSupportAssigneesResponse'],
    ['/api/admin/trust/tickets/{id}/messages','get','AdminSupportThreadResponse'],
    ['/api/admin/trust/tickets/{id}','patch','ActionOkResponse'],
    ['/api/admin/trust/tickets/{id}/messages','post','ActionOkResponse'],
    ['/api/admin/trust/disputes','get','AdminDisputeListResponse'],
    ['/api/admin/trust/disputes/{id}','patch','AdminDisputeUpdateResponse'],
    ['/api/admin/trust/risk-flags','get','AdminRiskFlagListResponse'],
    ['/api/admin/trust/risk-flags','post','AdminManualRiskFlagCreateResponse'],
    ['/api/admin/trust/risk-flags/{id}','patch','AdminRiskFlagUpdateResponse'],
  ];
  for (const [route, method, responseSchema] of operations) {
    const operation = spec.paths[route]?.[method];
    assert.ok(operation, `Missing ${method.toUpperCase()} ${route}`);
    assert.ok(operation.responses['400'], `${route} must describe validation errors`);
    assert.ok(operation.responses['401'], `${route} must describe authentication errors`);
    assert.ok(operation.responses[method === 'post' ? '201' : '200'], `${route} success response missing`);
    // Every create/reply POST in this trust-safety route set returns 201; mutations use PATCH/200.
    const response = operation.responses[method === 'post' ? '201' : '200'];
    assert.ok(response.content?.['application/json']?.schema?.$ref?.endsWith(`/${responseSchema}`), `Wrong response schema for ${method.toUpperCase()} ${route}`);
  }
  for (const schema of [
    'CustomerReviewCreateRequest','CustomerSupportTicketCreateRequest','CustomerSupportMessageCreateRequest',
    'CustomerDisputeCreateRequest','AdminReviewModerationRequest','AdminSupportTicketUpdateRequest',
    'AdminSupportMessageCreateRequest','AdminDisputeUpdateRequest','AdminManualRiskFlagCreateRequest','AdminRiskFlagUpdateRequest',
  ]) assert.ok(spec.components.schemas[schema], `Missing request schema ${schema}`);

  for (const route of ['/api/admin/trust/overview','/api/admin/trust/reviews','/api/admin/trust/tickets','/api/admin/trust/assignees','/api/admin/trust/disputes','/api/admin/trust/risk-flags']) {
    const method = route.endsWith('/overview') || route.endsWith('/reviews') || route.endsWith('/tickets') || route.endsWith('/disputes') || route.endsWith('/risk-flags') ? 'get' : 'get';
    assert.equal(spec.paths[route][method]['x-required-admin-permission'], 'trust');
  }
  assert.ok(api.includes('Customer reviews, support and disputes'));
  assert.ok(api.includes('internal_only=true'));
  assert.ok(api.includes('risk_refund_requests_24h_threshold'));
});

test('Phase 5 owner policy settings are validated, hidden from staff and documented', () => {
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'docs/openapi.json'), 'utf8'));
  const controller = fs.readFileSync(path.join(root, 'server/src/controllers/adminCatalogController.ts'), 'utf8');
  const settingsPage = fs.readFileSync(path.join(root, 'client/src/pages/admin/AdminSettingsPage.tsx'), 'utf8');
  const keys = [
    'reviews_enabled','review_auto_publish','support_enabled','support_max_open_tickets',
    'disputes_enabled','dispute_window_days','risk_monitoring_enabled',
    'risk_orders_per_hour_threshold','risk_order_total_threshold_minor','risk_refund_requests_24h_threshold',
  ];
  for (const key of keys) {
    assert.ok(spec.components.schemas.AdminSettingsRequest.properties[key], `Missing OpenAPI setting ${key}`);
    assert.ok(controller.includes(`'${key}'`), `Missing server setting validator ${key}`);
    assert.ok(settingsPage.includes(key), `Missing administrator control ${key}`);
  }
  assert.ok(controller.includes('const OWNER_ONLY_SETTING_KEYS = new Set(['));
  assert.ok(controller.includes("(!OWNER_ONLY_SETTING_KEYS.has(row.key) || req.adminUser?.role === 'admin')"), 'staff must not receive owner-only settings');
  assert.ok(controller.includes("Object.keys(body).some((key) => OWNER_ONLY_SETTING_KEYS.has(key)) && req.adminUser?.role !== 'admin'"), 'staff writes to owner-only settings must be rejected');
});


test('sensitive origin checks do not trust raw X-Forwarded-Host metadata', () => {
  const auth = fs.readFileSync(path.join(root, 'server/src/middleware/auth.ts'), 'utf8');
  const server = fs.readFileSync(path.join(root, 'server/src/index.ts'), 'utf8');
  assert.ok(auth.includes("const host = req.get('host');"));
  assert.ok(server.includes("const host = req.get('host');"));
  assert.ok(!auth.includes("req.get('x-forwarded-host')"));
  assert.ok(!server.includes("req.get('x-forwarded-host')"));
});

test('seller payout review is protected by the primary-administrator gate', () => {
  const routes = fs.readFileSync(path.join(root, 'server/src/routes/adminRoutes.ts'), 'utf8');
  const match = routes.match(/router\.patch\(['"]\/finance\/payout-requests\/:id['"],([^;]+)\);/);
  assert.ok(match, 'payout review route must exist');
  assert.ok(match[1].includes('adminSensitiveLimiter'));
  assert.ok(match[1].includes('requireSuperAdmin'));
  assert.ok(!match[1].includes("requirePermission('finance')"));
});

test('customer, seller and administrator failed-login counters use the serialized lockout service', () => {
  const service = fs.readFileSync(path.join(root, 'server/src/services/loginAttempts.ts'), 'utf8');
  assert.ok(service.includes('identityRepository.recordFailedLoginAttempt('));
  assert.ok(service.includes('MAX_FAILED_LOGIN_ATTEMPTS = 5'));
  assert.ok(service.includes('LOGIN_LOCK_DURATION_MS = 15 * 60 * 1000'));
  for (const file of ['authController.ts', 'sellerAuthController.ts', 'adminAuthController.ts']) {
    const controller = fs.readFileSync(path.join(root, 'server/src/controllers', file), 'utf8');
    assert.ok(controller.includes('recordFailedLoginAttempt('), `${file} must use the serialized lockout service`);
    assert.ok(!controller.includes('SET failed_login_attempts = ?, locked_until = ?'), `${file} must not perform the old non-atomic counter update`);
  }
});

test('Phase 13 order fulfillment transitions are strict and shared by seller/admin controls', () => {
  const serverTransitions = fs.readFileSync(path.join(root, 'server/src/utils/orderTransitions.ts'), 'utf8');
  const clientTransitions = fs.readFileSync(path.join(root, 'client/src/lib/orderTransitions.ts'), 'utf8');
  const adminPage = fs.readFileSync(path.join(root, 'client/src/pages/admin/AdminOrdersPage.tsx'), 'utf8');
  const sellerPage = fs.readFileSync(path.join(root, 'client/src/pages/seller/SellerOrdersAndProfileTab.tsx'), 'utf8');
  const integration = fs.readFileSync(path.join(root, 'tests/http-integration.test.ts'), 'utf8');

  for (const status of ['pending', 'confirmed', 'packed', 'out_for_delivery', 'delivered', 'cancelled', 'returned']) {
    assert.ok(serverTransitions.includes(`'${status}'`), `Server transition map must include ${status}`);
    assert.ok(clientTransitions.includes(`${status}:`), `Client transition map must include ${status}`);
  }
  assert.ok(serverTransitions.includes("pending: ['confirmed']"));
  assert.ok(serverTransitions.includes("confirmed: ['packed']"));
  assert.ok(serverTransitions.includes("packed: ['out_for_delivery']"));
  assert.ok(serverTransitions.includes("out_for_delivery'"));
  assert.ok(serverTransitions.includes('delivered'));
  assert.ok(adminPage.includes('canTransitionOrderStatus'));
  assert.ok(sellerPage.includes('canTransitionOrderStatus'));
  assert.ok(clientTransitions.includes("paymentMethod === 'Bank Transfer'"));
  for (const file of ['adminOrdersController.ts', 'sellerPortalController.ts']) {
    const controller = fs.readFileSync(path.join(root, 'server/src/controllers', file), 'utf8');
    assert.ok(controller.includes("effect === 'reactivate' && order.payment_method === 'Bank Transfer'"));
    assert.ok(controller.includes('payment intent was cancelled'));
  }
  assert.ok(integration.includes('seller onboarding is gated until approval'));
  assert.ok(integration.includes('registered customer cart, order history, ownership and cancellation'));
  assert.ok(integration.includes('pending order cannot skip fulfillment stages'));
});
