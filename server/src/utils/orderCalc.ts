import db from '../db/database.ts';

export interface RequestedOrderItem {
  productId: number;
  quantity: number;
}

export interface CalculatedOrderLine {
  productId: number;
  shopId: number;
  productName: string;
  productSku: string;
  productUnit: string;
  unitPrice: number;
  extraFeePerUnit: number;
  lineExtraFee: number;
  quantity: number;
  lineTotal: number;
}

export interface CalculatedShopOrder {
  shopId: number;
  shopName: string;
  shopSlug: string;
  isOfficial: boolean;
  commissionRate: number;
  items: CalculatedOrderLine[];
  location: {
    id: number | null;
    legacyZoneId: number | null;
    name: string;
    shippingFee: number;
    minOrderAmount: number;
    freeShippingMin: number | null;
    estimatedDelivery: string;
  };
  subtotal: number;
  discountAmount: number;
  couponCode: string;
  serviceFee: number;
  serviceFeeBreakdown: Array<{label: string; amount: number}>;
  taxAmount: number;
  deliveryCharge: number;
  totalAmount: number;
  platformCommission: number;
  sellerNetAmount: number;
}

export interface CalculatedMarketplaceSummary {
  groups: CalculatedShopOrder[];
  couponCode: string;
  grandSubtotal: number;
  grandDiscountAmount: number;
  grandServiceFee: number;
  grandDeliveryCharge: number;
  grandTaxAmount: number;
  grandTotalAmount: number;
}



/** Immutable, driver-neutral data required to calculate a checkout quote. */
export interface CheckoutPricingSnapshot {
  settings: Record<string, string>;
  products: Array<{
    id: number; shop_id: number; name: string; sku: string; unit: string;
    price: number; discount_price: number | null; extra_fee: number;
    stock_quantity: number; is_active: number; s_id: number | null;
    shop_name: string; shop_slug: string; is_official: number; shop_status: string;
    commission_rate: number; handling_fee: number; handling_fee_label: string;
    shop_min_order: number; shop_free_delivery_min: number | null;
    seller_status: string | null; seller_blocked: number | null;
  }>;
  coupon: {
    id: number; code: string; discount_type: 'percentage' | 'fixed';
    discount_value: number; min_order_amount: number; max_discount: number | null;
    usage_limit: number | null; used_count: number; expires_at: string | null;
    is_active: number;
  } | null;
  serviceLocations: Array<{
    id: number; shop_id: number; country: string; region_city: string;
    shipping_fee: number; min_order_amount: number; free_shipping_min: number | null;
    estimated_delivery: string; is_active: number;
  }>;
  shopFees: Array<{
    id: number; shop_id: number; name: string;
    fee_type: 'fixed' | 'percentage'; amount: number; is_active: number;
  }>;
  legacyZone: {
    id: number; name: string; delivery_charge: number;
    min_order_amount: number; free_delivery_min: number | null; is_active: number;
  } | null;
}

export interface CalculatedOrderSummary {
  items: CalculatedOrderLine[];
  zone: {
    id: number;
    name: string;
    delivery_charge: number;
    min_order_amount: number;
    free_delivery_min: number | null;
  };
  subtotal: number;
  discountAmount: number;
  couponCode: string;
  serviceFee: number;
  taxAmount: number;
  deliveryCharge: number;
  totalAmount: number;
}

export {OrderCalcError} from './checkoutPricing.ts';

export function toMinorUnits(amount: number): number {
  if (!Number.isFinite(amount)) throw new TypeError('Amount must be a finite number.');
  // Shift the decimal point in decimal notation instead of multiplying floats, so
  // half-cent values such as 10.075 round half away from zero (1008), not 1007.
  const abs = Math.abs(amount);
  const shifted = Number(`${abs}`.includes('e') ? abs.toFixed(8) + 'e2' : `${abs}e2`);
  const minorUnits = (amount < 0 ? -1 : 1) * Math.round(shifted);
  if (!Number.isSafeInteger(minorUnits)) throw new RangeError('Amount exceeds the safe minor-unit range.');
  return minorUnits;
}

export function fromMinorUnits(minorUnits: number): number {
  if (!Number.isSafeInteger(minorUnits)) throw new TypeError('Minor units must be a safe integer.');
  return minorUnits / 100;
}

export function round2(n: number): number {
  return fromMinorUnits(toMinorUnits(n));
}

export function getSettingMap(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

export function formatServerCurrency(
  amount: number,
  settings: Record<string, string>
): string {
  const symbol = settings.currency_symbol || '৳';
  const showDecimals = settings.currency_show_decimals === 'true';
  const position = settings.currency_position === 'after' ? 'after' : 'before';
  const formatted = new Intl.NumberFormat('en-BD', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(showDecimals ? amount : Math.round(amount));
  return position === 'after' ? `${formatted} ${symbol}` : `${symbol}${formatted}`;
}

export {calculateMarketplaceOrder} from './checkoutPricing.ts';
import {calculateMarketplaceOrder} from './checkoutPricing.ts';

// Single-shop compatible wrapper
export function calculateOrderTotals(
  params: {
    items: RequestedOrderItem[];
    zoneId: number;
    couponCode?: string;
  },
  snapshot: CheckoutPricingSnapshot
): CalculatedOrderSummary {
  const multi = calculateMarketplaceOrder({
    items: params.items,
    zoneId: params.zoneId,
    couponCode: params.couponCode,
  }, snapshot);

  const first = multi.groups[0];
  return {
    items: multi.groups.flatMap((g) => g.items),
    zone: {
      id: first?.location.legacyZoneId || params.zoneId,
      name: first?.location.name || '',
      delivery_charge: first?.location.shippingFee || 0,
      min_order_amount: first?.location.minOrderAmount || 0,
      free_delivery_min: first?.location.freeShippingMin ?? null,
    },
    subtotal: multi.grandSubtotal,
    discountAmount: multi.grandDiscountAmount,
    couponCode: multi.couponCode,
    serviceFee: multi.grandServiceFee,
    taxAmount: multi.grandTaxAmount,
    deliveryCharge: multi.grandDeliveryCharge,
    totalAmount: multi.grandTotalAmount,
  };
}
