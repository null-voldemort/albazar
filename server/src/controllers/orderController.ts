import crypto from 'crypto';
import type {Request, Response} from 'express';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {calculateMarketplaceOrder} from '../utils/orderCalc.ts';
import {checkoutRepository} from '../repositories/index.ts';
import {enqueueNotification, notificationPreferenceAllows} from '../services/notifications.ts';
import {normalizeMarketplacePhone} from '../utils/phone.ts';
import {recordOrderRiskSignals} from '../services/risk.ts';

const shopLocationsSchema = z.record(z.string(), z.number().int().positive())
  .refine((locations) => Object.keys(locations).length <= 100, 'Too many shop delivery selections were supplied.')
  .optional();

const previewSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        quantity: z.number().int().positive().max(999),
      })
    )
    .min(1, 'Your cart is empty.')
    .max(100, 'An order can contain at most 100 item rows.'),
  zoneId: z.number().int().positive().optional(),
  shopLocations: shopLocationsSchema,
  couponCode: z.string().trim().optional(),
});

const placeOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        quantity: z.number().int().positive().max(999),
      })
    )
    .min(1, 'Your cart is empty.')
    .max(100, 'An order can contain at most 100 item rows.'),
  zoneId: z.number().int().positive().optional(),
  shopLocations: shopLocationsSchema,
  customerName: z.string().trim().min(2, 'Full name is required.').max(100),
  customerPhone: z.string().trim().min(6, 'Valid contact phone number is required.').max(25),
  customerEmail: z
    .string()
    .trim()
    .email('Invalid email address.')
    .optional()
    .or(z.literal('')),
  deliveryAddress: z
    .string()
    .trim()
    .min(5, 'Full delivery address is required.')
    .max(500),
  deliveryTimeSlot: z.string().trim().max(100).optional().default(''),
  orderNote: z.string().trim().max(500).optional().default(''),
  couponCode: z.string().trim().optional(),
  paymentMethod: z.enum(['cash_on_delivery','bank_transfer']).optional().default('cash_on_delivery'),
});

export async function previewOrder(req: Request, res: Response): Promise<void> {
  const parsed = previewSchema.parse(req.body);
  const snapshot = await checkoutRepository.loadPricingSnapshot({
    items: parsed.items,
    zoneId: parsed.zoneId,
    shopLocations: parsed.shopLocations,
    couponCode: parsed.couponCode,
  });
  const summary = calculateMarketplaceOrder({
    items: parsed.items,
    zoneId: parsed.zoneId,
    shopLocations: parsed.shopLocations,
    couponCode: parsed.couponCode,
  }, snapshot);

  // Return both multi-shop groups and flat backwards-compatible totals.
  res.json({
    ...summary,
    subtotal: summary.grandSubtotal,
    discountAmount: summary.grandDiscountAmount,
    serviceFee: summary.grandServiceFee,
    taxAmount: summary.grandTaxAmount,
    deliveryCharge: summary.grandDeliveryCharge,
    totalAmount: summary.grandTotalAmount,
  });
}

export async function placeOrder(req: Request, res: Response): Promise<void> {
  const parsed = placeOrderSchema.parse(req.body);
  const normalizedPhone = normalizeMarketplacePhone(parsed.customerPhone);
  if (!normalizedPhone) {
    throw new HttpError(
      'Please enter a valid mobile or phone number (e.g. 01712345678 or +447911123456).',
      400
    );
  }

  const userId = req.customerUser ? req.customerUser.id : null;
  const suppliedIdempotencyKey = String(req.get('Idempotency-Key') || '').trim();
  if (suppliedIdempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(suppliedIdempotencyKey)) {
    throw new HttpError('Idempotency-Key must contain 16–128 safe characters.', 400);
  }
  const idempotencyScope = userId ? `customer:${userId}` : `guest:${normalizedPhone}`;
  const requestHash = crypto.createHash('sha256').update(JSON.stringify({userId, parsed})).digest('hex');

  const result = await checkoutRepository.createOrderBatch({
    items: parsed.items,
    zoneId: parsed.zoneId,
    shopLocations: parsed.shopLocations,
    couponCode: parsed.couponCode,
    customerName: parsed.customerName,
    customerPhone: normalizedPhone,
    customerEmail: parsed.customerEmail || '',
    deliveryAddress: parsed.deliveryAddress,
    deliveryTimeSlot: parsed.deliveryTimeSlot || '',
    orderNote: parsed.orderNote || '',
    paymentMethod: parsed.paymentMethod,
    userId,
    idempotencyScope,
    idempotencyKey: suppliedIdempotencyKey || null,
    requestHash,
  }, (snapshot) => {
    const settings = snapshot.settings;
    if (settings.accepting_orders === 'false') {
      throw new HttpError(settings.closed_message || 'The store is temporarily not accepting new orders.', 503);
    }
    if (parsed.paymentMethod === 'cash_on_delivery' && settings.cod_enabled === 'false') {
      throw new HttpError('Cash on Delivery is temporarily unavailable. Please contact the store.', 503);
    }
    if (parsed.paymentMethod === 'bank_transfer') {
      if (settings.bank_transfer_enabled !== 'true') {
        throw new HttpError('Bank transfer payment is currently unavailable.', 503);
      }
      if (!userId) throw new HttpError('Sign in is required for bank transfer orders.', 401);
    }
    if (!userId && settings.guest_checkout_enabled === 'false') {
      throw new HttpError('Please sign in before placing an order.', 401);
    }
    return calculateMarketplaceOrder({
      items: parsed.items,
      zoneId: parsed.zoneId,
      shopLocations: parsed.shopLocations,
      couponCode: parsed.couponCode,
    }, snapshot);
  });

  if (!result.replayed) {
    for (let index = 0; index < (result.payload.orders || []).length; index += 1) {
      const created = result.payload.orders[index];
      const orderId = result.orderIds[index];
      try {
        if (orderId) recordOrderRiskSignals(orderId);
      } catch {
        // Risk telemetry must never interrupt a successfully committed checkout.
      }
      try {
        if (notificationPreferenceAllows(userId, 'order_updates', 'sms')) enqueueNotification({channel: 'sms', recipient: normalizedPhone,
          message: `Al Bazar order ${created.orderNumber} has been received. Total: ${created.totalAmount} ${result.settings.currency_code || 'BDT'}.`,
          templateCode: 'order_received', idempotencyKey: `order-received:sms:${created.orderNumber}`, preference: {userId, purpose: 'order_updates'}});
        if (parsed.customerEmail && notificationPreferenceAllows(userId, 'order_updates', 'email')) enqueueNotification({channel: 'email', recipient: parsed.customerEmail,
          subject: `Order received: ${created.orderNumber}`,
          message: `Your Al Bazar order ${created.orderNumber} has been received. Total: ${created.totalAmount} ${result.settings.currency_code || 'BDT'}.`,
          templateCode: 'order_received', idempotencyKey: `order-received:email:${created.orderNumber}`, preference: {userId, purpose: 'order_updates'}});
      } catch {
        // Notification enqueue failures must not roll back a committed order.
      }
    }
  }
  res.status(result.replayed ? 200 : 201).json(result.payload);
}

const trackSchema = z.object({
  orderNumber: z.string().trim().min(3, 'Order number is required.'),
  phone: z.string().trim().min(6, 'Phone number is required.'),
});

export function trackOrder(req: Request, res: Response): void {
  const parsed = trackSchema.parse({
    orderNumber: req.query.orderNumber,
    phone: req.query.phone,
  });

  const normalizedPhone = normalizeMarketplacePhone(parsed.phone);
  if (!normalizedPhone) {
    throw new HttpError(
      'No order matched that order number and phone number.',
      404
    );
  }

  const order = db
    .prepare(
      `SELECT id, order_number, batch_number, shop_id, shop_name, is_guest,
              customer_name, customer_phone, delivery_zone_name, delivery_address,
              delivery_time_slot, order_note, payment_method, cash_collected, status,
              subtotal, discount_amount, coupon_code, service_fee, tax_amount,
              delivery_charge, total_amount, created_at, updated_at
       FROM orders
       WHERE UPPER(order_number) = UPPER(?)
         AND customer_phone = ?`
    )
    .get(parsed.orderNumber, normalizedPhone) as any;

  if (!order) {
    throw new HttpError(
      'No order matched that order number and phone number.',
      404
    );
  }

  const items = db
    .prepare(
      `SELECT product_id, product_name, product_sku, product_unit, unit_price, item_extra_fee, quantity, line_total
       FROM order_items WHERE order_id = ?`
    )
    .all(order.id);

  const history = db
    .prepare(
      `SELECT status, note, created_at
       FROM order_status_history
       WHERE order_id = ?
       ORDER BY id ASC`
    )
    .all(order.id);

  res.json({order: {...order, items, history}});
}
