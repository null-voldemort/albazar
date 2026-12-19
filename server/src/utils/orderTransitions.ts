import {HttpError} from '../middleware/errorHandler.ts';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'packed'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'returned';

export type OrderStatusEffect = 'none' | 'cancel' | 'reactivate' | 'return';

/**
 * Resolve inventory and accounting side effects for a valid order transition.
 * The server enforces the same fulfillment workflow exposed in the seller and
 * administrator portals. Returned stock is never automatically restocked or made sellable; it
 * requires a separate inspection/restock decision.
 */
export function getOrderStatusEffect(from: OrderStatus, to: OrderStatus): OrderStatusEffect {
  if (from === to) return 'none';

  if (from === 'returned') {
    throw new HttpError('A returned order is final and cannot be reopened.', 409);
  }

  if (from === 'delivered') {
    if (to === 'returned') return 'return';
    throw new HttpError('A delivered order can only transition to returned.', 409);
  }

  if (to === 'returned') {
    throw new HttpError('Only delivered orders can be marked as returned.', 409);
  }

  if (from === 'out_for_delivery') {
    if (to === 'delivered') return 'none';
    if (to === 'cancelled') {
      throw new HttpError('An order already dispatched cannot be cancelled. Process it as a return after delivery.', 409);
    }
    throw new HttpError('An order out for delivery can only be marked as delivered.', 409);
  }

  if (to === 'cancelled') return 'cancel';

  if (from === 'cancelled') {
    if (to === 'pending' || to === 'confirmed') return 'reactivate';
    throw new HttpError('A cancelled order can only be reopened as pending or confirmed.', 409);
  }

  const allowedNext: Record<'pending' | 'confirmed' | 'packed', OrderStatus[]> = {
    pending: ['confirmed'],
    confirmed: ['packed'],
    packed: ['out_for_delivery'],
  };
  const expected = allowedNext[from as keyof typeof allowedNext];
  if (expected?.includes(to)) return 'none';

  throw new HttpError(
    expected
      ? `An order in ${from.replaceAll('_', ' ')} status can only move to ${expected[0].replaceAll('_', ' ')} or be cancelled.`
      : 'Invalid order status transition.',
    409,
  );
}
