import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {readSchemaSources} from './helpers/schemaSource.ts';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const openapi = JSON.parse(read('docs/openapi.json')) as {
  paths: Record<string, Record<string, any>>;
  components: {schemas: Record<string, any>};
};

test('Phase 7 webhook endpoints require signed provider identity and exact request schemas', () => {
  for (const endpoint of ['/api/webhooks/payments', '/api/webhooks/shipments']) {
    const operation = openapi.paths[endpoint]?.post;
    assert.ok(operation, `${endpoint} is documented`);
    const provider = operation.parameters?.find((parameter: any) => parameter.name === 'x-ab-provider');
    assert.ok(provider?.required, `${endpoint} requires x-ab-provider`);
    assert.match(provider.description, /included in the HMAC-signed payload/i);
    assert.match(operation.description, /exact raw request body/i);
    assert.equal(operation['x-csrf-required'], false);
  }
  assert.deepEqual(openapi.components.schemas.ShipmentStatus.enum, [
    'label_created', 'picked_up', 'in_transit', 'out_for_delivery',
    'delivered', 'delivery_failed', 'returned_to_sender', 'cancelled',
  ]);
  assert.deepEqual(
    openapi.components.schemas.ShipmentWebhookRequest.properties.status.enum,
    openapi.components.schemas.ShipmentStatus.enum,
  );
});

test('payment and shipment webhook signatures bind timestamp, provider code and raw body', () => {
  const payment = read('server/src/controllers/paymentController.ts');
  const shipment = read('server/src/controllers/shipmentController.ts');
  for (const source of [payment, shipment]) {
    assert.match(source, /const providerCode = String\(req\.get\('x-ab-provider'\) \|\| ''\)\.toLowerCase\(\)/);
    assert.ok(source.includes('update(`${timestamp}.${providerCode}.`).update(rawBody)'));
    assert.match(source, /timingSafe/);
    assert.match(source, /payloadSha256|createHash\('sha256'\)/);
  }
  const api = read('docs/API.md');
  assert.match(api, /UTF8\(timestamp \+ "\." \+ provider_code \+ "\."\) \|\| exact_raw_HTTP_request_body/);
  assert.match(payment, /result === 'conflict'/);
  assert.match(shipment, /result === 'conflict'/);
  const payments = read('server/src/services/payments.ts');
  const schema = readSchemaSources();
  assert.ok(payments.includes("existing?.payload_sha256 === input.payloadSha256 ? 'duplicate' as const : 'conflict' as const"));
  assert.match(schema, /trg_webhook_event_identity_immutable/);
});

test('bank-transfer checkout takes amount from persisted integer minor units', () => {
  const payments = read('server/src/services/payments.ts');
  const orders = read('server/src/controllers/orderController.ts');
  const checkoutRepository = read('server/src/db/sqlite/checkoutRepository.ts');
  const checkout = read('client/src/pages/store/CheckoutPage.tsx');
  assert.match(checkoutRepository, /SELECT total_amount, total_amount_minor, currency_code, user_id, payment_method\s+FROM orders WHERE id = \?/);
  assert.match(checkoutRepository, /Number\.isSafeInteger\(amountMinor\).*amountMinor/);
  assert.match(payments, /SELECT id FROM payment_intents WHERE customer_reference = \? COLLATE NOCASE AND id != \? LIMIT 1/);
  assert.ok(orders.includes('checkoutRepository.createOrderBatch('), 'order controller must delegate checkout persistence');
  assert.ok(checkoutRepository.indexOf('itemInsert.run(') < checkoutRepository.indexOf('paymentIntentInsert.run('), 'payment intent must be created after persisted order lines');
  assert.ok(checkoutRepository.includes('amountMinor, currencyCode'), 'payment intent amount must come from persisted integer minor units');
  assert.match(checkout, /paymentMethod/);
  assert.match(checkout, /bank_transfer_enabled/);
});

test('bank-transfer payment is required for delivery and paid orders cannot be cancelled', () => {
  const schema = readSchemaSources();
  const admin = read('server/src/controllers/adminOrdersController.ts');
  const seller = read('server/src/controllers/sellerPortalController.ts');
  const account = read('server/src/controllers/accountController.ts');
  assert.match(schema, /trg_bank_transfer_delivery_requires_payment/);
  assert.match(schema, /trg_bank_transfer_cancel_requires_refund/);
  assert.match(schema, /idx_payment_intents_unique_customer_reference/);
  for (const source of [admin, seller]) {
    assert.match(source, /bank-transfer order cannot be delivered until its payment is verified/i);
    assert.match(source, /verified payment\. Process its refund before cancellation/i);
  }
  assert.match(account, /verified payment\. Submit a refund request instead of cancelling it/i);
});

test('advance and post-delivery receipts use separate ledger paths', () => {
  const finance = read('server/src/services/finance.ts');
  assert.match(finance, /hasDeliveryJournal \? '1010' : '2020'/);
  assert.match(finance, /hasVerifiedAdvance \? '2020' : '1010'/);
  assert.match(finance, /Customer refund payable for returned bank-transfer order/);
  assert.match(finance, /deliveryUsedCustomerAdvance/);
});

test('notification outbox uses idempotency, bounded delivery and no provider-specific dependency', () => {
  const notifications = read('server/src/services/notifications.ts');
  const schema = readSchemaSources();
  assert.match(notifications, /ON CONFLICT\(idempotency_key\) DO NOTHING/);
  assert.match(notifications, /Idempotency-Key/);
  assert.match(notifications, /AbortSignal\.timeout\(12_000\)/);
  assert.match(schema, /trg_notification_identity_immutable/);
  assert.match(schema, /trg_notification_no_delete/);
  assert.match(notifications, /notifications\.deliver/);
});

test('integration credentials are not exposed through public store settings', () => {
  const store = read('server/src/controllers/storeController.ts');
  const config = read('server/src/config.ts');
  const admin = read('server/src/controllers/adminCatalogController.ts');
  assert.match(store, /PUBLIC_SETTING_KEYS/);
  assert.doesNotMatch(store, /payment_webhooks_enabled|shipment_webhooks_enabled|PAYMENT_WEBHOOK_SECRET|EMAIL_API_KEY|SMS_API_KEY/);
  assert.match(config, /PAYMENT_WEBHOOK_SECRET/);
  assert.match(config, /SHIPMENT_WEBHOOK_SECRET/);
  assert.match(admin, /bank_transfer_enabled/);
  assert.match(admin, /payment_webhooks_enabled/);
  assert.match(admin, /notifications_enabled/);
});


test('wallet gateway slots remain fail-closed until credentials, adapter and checkout flow are integrated', () => {
  const providers = read('server/src/services/paymentProviders.ts');
  const config = read('server/src/config.ts');
  const admin = read('server/src/controllers/paymentController.ts');
  const ui = read('client/src/pages/admin/AdminIntegrationsPage.tsx');
  for (const field of ['PAYMENT_BKASH_ENABLED','PAYMENT_BKASH_APP_KEY','PAYMENT_BKASH_APP_SECRET','PAYMENT_NAGAD_ENABLED','PAYMENT_NAGAD_MERCHANT_ID','PAYMENT_NAGAD_MERCHANT_PRIVATE_KEY']) {
    assert.match(config, new RegExp(field));
  }
  assert.match(providers, /instanceof NotConfiguredProvider/);
  assert.match(providers, /checkoutAvailable: ready/);
  assert.match(providers, /checkoutFlowIntegrated = false/);
  assert.match(providers, /checkout_integration_required/);
  assert.match(admin, /getPaymentGatewayReadiness/);
  assert.match(ui, /credentialsConfigured/);
  assert.match(ui, /Integration shell only/);
  assert.match(ui, /Not wired yet/);
});

test('customer notification preference is rechecked at delivery and can suppress queued outbox rows', () => {
  const notifications = read('server/src/services/notifications.ts');
  const migration = read('server/src/db/migrations/15_notification_preference_delivery_and_suppression.ts');
  const schema = readSchemaSources();
  assert.match(notifications, /preference_user_id, preference_purpose/);
  assert.match(notifications, /notificationPreferenceAllows\(row\.preference_user_id, row\.preference_purpose, row\.channel\)/);
  assert.match(notifications, /status='suppressed'/);
  assert.match(migration, /'suppressed'/);
  assert.match(migration, /preference_user_id IS NOT NULL AND preference_purpose IS NOT NULL/);
  assert.match(schema, /notification_preference_delivery_and_suppression/);
});
