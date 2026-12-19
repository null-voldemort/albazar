import db from '../db/database.ts';

interface CouponOrderIdentity {
  id: number;
  batch_number: string;
  coupon_code: string;
}

/**
 * Release the single coupon use associated with a checkout only after every
 * order in that checkout has been cancelled. Safe to call from any cancellation
 * flow; the state transition makes repeated calls idempotent.
 */
export function releaseCouponRedemptionForOrder(orderId: number): void {
  const order = db.prepare(
    'SELECT id, batch_number, coupon_code FROM orders WHERE id = ?'
  ).get(orderId) as CouponOrderIdentity | undefined;
  if (!order?.coupon_code) return;

  if (order.batch_number) {
    const remaining = db.prepare(
      `SELECT 1 FROM orders
       WHERE batch_number = ? AND status <> 'cancelled'
       LIMIT 1`
    ).get(order.batch_number);
    if (remaining) return;
  }

  const redemptionKey = order.batch_number
    ? `batch:${order.batch_number}`
    : `order:${order.id}`;
  const redemption = db.prepare(
    `SELECT coupon_id FROM coupon_redemptions
     WHERE redemption_key = ? AND status = 'active'`
  ).get(redemptionKey) as {coupon_id: number} | undefined;
  if (!redemption) return;

  const changed = db.prepare(
    `UPDATE coupon_redemptions
     SET status = 'released', released_at = datetime('now')
     WHERE redemption_key = ? AND status = 'active'`
  ).run(redemptionKey);
  if (changed.changes > 0) {
    db.prepare('UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE id = ?')
      .run(redemption.coupon_id);
  }
}

/** Restore a released checkout redemption when an order is reopened. */
export function restoreCouponRedemptionForOrder(orderId: number): void {
  const order = db.prepare(
    'SELECT id, batch_number, coupon_code FROM orders WHERE id = ?'
  ).get(orderId) as CouponOrderIdentity | undefined;
  if (!order?.coupon_code) return;

  const redemptionKey = order.batch_number
    ? `batch:${order.batch_number}`
    : `order:${order.id}`;
  const redemption = db.prepare(
    `SELECT coupon_id FROM coupon_redemptions
     WHERE redemption_key = ? AND status = 'released'`
  ).get(redemptionKey) as {coupon_id: number} | undefined;
  if (!redemption) return;

  const changed = db.prepare(
    `UPDATE coupon_redemptions
     SET status = 'active', released_at = NULL
     WHERE redemption_key = ? AND status = 'released'`
  ).run(redemptionKey);
  if (changed.changes > 0) {
    db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?')
      .run(redemption.coupon_id);
  }
}
