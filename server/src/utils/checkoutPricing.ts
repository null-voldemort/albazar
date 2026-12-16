import type {
  CalculatedMarketplaceSummary,
  CalculatedOrderLine,
  CalculatedShopOrder,
  CheckoutPricingSnapshot,
  RequestedOrderItem,
} from './orderCalc.ts';

export class OrderCalcError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'OrderCalcError';
    this.status = status;
  }
}

function toMinorUnits(amount: number): number {
  if (!Number.isFinite(amount)) throw new TypeError('Amount must be a finite number.');
  const abs = Math.abs(amount);
  const shifted = Number(`${abs}`.includes('e') ? abs.toFixed(8) + 'e2' : `${abs}e2`);
  const minorUnits = (amount < 0 ? -1 : 1) * Math.round(shifted);
  if (!Number.isSafeInteger(minorUnits)) throw new RangeError('Amount exceeds the safe minor-unit range.');
  return minorUnits;
}

function fromMinorUnits(minorUnits: number): number {
  if (!Number.isSafeInteger(minorUnits)) throw new TypeError('Minor units must be a safe integer.');
  return minorUnits / 100;
}

function round2(value: number): number {
  return fromMinorUnits(toMinorUnits(value));
}

function formatServerCurrency(amount: number, settings: Record<string, string>): string {
  const symbol = settings.currency_symbol || '৳';
  const showDecimals = settings.currency_show_decimals === 'true';
  const position = settings.currency_position === 'after' ? 'after' : 'before';
  const formatted = new Intl.NumberFormat('en-BD', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(showDecimals ? amount : Math.round(amount));
  return position === 'after' ? `${formatted} ${symbol}` : `${symbol}${formatted}`;
}

export function calculateMarketplaceOrder(
  params: {
    items: RequestedOrderItem[];
    zoneId?: number | null;
    shopLocations?: Record<string, number>;
    couponCode?: string;
  },
  snapshot: CheckoutPricingSnapshot
): CalculatedMarketplaceSummary {
  const settings = snapshot.settings;
  if (settings.accepting_orders === 'false') {
    throw new OrderCalcError(
      settings.closed_message || 'Store is temporarily not accepting orders.',
      503
    );
  }

  if (!params.items || params.items.length === 0) {
    throw new OrderCalcError('Your cart is empty.', 400);
  }

  const maxDistinctItems = Math.max(1, Math.min(100, Number(settings.max_distinct_items_per_order) || 50));
  const maxQuantityPerItem = Math.max(1, Math.min(999, Number(settings.max_quantity_per_item) || 99));
  const consolidated = new Map<number, number>();
  for (const item of params.items) {
    const qty = Math.floor(Number(item.quantity));
    if (!Number.isFinite(qty) || qty <= 0 || qty > maxQuantityPerItem) {
      throw new OrderCalcError(`Each product quantity must be between 1 and ${maxQuantityPerItem}.`, 400);
    }
    const mergedQty = (consolidated.get(item.productId) || 0) + qty;
    if (mergedQty > maxQuantityPerItem) {
      throw new OrderCalcError(`A product quantity cannot exceed ${maxQuantityPerItem}.`, 400);
    }
    consolidated.set(item.productId, mergedQty);
  }
  if (consolidated.size > maxDistinctItems) {
    throw new OrderCalcError(`An order can contain at most ${maxDistinctItems} different products.`, 400);
  }

  const productById = new Map<number, CheckoutPricingSnapshot['products'][number]>(snapshot.products.map((product) => [Number(product.id), product] as const));

  type RawGroup = {
    shopId: number;
    shopName: string;
    shopSlug: string;
    isOfficial: boolean;
    commissionRate: number;
    handlingFee: number;
    handlingFeeLabel: string;
    shopMinOrder: number;
    shopFreeDeliveryMin: number | null;
    lines: CalculatedOrderLine[];
    subtotal: number;
    itemExtraTotal: number;
  };

  const groupsMap = new Map<number, RawGroup>();

  for (const [productId, quantity] of consolidated.entries()) {
    const prod = productById.get(productId);

    if (!prod || prod.is_active !== 1) {
      throw new OrderCalcError(
        'One or more items in your cart are no longer available.',
        400
      );
    }

    if (!prod.s_id || prod.shop_status !== 'active') {
      throw new OrderCalcError(
        `Shop for "${prod.name}" is currently unavailable or paused.`,
        400
      );
    }
    if (!prod.is_official && (prod.seller_blocked === 1 || prod.seller_status !== 'approved')) {
      throw new OrderCalcError(
        `Seller shop "${prod.shop_name}" is currently unavailable.`,
        400
      );
    }

    if (settings.stock_tracking_enabled !== 'false') {
      if (prod.stock_quantity <= 0) {
        throw new OrderCalcError(`"${prod.name}" is currently out of stock.`, 400);
      }
      if (quantity > prod.stock_quantity) {
        throw new OrderCalcError(
          `Only ${prod.stock_quantity} left in stock for "${prod.name}".`,
          400
        );
      }
    }

    const effectivePrice =
      prod.discount_price !== null && prod.discount_price < prod.price
        ? round2(prod.discount_price)
        : round2(prod.price);
    const extraPerUnit = Math.max(0, round2(Number(prod.extra_fee) || 0));
    const lineExtraFee = round2(extraPerUnit * quantity);
    const lineTotal = round2(effectivePrice * quantity);

    const shopId = Number(prod.s_id);
    let group = groupsMap.get(shopId);
    if (!group) {
      group = {
        shopId,
        shopName: prod.shop_name,
        shopSlug: prod.shop_slug,
        isOfficial: prod.is_official === 1,
        commissionRate: Math.max(0, Math.min(100, Number(prod.commission_rate) || 0)),
        handlingFee: Math.max(0, round2(Number(prod.handling_fee) || 0)),
        handlingFeeLabel: prod.handling_fee_label || 'Packaging & Service Fee',
        shopMinOrder: Math.max(0, Number(prod.shop_min_order) || 0),
        shopFreeDeliveryMin:
          prod.shop_free_delivery_min !== null && prod.shop_free_delivery_min !== undefined
            ? Number(prod.shop_free_delivery_min)
            : null,
        lines: [],
        subtotal: 0,
        itemExtraTotal: 0,
      };
      groupsMap.set(shopId, group);
    }

    group.subtotal = round2(group.subtotal + lineTotal);
    group.itemExtraTotal = round2(group.itemExtraTotal + lineExtraFee);
    group.lines.push({
      productId: prod.id,
      shopId,
      productName: prod.name,
      productSku: prod.sku,
      productUnit: prod.unit,
      unitPrice: effectivePrice,
      extraFeePerUnit: extraPerUnit,
      lineExtraFee,
      quantity,
      lineTotal,
    });
  }

  const rawGroups = Array.from(groupsMap.values());
  const grandSubtotal = round2(rawGroups.reduce((sum, g) => sum + g.subtotal, 0));
  const minimumSubtotal = Math.max(0, Number(settings.order_minimum_subtotal) || 0);
  if (grandSubtotal < minimumSubtotal) {
    throw new OrderCalcError(`The minimum order subtotal is ${formatServerCurrency(minimumSubtotal, settings)}.`, 400);
  }

  // Validate coupon across grandSubtotal
  let totalDiscount = 0;
  let appliedCouponCode = '';

  if (params.couponCode && params.couponCode.trim()) {
    const code = params.couponCode.trim().toUpperCase();
    const coupon = snapshot.coupon && snapshot.coupon.code.toUpperCase() === code
      ? snapshot.coupon
      : null;

    if (!coupon || coupon.is_active !== 1) {
      throw new OrderCalcError('Coupon code is invalid or inactive.', 400);
    }
    if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
      throw new OrderCalcError('This coupon code has expired.', 400);
    }
    if (coupon.usage_limit !== null && coupon.used_count >= coupon.usage_limit) {
      throw new OrderCalcError('This coupon has reached its usage limit.', 400);
    }
    if (grandSubtotal < coupon.min_order_amount) {
      throw new OrderCalcError(
        `Coupon ${coupon.code} requires a minimum subtotal of ${formatServerCurrency(coupon.min_order_amount, settings)}.`,
        400
      );
    }

    if (coupon.discount_type === 'percentage') {
      totalDiscount = round2((grandSubtotal * coupon.discount_value) / 100);
      if (coupon.max_discount !== null && totalDiscount > coupon.max_discount) {
        totalDiscount = round2(coupon.max_discount);
      }
    } else {
      totalDiscount = round2(coupon.discount_value);
    }

    if (totalDiscount > grandSubtotal) {
      totalDiscount = grandSubtotal;
    }
    appliedCouponCode = coupon.code;
  }


  const globalFreeMin = Number(settings.free_delivery_global_min) || 0;
  const taxRate = Math.max(0, Number(settings.tax_rate) || 0);

  let remainingDiscount = totalDiscount;
  const calculatedGroups: CalculatedShopOrder[] = [];

  rawGroups.forEach((group, idx) => {
    const requestedLocId = params.shopLocations?.[String(group.shopId)];

    let resolvedLoc: CalculatedShopOrder['location'] | null = null;

    if (requestedLocId) {
      const loc = snapshot.serviceLocations.find((location) =>
        Number(location.id) === Number(requestedLocId) &&
        Number(location.shop_id) === group.shopId &&
        Number(location.is_active) === 1
      );
      if (!loc) {
        throw new OrderCalcError(
          `Selected delivery location is not available for "${group.shopName}".`,
          400
        );
      }
      resolvedLoc = {
        id: loc.id,
        legacyZoneId: null,
        name: `${loc.country} · ${loc.region_city}`,
        shippingFee: round2(Number(loc.shipping_fee) || 0),
        minOrderAmount: round2(Number(loc.min_order_amount) || 0),
        freeShippingMin:
          loc.free_shipping_min !== null && loc.free_shipping_min !== undefined
            ? Number(loc.free_shipping_min)
            : null,
        estimatedDelivery: loc.estimated_delivery || '1-3 business days',
      };
    } else if (group.isOfficial && params.zoneId) {
      const zone = snapshot.legacyZone && Number(snapshot.legacyZone.id) === Number(params.zoneId)
        ? snapshot.legacyZone
        : null;
      if (!zone || zone.is_active !== 1) {
        throw new OrderCalcError('Selected delivery area is unavailable.', 400);
      }
      resolvedLoc = {
        id: null,
        legacyZoneId: zone.id,
        name: zone.name,
        shippingFee: round2(Number(zone.delivery_charge) || 0),
        minOrderAmount: round2(Number(zone.min_order_amount) || 0),
        freeShippingMin:
          zone.free_delivery_min !== null && zone.free_delivery_min !== undefined
            ? Number(zone.free_delivery_min)
            : null,
        estimatedDelivery: 'Same day – 24 hrs',
      };
    } else {
      throw new OrderCalcError(
        `Please select a delivery location for "${group.shopName}".`,
        400
      );
    }

    const effectiveMinOrder = Math.max(group.shopMinOrder, resolvedLoc.minOrderAmount);
    if (effectiveMinOrder > 0 && group.subtotal < effectiveMinOrder) {
      throw new OrderCalcError(
        `Minimum order for ${group.shopName} (${resolvedLoc.name}) is ${formatServerCurrency(effectiveMinOrder, settings)}.`,
        400
      );
    }

    // Proportional discount per shop
    let shopDiscount = 0;
    if (totalDiscount > 0 && grandSubtotal > 0) {
      if (idx === rawGroups.length - 1) {
        shopDiscount = Math.min(group.subtotal, round2(remainingDiscount));
      } else {
        shopDiscount = Math.min(
          group.subtotal,
          round2((totalDiscount * group.subtotal) / grandSubtotal)
        );
        remainingDiscount = round2(remainingDiscount - shopDiscount);
      }
    }

    // Shipping fee
    const effectiveFreeMin = resolvedLoc.freeShippingMin ?? group.shopFreeDeliveryMin;
    const qualifiesShopOrLocFree =
      effectiveFreeMin !== null && group.subtotal >= effectiveFreeMin;
    const qualifiesGlobalFree =
      group.isOfficial && globalFreeMin > 0 && group.subtotal >= globalFreeMin;
    const deliveryCharge =
      qualifiesShopOrLocFree || qualifiesGlobalFree ? 0 : resolvedLoc.shippingFee;

    // Shop handling + item extra fees + custom shop_fees
    const feeBreakdown: Array<{label: string; amount: number}> = [];
    let serviceFee = 0;

    if (group.handlingFee > 0) {
      serviceFee = round2(serviceFee + group.handlingFee);
      feeBreakdown.push({label: group.handlingFeeLabel, amount: group.handlingFee});
    }
    if (group.itemExtraTotal > 0) {
      serviceFee = round2(serviceFee + group.itemExtraTotal);
      feeBreakdown.push({label: 'Product handling fees', amount: group.itemExtraTotal});
    }

    const activeCustomFees = snapshot.shopFees.filter((fee) =>
      Number(fee.shop_id) === group.shopId && Number(fee.is_active) === 1
    ).sort((a, b) => Number(a.id) - Number(b.id));
    for (const f of activeCustomFees) {
      const feeVal =
        f.fee_type === 'percentage'
          ? round2((group.subtotal * f.amount) / 100)
          : round2(f.amount);
      if (feeVal > 0) {
        serviceFee = round2(serviceFee + feeVal);
        feeBreakdown.push({label: f.name, amount: feeVal});
      }
    }

    const taxableBase = Math.max(0, round2(group.subtotal - shopDiscount));
    const taxAmount = taxRate > 0 ? round2((taxableBase * taxRate) / 100) : 0;
    const totalAmount = round2(taxableBase + taxAmount + serviceFee + deliveryCharge);

    const platformCommission = group.isOfficial
      ? 0
      : round2((taxableBase * group.commissionRate) / 100);
    const sellerNetAmount = round2(Math.max(0, totalAmount - platformCommission));

    calculatedGroups.push({
      shopId: group.shopId,
      shopName: group.shopName,
      shopSlug: group.shopSlug,
      isOfficial: group.isOfficial,
      commissionRate: group.commissionRate,
      items: group.lines,
      location: resolvedLoc,
      subtotal: group.subtotal,
      discountAmount: shopDiscount,
      couponCode: appliedCouponCode,
      serviceFee,
      serviceFeeBreakdown: feeBreakdown,
      taxAmount,
      deliveryCharge,
      totalAmount,
      platformCommission,
      sellerNetAmount,
    });
  });

  const grandDiscountAmount = round2(
    calculatedGroups.reduce((s, g) => s + g.discountAmount, 0)
  );
  const grandServiceFee = round2(
    calculatedGroups.reduce((s, g) => s + g.serviceFee, 0)
  );
  const grandDeliveryCharge = round2(
    calculatedGroups.reduce((s, g) => s + g.deliveryCharge, 0)
  );
  const grandTaxAmount = round2(
    calculatedGroups.reduce((s, g) => s + g.taxAmount, 0)
  );
  const grandTotalAmount = round2(
    calculatedGroups.reduce((s, g) => s + g.totalAmount, 0)
  );
  const maximumOrderTotal = Math.max(1, Number(settings.order_maximum_total) || 1000000);
  if (grandTotalAmount > maximumOrderTotal) {
    throw new OrderCalcError(`The maximum order total is ${formatServerCurrency(maximumOrderTotal, settings)}.`, 400);
  }

  return {
    groups: calculatedGroups,
    couponCode: appliedCouponCode,
    grandSubtotal,
    grandDiscountAmount,
    grandServiceFee,
    grandDeliveryCharge,
    grandTaxAmount,
    grandTotalAmount,
  };
}

