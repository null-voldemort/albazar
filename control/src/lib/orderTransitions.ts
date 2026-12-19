import type {OrderStatus} from '../types';

const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered'],
  delivered: ['returned'],
  cancelled: ['pending', 'confirmed'],
  returned: [],
};

/** Keep seller/admin controls aligned with the server's order lifecycle. */
export function canTransitionOrderStatus(current: OrderStatus, next: OrderStatus, paymentMethod?: string): boolean {
  if (current === 'cancelled' && (next === 'pending' || next === 'confirmed') && paymentMethod === 'Bank Transfer') return false;
  return current === next || ALLOWED_ORDER_TRANSITIONS[current].includes(next);
}
