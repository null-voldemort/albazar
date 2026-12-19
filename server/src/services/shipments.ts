import db from '../db/database.ts';

type ShipmentStatus = 'label_created' | 'picked_up' | 'in_transit' | 'out_for_delivery' | 'delivered' | 'delivery_failed' | 'returned_to_sender' | 'cancelled';

const transitions: Record<ShipmentStatus, ShipmentStatus[]> = {
  label_created: ['picked_up', 'cancelled'],
  picked_up: ['in_transit', 'delivery_failed', 'returned_to_sender'],
  in_transit: ['out_for_delivery', 'delivery_failed', 'returned_to_sender'],
  out_for_delivery: ['delivered', 'delivery_failed', 'returned_to_sender'],
  delivery_failed: ['out_for_delivery', 'in_transit', 'returned_to_sender'],
  delivered: [],
  returned_to_sender: [],
  cancelled: [],
};

export function isShipmentStatus(value: string): value is ShipmentStatus {
  return Object.prototype.hasOwnProperty.call(transitions, value);
}

export function assertShipmentTransition(from: ShipmentStatus, to: ShipmentStatus): void {
  if (from === to) return;
  if (!transitions[from].includes(to)) {
    throw new Error(`Shipment cannot move from ${from.replaceAll('_', ' ')} to ${to.replaceAll('_', ' ')}.`);
  }
}

export function getCustomerShipment(orderId: number): unknown | null {
  const shipment = db.prepare(
    `SELECT id, carrier_name, service_name, tracking_number, tracking_url, status,
            estimated_delivery_at, created_at, updated_at
     FROM order_shipments WHERE order_id = ?`
  ).get(orderId) as {id: number} | undefined;
  if (!shipment) return null;
  const events = db.prepare(
    `SELECT id, status, note, occurred_at FROM shipment_events
     WHERE shipment_id = ? ORDER BY occurred_at ASC, id ASC`
  ).all(shipment.id);
  return {...shipment, events};
}
