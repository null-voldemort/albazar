import crypto from 'node:crypto';
import {CheckoutRepositoryError} from '../../repositories/checkoutRepository.ts';
import type {
  CheckoutBatchPayload,
  CheckoutBatchResult,
  CheckoutOrderInput,
  CheckoutPricingQuery,
  CheckoutRepository,
  CheckoutSummaryBuilder,
} from '../../repositories/checkoutRepository.ts';
import type {CheckoutPricingSnapshot} from '../../utils/orderCalc.ts';

type SqliteStatement = {
  all(...parameters: any[]): unknown[];
  get(...parameters: any[]): unknown;
  run(...parameters: any[]): {changes: number; lastInsertRowid: number | bigint};
};
type SqliteTransaction<T> = (() => T) & {immediate: () => T};
interface SqliteDatabase {
  prepare(sql: string): SqliteStatement;
  transaction<T>(callback: () => T): SqliteTransaction<T>;
}

function generateOrderNumber(prefix: string): string {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  const cleanPrefix = (prefix || 'ALB').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  return `${cleanPrefix}-${yy}${mm}${dd}-${rand}`;
}

function makePaymentIntentNumber(): string {
  return `PAY-${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function settingsMap(database: SqliteDatabase): Record<string, string> {
  const rows = database.prepare('SELECT key, value FROM settings').all() as Array<{key: string; value: string}>;
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

function placeholders(count: number): string {
  return Array.from({length: count}, () => '?').join(', ');
}

/**
 * SQLite checkout adapter. Read snapshot, idempotency, inventory, coupon usage,
 * order rows, payment intent and cart clearing share one IMMEDIATE transaction.
 * The pricing callback is pure and receives only a database-neutral snapshot.
 */
export class SqliteCheckoutRepository implements CheckoutRepository {
  constructor(private readonly database: SqliteDatabase) {}

  async loadPricingSnapshot(query: CheckoutPricingQuery): Promise<CheckoutPricingSnapshot> {
    return this.readPricingSnapshot(query);
  }

  async createOrderBatch(
    input: CheckoutOrderInput,
    buildSummary: CheckoutSummaryBuilder
  ): Promise<CheckoutBatchResult> {
    const transaction = this.database.transaction((): CheckoutBatchResult => {
      this.database.prepare("DELETE FROM idempotency_keys WHERE expires_at < datetime('now')").run();

      const currentSettings = settingsMap(this.database);
      if (input.idempotencyKey) {
        const previous = this.database.prepare(
          `SELECT request_hash, response_json FROM idempotency_keys
           WHERE scope = ? AND request_key = ?`
        ).get(input.idempotencyScope, input.idempotencyKey) as
          | {request_hash: string; response_json: string}
          | undefined;
        if (previous) {
          if (previous.request_hash !== input.requestHash) {
            throw new CheckoutRepositoryError('This idempotency key was already used for a different order request.', 409);
          }
          const payload = JSON.parse(previous.response_json) as CheckoutBatchPayload;
          return {replayed: true, payload, orderIds: [], settings: currentSettings};
        }
      }

      const snapshot = this.readPricingSnapshot(input);
      const summary = buildSummary(snapshot);
      const settings = snapshot.settings;
      const userId = input.userId;
      const isGuest = userId ? 0 : 1;
      const deliverySlot = settings.delivery_slots_enabled === 'true' ? input.deliveryTimeSlot : '';
      const paymentMethod = input.paymentMethod === 'bank_transfer' ? 'Bank Transfer' : 'Cash on Delivery';

      const deductStock = this.database.prepare(
        `UPDATE products
         SET stock_quantity = stock_quantity - ?, sales_count = sales_count + ?, updated_at = datetime('now')
         WHERE id = ? AND is_active = 1 AND stock_quantity >= ?`
      );
      const incrementSales = this.database.prepare(
        `UPDATE products SET sales_count = sales_count + ?, updated_at = datetime('now')
         WHERE id = ? AND is_active = 1`
      );

      for (const group of summary.groups) {
        for (const line of group.items) {
          const update = settings.stock_tracking_enabled !== 'false'
            ? deductStock.run(line.quantity, line.quantity, line.productId, line.quantity)
            : incrementSales.run(line.quantity, line.productId);
          if (update.changes === 0) {
            throw new CheckoutRepositoryError(settings.stock_tracking_enabled !== 'false'
              ? `Insufficient stock for "${line.productName}". Please refresh your cart.`
              : 'A product in your cart is no longer available.', 409);
          }
        }
      }

      if (summary.couponCode) {
        const couponUpdate = this.database.prepare(
          `UPDATE coupons SET used_count = used_count + 1
           WHERE UPPER(code) = ? AND is_active = 1
             AND (usage_limit IS NULL OR used_count < usage_limit)`
        ).run(summary.couponCode);
        if (couponUpdate.changes === 0) {
          throw new CheckoutRepositoryError('Coupon could not be applied.', 400);
        }
      }

      const batchNumber = summary.groups.length > 1
        ? `BATCH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
        : '';
      const orderInsert = this.database.prepare(
        `INSERT INTO orders (
          order_number, batch_number, shop_id, shop_name, service_location_id,
          user_id, is_guest, customer_name, customer_phone, customer_email,
          delivery_zone_id, delivery_zone_name, delivery_address, delivery_time_slot, order_note,
          payment_method, cash_collected, status,
          subtotal, discount_amount, coupon_code, service_fee, tax_amount,
          delivery_charge, total_amount, platform_commission, seller_net_amount
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const itemInsert = this.database.prepare(
        `INSERT INTO order_items (
          order_id, shop_id, product_id, product_name, product_sku, product_unit,
          unit_price, item_extra_fee, quantity, line_total
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const historyInsert = this.database.prepare(
        `INSERT INTO order_status_history (order_id, status, note, changed_by)
         VALUES (?, 'pending', ?, ?)`
      );
      const paymentIntentInsert = this.database.prepare(
        `INSERT INTO payment_intents
          (intent_number, order_id, user_id, method_code, provider_code, amount_minor, currency_code)
         VALUES (?, ?, ?, 'bank_transfer', 'manual', ?, ?)`
      );
      const paymentEventInsert = this.database.prepare(
        `INSERT INTO payment_intent_events
          (payment_intent_id, event_type, actor_type, actor_user_id, note)
         VALUES (?, 'created', 'system', NULL, 'Bank transfer payment request created with the order.')`
      );

      const createdOrders: CheckoutBatchPayload['orders'] = [];
      const createdOrderIds: number[] = [];
      for (const group of summary.groups) {
        let orderNumber = generateOrderNumber(settings.order_prefix || 'ALB');
        while (this.database.prepare('SELECT id FROM orders WHERE order_number = ?').get(orderNumber)) {
          orderNumber = generateOrderNumber(settings.order_prefix || 'ALB');
        }

        const inserted = orderInsert.run(
          orderNumber, batchNumber, group.shopId, group.shopName, group.location.id,
          userId, isGuest, input.customerName, input.customerPhone, input.customerEmail,
          group.location.legacyZoneId, group.location.name, input.deliveryAddress,
          deliverySlot, input.orderNote, paymentMethod,
          group.subtotal, group.discountAmount, group.couponCode, group.serviceFee,
          group.taxAmount, group.deliveryCharge, group.totalAmount,
          group.platformCommission, group.sellerNetAmount
        );
        const orderId = Number(inserted.lastInsertRowid);
        createdOrderIds.push(orderId);

        for (const line of group.items) {
          itemInsert.run(
            orderId, group.shopId, line.productId, line.productName, line.productSku,
            line.productUnit, line.unitPrice, line.lineExtraFee, line.quantity, line.lineTotal
          );
        }

        if (input.paymentMethod === 'bank_transfer') {
          const stored = this.database.prepare(
            `SELECT total_amount, total_amount_minor, currency_code, user_id, payment_method
             FROM orders WHERE id = ?`
          ).get(orderId) as {
            total_amount: number; total_amount_minor: number; currency_code: string;
            user_id: number | null; payment_method: string;
          } | undefined;
          if (!stored || stored.payment_method !== 'Bank Transfer' || stored.user_id !== userId) {
            throw new Error('Bank-transfer order identity could not be verified.');
          }
          const amountMinor = Number(stored.total_amount_minor);
          const currencyCode = String(stored.currency_code || 'BDT').toUpperCase();
          if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || !/^[A-Z]{3}$/.test(currencyCode)) {
            throw new Error('Invalid bank-transfer order amount or currency.');
          }
          const payment = paymentIntentInsert.run(
            makePaymentIntentNumber(), orderId, userId, amountMinor, currencyCode
          );
          paymentEventInsert.run(Number(payment.lastInsertRowid));
        }

        historyInsert.run(
          orderId,
          `Order placed with ${group.shopName} (${paymentMethod})`,
          userId ? input.customerName : 'Guest Customer'
        );
        createdOrders.push({
          orderNumber, batchNumber, shopId: group.shopId, shopName: group.shopName,
          shopSlug: group.shopSlug, status: 'pending', paymentMethod,
          customerName: input.customerName, customerPhone: input.customerPhone,
          deliveryZoneName: group.location.name, deliveryAddress: input.deliveryAddress,
          deliveryTimeSlot: deliverySlot, subtotal: group.subtotal,
          discountAmount: group.discountAmount, serviceFee: group.serviceFee,
          taxAmount: group.taxAmount, deliveryCharge: group.deliveryCharge,
          totalAmount: group.totalAmount, items: group.items,
        });
      }

      if (summary.couponCode && createdOrderIds.length) {
        const coupon = this.database.prepare(
          'SELECT id, code FROM coupons WHERE UPPER(code) = ?'
        ).get(summary.couponCode) as {id: number; code: string} | undefined;
        if (!coupon) throw new CheckoutRepositoryError('Coupon could not be applied.', 400);
        const redemptionKey = batchNumber
          ? `batch:${batchNumber}`
          : `order:${createdOrderIds[0]}`;
        this.database.prepare(
          `INSERT INTO coupon_redemptions (redemption_key, coupon_id, coupon_code)
           VALUES (?, ?, ?)`
        ).run(redemptionKey, coupon.id, coupon.code);
      }

      if (userId) {
        this.database.prepare('DELETE FROM cart_items WHERE user_id = ?').run(userId);
        this.database.prepare("UPDATE users SET last_active_at = datetime('now') WHERE id = ?").run(userId);
      }

      const payload: CheckoutBatchPayload = {
        order: createdOrders[0],
        orders: createdOrders,
        batchNumber,
      };
      if (input.idempotencyKey) {
        this.database.prepare(
          `INSERT INTO idempotency_keys
            (scope, request_key, request_hash, response_json, http_status, expires_at)
           VALUES (?, ?, ?, ?, 201, datetime('now', '+30 days'))`
        ).run(input.idempotencyScope, input.idempotencyKey, input.requestHash, JSON.stringify(payload));
      }
      return {replayed: false, payload, orderIds: createdOrderIds, settings};
    });

    return transaction.immediate();
  }

  private readPricingSnapshot(query: CheckoutPricingQuery): CheckoutPricingSnapshot {
    const productIds = [...new Set(query.items.map((item) => Number(item.productId)).filter(Number.isSafeInteger))];
    const settings = settingsMap(this.database);
    const products = productIds.length
      ? this.database.prepare(
          `SELECT p.id, p.shop_id, p.name, p.sku, p.unit, p.price, p.discount_price,
                  COALESCE(p.extra_fee, 0) AS extra_fee, p.stock_quantity, p.is_active,
                  s.id AS s_id, s.name AS shop_name, s.slug AS shop_slug, s.is_official,
                  s.status AS shop_status, s.commission_rate, s.handling_fee,
                  s.handling_fee_label, s.min_order_amount AS shop_min_order,
                  s.free_delivery_min AS shop_free_delivery_min,
                  sel.status AS seller_status, sel.is_blocked AS seller_blocked
           FROM products p
           LEFT JOIN shops s ON s.id = p.shop_id
           LEFT JOIN sellers sel ON sel.id = s.seller_id
           WHERE p.id IN (${placeholders(productIds.length)})`
        ).all(...productIds) as CheckoutPricingSnapshot['products']
      : [];

    const coupon = query.couponCode?.trim()
      ? this.database.prepare('SELECT * FROM coupons WHERE UPPER(code) = ?').get(query.couponCode.trim().toUpperCase()) as CheckoutPricingSnapshot['coupon']
      : null;
    const locationIds = [...new Set(Object.values(query.shopLocations || {}).map(Number).filter(Number.isSafeInteger))];
    const serviceLocations = locationIds.length
      ? this.database.prepare(
          `SELECT id, shop_id, country, region_city, shipping_fee, min_order_amount,
                  free_shipping_min, estimated_delivery, is_active
           FROM shop_service_locations WHERE id IN (${placeholders(locationIds.length)})`
        ).all(...locationIds) as CheckoutPricingSnapshot['serviceLocations']
      : [];
    const shopIds = [...new Set(products.map((product) => Number(product.s_id)).filter(Number.isSafeInteger))];
    const shopFees = shopIds.length
      ? this.database.prepare(
          `SELECT id, shop_id, name, fee_type, amount, is_active
           FROM shop_fees WHERE shop_id IN (${placeholders(shopIds.length)}) AND is_active = 1
           ORDER BY shop_id ASC, id ASC`
        ).all(...shopIds) as CheckoutPricingSnapshot['shopFees']
      : [];
    const legacyZone = query.zoneId
      ? this.database.prepare(
          `SELECT id, name, delivery_charge, min_order_amount, free_delivery_min, is_active
           FROM delivery_zones WHERE id = ?`
        ).get(query.zoneId) as CheckoutPricingSnapshot['legacyZone']
      : null;

    return {settings, products, coupon: coupon || null, serviceLocations, shopFees, legacyZone: legacyZone || null};
  }
}
