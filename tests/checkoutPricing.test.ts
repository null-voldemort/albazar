import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateMarketplaceOrder, OrderCalcError} from '../server/src/utils/checkoutPricing.ts';
import type {CheckoutPricingSnapshot} from '../server/src/utils/orderCalc.ts';

function snapshot(overrides: Partial<CheckoutPricingSnapshot> = {}): CheckoutPricingSnapshot {
  return {
    settings: {
      accepting_orders: 'true',
      stock_tracking_enabled: 'true',
      max_distinct_items_per_order: '50',
      max_quantity_per_item: '99',
      order_minimum_subtotal: '0',
      order_maximum_total: '1000000',
      tax_rate: '5',
      free_delivery_global_min: '0',
      currency_symbol: '৳',
      currency_show_decimals: 'true',
      currency_position: 'before',
    },
    products: [{
      id: 101, shop_id: 7, name: 'Test product', sku: 'TEST-101', unit: 'piece',
      price: 100, discount_price: 90, extra_fee: 2, stock_quantity: 20, is_active: 1,
      s_id: 7, shop_name: 'Test Shop', shop_slug: 'test-shop', is_official: 0,
      shop_status: 'active', commission_rate: 10, handling_fee: 5,
      handling_fee_label: 'Handling', shop_min_order: 0, shop_free_delivery_min: null,
      seller_status: 'approved', seller_blocked: 0,
    }],
    coupon: null,
    serviceLocations: [{
      id: 71, shop_id: 7, country: 'Bangladesh', region_city: 'Sylhet',
      shipping_fee: 10, min_order_amount: 0, free_shipping_min: null,
      estimated_delivery: '1-3 business days', is_active: 1,
    }],
    shopFees: [{id: 1, shop_id: 7, name: 'Packaging', fee_type: 'fixed', amount: 2, is_active: 1}],
    legacyZone: null,
    ...overrides,
  };
}

const request = {items: [{productId: 101, quantity: 2}], shopLocations: {'7': 71}};

test('calculates seller marketplace price, fees, tax, delivery and commission from immutable snapshot', () => {
  const result = calculateMarketplaceOrder(request, snapshot());
  assert.equal(result.groups.length, 1);
  assert.equal(result.grandSubtotal, 180);
  assert.equal(result.grandServiceFee, 11);
  assert.equal(result.grandTaxAmount, 9);
  assert.equal(result.grandDeliveryCharge, 10);
  assert.equal(result.grandTotalAmount, 210);
  assert.equal(result.groups[0].platformCommission, 18);
  assert.equal(result.groups[0].sellerNetAmount, 192);
});

test('applies coupon discount proportionally and only once to taxable subtotal', () => {
  const result = calculateMarketplaceOrder({...request, couponCode: 'SAVE10'}, snapshot({
    coupon: {
      id: 1, code: 'SAVE10', discount_type: 'percentage', discount_value: 10,
      min_order_amount: 100, max_discount: null, usage_limit: 10, used_count: 2,
      expires_at: null, is_active: 1,
    },
  }));
  assert.equal(result.grandDiscountAmount, 18);
  assert.equal(result.grandTaxAmount, 8.1);
  assert.equal(result.grandTotalAmount, 191.1);
});

test('rejects unavailable or paused products and shops', () => {
  assert.throws(() => calculateMarketplaceOrder(request, snapshot({
    products: [{...snapshot().products[0], is_active: 0}],
  })), (error: unknown) => error instanceof OrderCalcError && error.status === 400);
  assert.throws(() => calculateMarketplaceOrder(request, snapshot({
    products: [{...snapshot().products[0], shop_status: 'paused'}],
  })), /currently unavailable or paused/);
});

test('rejects mismatched delivery location even when that location exists', () => {
  assert.throws(() => calculateMarketplaceOrder(request, snapshot({
    serviceLocations: [{...snapshot().serviceLocations[0], shop_id: 99}],
  })), /Selected delivery location is not available/);
});

test('rejects expired, exhausted and inactive coupons', () => {
  const base = {
    id: 1, code: 'SAVE10', discount_type: 'fixed' as const, discount_value: 10,
    min_order_amount: 0, max_discount: null, usage_limit: 1, used_count: 1,
    expires_at: null, is_active: 1,
  };
  assert.throws(() => calculateMarketplaceOrder({...request, couponCode: 'SAVE10'}, snapshot({coupon: base})), /reached its usage limit/);
  assert.throws(() => calculateMarketplaceOrder({...request, couponCode: 'SAVE10'}, snapshot({
    coupon: {...base, usage_limit: null, used_count: 0, expires_at: '2000-01-01 00:00:00'},
  })), /has expired/);
  assert.throws(() => calculateMarketplaceOrder({...request, couponCode: 'SAVE10'}, snapshot({
    coupon: {...base, is_active: 0, usage_limit: null, used_count: 0},
  })), /invalid or inactive/);
});

test('enforces quantity and order-level limits from settings', () => {
  assert.throws(() => calculateMarketplaceOrder({...request, items: [{productId: 101, quantity: 100}]}, snapshot()), /Each product quantity must be between/);
  assert.throws(() => calculateMarketplaceOrder(request, snapshot({settings: {...snapshot().settings, order_maximum_total: '100'}})), /maximum order total/);
});

test('honors shop-specific free delivery thresholds', () => {
  const result = calculateMarketplaceOrder(request, snapshot({
    serviceLocations: [{...snapshot().serviceLocations[0], free_shipping_min: 150}],
  }));
  assert.equal(result.grandDeliveryCharge, 0);
});

test('rejects checkout when platform order intake is disabled', () => {
  assert.throws(() => calculateMarketplaceOrder(request, snapshot({
    settings: {...snapshot().settings, accepting_orders: 'false', closed_message: 'Closed for maintenance'},
  })), (error: unknown) => error instanceof OrderCalcError && error.status === 503 && error.message === 'Closed for maintenance');
});
