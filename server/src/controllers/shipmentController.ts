import crypto from 'crypto';
import type {Request, Response} from 'express';
import {config} from '../config.ts';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {parsePositiveIntId} from '../utils/crypto.ts';
import {assertShipmentTransition, getCustomerShipment, isShipmentStatus} from '../services/shipments.ts';
import {enqueueNotification, notificationPreferenceAllows} from '../services/notifications.ts';

function assertShipmentTrackingEnabled(): void {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'shipment_tracking_enabled'").get() as {value: string} | undefined;
  if (row && row.value !== 'true') throw new HttpError('Manual shipment tracking is disabled in administrative settings.', 409);
}

const shipmentSchema = z.object({
  carrier_name: z.string().trim().min(2).max(100),
  service_name: z.string().trim().max(100).optional().default(''),
  tracking_number: z.string().trim().max(120).optional().default(''),
  tracking_url: z.string().trim().max(500).optional().default(''),
  estimated_delivery_at: z.string().datetime({offset: true}).optional().nullable(),
  shipping_cost_minor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional().default(0),
  admin_note: z.string().trim().max(500).optional().default(''),
}).superRefine((value, ctx) => {
  if (value.tracking_url) {
    try {
      const url = new URL(value.tracking_url);
      if (url.protocol !== 'https:') throw new Error('scheme');
    } catch {
      ctx.addIssue({code: 'custom', path: ['tracking_url'], message: 'Tracking URL must be a valid HTTPS URL.'});
    }
  }
  if (value.tracking_number && !value.carrier_name) {
    ctx.addIssue({code: 'custom', path: ['carrier_name'], message: 'Carrier name is required when a tracking number is provided.'});
  }
});

export function listAdminShipments(req: Request, res: Response): void {
  const pageRaw = req.query.page === undefined ? 1 : Number(req.query.page);
  const limitRaw = req.query.limit === undefined ? 25 : Number(req.query.limit);
  if (!Number.isSafeInteger(pageRaw) || pageRaw < 1 || pageRaw > 100000) throw new HttpError('page must be an integer from 1 to 100000.', 400);
  if (!Number.isSafeInteger(limitRaw) || limitRaw < 1 || limitRaw > 100) throw new HttpError('limit must be an integer from 1 to 100.', 400);
  const page = pageRaw;
  const limit = limitRaw;
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  if (status !== 'all' && !isShipmentStatus(status)) throw new HttpError('Invalid shipment status filter.', 400);
  const where = status === 'all' ? '' : 'WHERE s.status = ?';
  const params = status === 'all' ? [] : [status];
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM order_shipments s ${where}`).get(...params) as {c: number}).c;
  const items = db.prepare(
    `SELECT s.id, s.order_id, s.carrier_name, s.service_name, s.tracking_number, s.tracking_url,
            s.status, s.estimated_delivery_at, s.shipping_cost_minor, s.admin_note, s.created_at, s.updated_at,
            o.order_number, o.customer_name, o.customer_phone, o.status AS order_status,
            o.delivery_zone_name, o.delivery_address
     FROM order_shipments s JOIN orders o ON o.id = s.order_id ${where}
     ORDER BY s.updated_at DESC, s.id DESC LIMIT ? OFFSET ?`
  ).all(...params, limit, (page - 1) * limit);
  res.json({items, pagination: {page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit))}});
}

export function getAdminShipment(req: Request, res: Response): void {
  const orderId = parsePositiveIntId(req.params.id);
  if (!orderId) throw new HttpError('Invalid order ID.', 400);
  const shipment = db.prepare('SELECT * FROM order_shipments WHERE order_id = ?').get(orderId) as {id: number} | undefined;
  if (!shipment) { res.json({shipment: null, events: []}); return; }
  const events = db.prepare(
    `SELECT id, status, note, source, created_by_admin_id, occurred_at, created_at
     FROM shipment_events WHERE shipment_id = ? ORDER BY occurred_at ASC, id ASC`
  ).all(shipment.id);
  res.json({shipment, events});
}

export function upsertAdminShipment(req: Request, res: Response): void {
  const orderId = parsePositiveIntId(req.params.id);
  if (!orderId) throw new HttpError('Invalid order ID.', 400);
  const parsed = shipmentSchema.parse(req.body);
  const admin = req.adminUser!;
  const tx = db.transaction(() => {
    assertShipmentTrackingEnabled();
    const order = db.prepare('SELECT id, order_number, status FROM orders WHERE id = ?').get(orderId) as {id: number; order_number: string; status: string} | undefined;
    if (!order) throw new HttpError('Order not found.', 404);
    if (['cancelled','returned'].includes(order.status)) throw new HttpError('A cancelled or returned order cannot receive a new shipment.', 409);
    const existing = db.prepare('SELECT * FROM order_shipments WHERE order_id = ?').get(orderId) as {
      id: number; status: string; carrier_name: string; tracking_number: string;
    } | undefined;
    if (existing && existing.status !== 'label_created' &&
      (parsed.carrier_name !== existing.carrier_name || parsed.tracking_number !== existing.tracking_number)) {
      throw new HttpError('Carrier and tracking identifiers are locked after carrier pickup. Add a shipment event or contact the owner for a correction.', 409);
    }
    if (existing) {
      db.prepare(
        `UPDATE order_shipments SET carrier_name = ?, service_name = ?, tracking_number = ?, tracking_url = ?,
         estimated_delivery_at = ?, shipping_cost_minor = ?, admin_note = ?, updated_by_admin_id = ?,
         updated_at = datetime('now') WHERE id = ?`
      ).run(parsed.carrier_name, parsed.service_name, parsed.tracking_number, parsed.tracking_url,
        parsed.estimated_delivery_at || null, parsed.shipping_cost_minor, parsed.admin_note, admin.id, existing.id);
      db.prepare(
        `INSERT INTO admin_logs (admin_user_id, admin_name, action, entity_type, entity_id, details)
         VALUES (?, ?, 'SHIPMENT_DETAILS_UPDATED', 'order', ?, ?)`
      ).run(admin.id, admin.name, String(orderId), `Shipment details updated for ${order.order_number}; carrier=${parsed.carrier_name}; tracking=${parsed.tracking_number}`);
      return existing.id;
    }
    const inserted = db.prepare(
      `INSERT INTO order_shipments
       (order_id, carrier_name, service_name, tracking_number, tracking_url, estimated_delivery_at,
        shipping_cost_minor, admin_note, created_by_admin_id, updated_by_admin_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(orderId, parsed.carrier_name, parsed.service_name, parsed.tracking_number, parsed.tracking_url,
      parsed.estimated_delivery_at || null, parsed.shipping_cost_minor, parsed.admin_note, admin.id, admin.id);
    const shipmentId = Number(inserted.lastInsertRowid);
    db.prepare(
      `INSERT INTO shipment_events (shipment_id, status, note, source, event_key, created_by_admin_id)
       VALUES (?, 'label_created', ?, 'admin', ?, ?)`
    ).run(shipmentId, 'Shipment record created.', `init-${shipmentId}`, admin.id);
    db.prepare(
      `INSERT INTO admin_logs (admin_user_id, admin_name, action, entity_type, entity_id, details)
       VALUES (?, ?, 'SHIPMENT_CREATED', 'order', ?, ?)`
    ).run(admin.id, admin.name, String(orderId), `Shipment created for ${order.order_number}; carrier=${parsed.carrier_name}; tracking=${parsed.tracking_number}`);
    return shipmentId;
  });
  const id = tx.immediate();
  res.status(201).json({ok: true, shipmentId: id});
}

const shipmentEventSchema = z.object({
  status: z.string().refine(isShipmentStatus, 'Invalid shipment status.'),
  note: z.string().trim().max(500).optional().default(''),
  occurred_at: z.string().datetime({offset: true}).optional(),
  event_key: z.string().trim().min(16).max(128),
});

export function addAdminShipmentEvent(req: Request, res: Response): void {
  const orderId = parsePositiveIntId(req.params.id);
  if (!orderId) throw new HttpError('Invalid order ID.', 400);
  const parsed = shipmentEventSchema.parse(req.body);
  const admin = req.adminUser!;
  const tx = db.transaction(() => {
    assertShipmentTrackingEnabled();
    const order = db.prepare('SELECT id, order_number, status FROM orders WHERE id = ?').get(orderId) as {id: number; order_number: string; status: string} | undefined;
    if (!order) throw new HttpError('Order not found.', 404);
    const shipment = db.prepare('SELECT id, status FROM order_shipments WHERE order_id = ?').get(orderId) as {id: number; status: string} | undefined;
    if (!shipment) throw new HttpError('Create the shipment record before adding tracking events.', 409);
    const prior = db.prepare('SELECT id, status FROM shipment_events WHERE shipment_id = ? AND event_key = ?').get(shipment.id, parsed.event_key) as {id: number; status: string} | undefined;
    if (prior) {
      if (prior.status !== parsed.status) throw new HttpError('This event key was already used for a different shipment status.', 409);
      return prior.id;
    }
    try { assertShipmentTransition(shipment.status as any, parsed.status as any); }
    catch (error) { throw new HttpError(error instanceof Error ? error.message : 'Invalid shipment transition.', 409); }
    if (parsed.status === 'delivered' && order.status !== 'delivered') {
      throw new HttpError('Mark the marketplace order as delivered and post its financial delivery journal before confirming carrier delivery.', 409);
    }
    const event = db.prepare(
      `INSERT INTO shipment_events (shipment_id, status, note, source, event_key, created_by_admin_id, occurred_at)
       VALUES (?, ?, ?, 'admin', ?, ?, COALESCE(?, datetime('now')))`
    ).run(shipment.id, parsed.status, parsed.note, parsed.event_key, admin.id, parsed.occurred_at || null);
    db.prepare("UPDATE order_shipments SET status = ?, updated_by_admin_id = ?, updated_at = datetime('now') WHERE id = ?")
      .run(parsed.status, admin.id, shipment.id);
    db.prepare(
      `INSERT INTO admin_logs (admin_user_id, admin_name, action, entity_type, entity_id, details)
       VALUES (?, ?, 'SHIPMENT_STATUS_UPDATED', 'order', ?, ?)`
    ).run(admin.id, admin.name, String(orderId), `Shipment for ${order.order_number}: ${shipment.status} -> ${parsed.status}; ${parsed.note}`);
    return Number(event.lastInsertRowid);
  });
  const eventId = tx.immediate();
  res.status(201).json({ok: true, eventId});
}

export function getCustomerShipmentForOrder(req: Request, res: Response): void {
  const orderNumber = String(req.params.orderNumber || '').trim();
  if (!orderNumber || orderNumber.length > 64) throw new HttpError('Invalid order number.', 400);
  const order = db.prepare('SELECT id FROM orders WHERE order_number = ? AND user_id = ?').get(orderNumber, req.customerUser!.id) as {id: number} | undefined;
  if (!order) throw new HttpError('Order not found.', 404);
  res.json({shipment: getCustomerShipment(order.id)});
}


const carrierWebhookSchema = z.object({
  event_id: z.string().min(8).max(160),
  tracking_number: z.string().trim().min(3).max(120),
  status: z.string().refine(isShipmentStatus, 'Invalid shipment status.'),
  note: z.string().trim().max(500).optional().default(''),
  occurred_at: z.string().datetime({offset: true}).optional(),
});

function timingSafeHex(expected: string, actual: string): boolean {
  const left = Buffer.from(expected, 'hex');
  const right = Buffer.from(actual, 'hex');
  return left.length === 32 && right.length === 32 && crypto.timingSafeEqual(left, right);
}

export function receiveShipmentWebhook(req: Request, res: Response): void {
  if (!config.shipmentWebhookSecret) throw new HttpError('Shipment event receiver is not configured.', 503);
  const enabled = db.prepare("SELECT value FROM settings WHERE key = 'shipment_webhooks_enabled'").get() as {value: string} | undefined;
  if (enabled?.value !== 'true') throw new HttpError('Shipment event receiver is disabled.', 503);
  const rawBody = (req as Request & {rawBody?: Buffer}).rawBody;
  const timestamp = String(req.get('x-ab-timestamp') || '');
  const providerCode = String(req.get('x-ab-provider') || '').toLowerCase();
  const signature = String(req.get('x-ab-signature') || '').replace(/^sha256=/i, '').toLowerCase();
  const timestampNumber = Number(timestamp);
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(providerCode)) throw new HttpError('Invalid carrier provider code.', 400);
  if (!rawBody || !Number.isSafeInteger(timestampNumber) || Math.abs(Date.now() / 1000 - timestampNumber) > config.webhookMaxSkewSeconds || !/^[a-f0-9]{64}$/.test(signature)) {
    throw new HttpError('Invalid or expired shipment event signature.', 401);
  }
  const expected = crypto.createHmac('sha256', config.shipmentWebhookSecret).update(`${timestamp}.${providerCode}.`).update(rawBody).digest('hex');
  if (!timingSafeHex(expected, signature)) throw new HttpError('Invalid shipment event signature.', 401);
  const parsed = carrierWebhookSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError('Invalid normalized shipment event payload.', 400);
  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const result = db.transaction(() => {
    const inserted = db.prepare(
      `INSERT INTO integration_webhook_events
       (channel, provider_code, external_event_id, event_type, payload_sha256, signature_verified, outcome)
       VALUES ('shipments', ?, ?, ?, ?, 1, 'received')
       ON CONFLICT(channel, provider_code, external_event_id) DO NOTHING`
    ).run(providerCode, parsed.data.event_id, `shipment.${parsed.data.status}`, payloadHash);
    if (inserted.changes === 0) {
      const existing = db.prepare(`SELECT payload_sha256 FROM integration_webhook_events
        WHERE channel='shipments' AND provider_code=? AND external_event_id=?`).get(providerCode, parsed.data.event_id) as {payload_sha256: string} | undefined;
      return {result: existing?.payload_sha256 === payloadHash ? 'duplicate' as const : 'conflict' as const, orderPhone: '', customerEmail: null, customerUserId: null, orderNumber: '', status: ''};
    }
    const matches = db.prepare('SELECT s.id, s.order_id, s.status, o.order_number, o.status AS order_status, o.customer_phone, o.customer_email, o.user_id FROM order_shipments s JOIN orders o ON o.id = s.order_id WHERE s.tracking_number = ?').all(parsed.data.tracking_number) as Array<{id: number; order_id: number; status: string; order_number: string; order_status: string; customer_phone: string; customer_email: string | null; user_id: number | null}>;
    if (matches.length !== 1) {
      db.prepare(`UPDATE integration_webhook_events SET outcome='rejected', outcome_note=?, processed_at=datetime('now')
        WHERE channel='shipments' AND provider_code=? AND external_event_id=?`).run(matches.length ? 'Tracking number is ambiguous.' : 'No shipment matches this tracking number.', providerCode, parsed.data.event_id);
      return {result: 'processed' as const, orderPhone: '', customerEmail: null, customerUserId: null, orderNumber: '', status: ''};
    }
    const shipment = matches[0];
    if (parsed.data.status === 'delivered' && shipment.order_status !== 'delivered') {
      db.prepare(`UPDATE integration_webhook_events SET outcome='rejected', outcome_note='Order delivery must be confirmed before carrier delivery.', processed_at=datetime('now')
        WHERE channel='shipments' AND provider_code=? AND external_event_id=?`).run(providerCode, parsed.data.event_id);
      return {result: 'processed' as const, orderPhone: '', customerEmail: null, customerUserId: null, orderNumber: '', status: ''};
    }
    try {
      assertShipmentTransition(shipment.status as any, parsed.data.status as any);
    } catch (error) {
      db.prepare(`UPDATE integration_webhook_events SET outcome='rejected', outcome_note=?, processed_at=datetime('now')
        WHERE channel='shipments' AND provider_code=? AND external_event_id=?`).run(String(error instanceof Error ? error.message : error).slice(0, 250), providerCode, parsed.data.event_id);
      return {result: 'processed' as const, orderPhone: '', customerEmail: null, customerUserId: null, orderNumber: '', status: ''};
    }
    const eventKey = crypto.createHash('sha256').update(`${providerCode}:${parsed.data.event_id}`).digest('hex');
    db.prepare(
      `INSERT INTO shipment_events (shipment_id, status, note, source, event_key, occurred_at)
       VALUES (?, ?, ?, 'carrier', ?, COALESCE(?, datetime('now')))`
    ).run(shipment.id, parsed.data.status, parsed.data.note, eventKey, parsed.data.occurred_at || null);
    db.prepare("UPDATE order_shipments SET status = ?, updated_at = datetime('now') WHERE id = ?")
      .run(parsed.data.status, shipment.id);
    db.prepare(`UPDATE integration_webhook_events SET outcome='processed', outcome_note='Shipment status event applied.', processed_at=datetime('now')
      WHERE channel='shipments' AND provider_code=? AND external_event_id=?`).run(providerCode, parsed.data.event_id);
    return {result: 'processed' as const, orderPhone: shipment.customer_phone, customerEmail: shipment.customer_email, customerUserId: shipment.user_id, orderNumber: shipment.order_number, status: parsed.data.status};
  }).immediate();
  if (result.result === 'conflict') throw new HttpError('This provider event ID was previously used with a different signed payload.', 409);
  const shipmentMessage = `Al Bazar update: delivery for order ${result.orderNumber} is now ${String(result.status).replaceAll('_',' ')}.`;
  if (result.orderPhone && notificationPreferenceAllows(result.customerUserId ?? null, 'order_updates', 'sms')) {
    enqueueNotification({channel: 'sms', recipient: result.orderPhone, message: shipmentMessage, templateCode: 'shipment_status', idempotencyKey: `shipment:${providerCode}:${parsed.data.event_id}:sms`, preference: {userId: result.customerUserId ?? null, purpose: 'order_updates'}});
  }
  if (result.customerEmail && notificationPreferenceAllows(result.customerUserId ?? null, 'order_updates', 'email')) {
    enqueueNotification({channel: 'email', recipient: result.customerEmail, subject: `Delivery update: ${result.orderNumber}`, message: shipmentMessage, templateCode: 'shipment_status', idempotencyKey: `shipment:${providerCode}:${parsed.data.event_id}:email`, preference: {userId: result.customerUserId ?? null, purpose: 'order_updates'}});
  }
  res.status(result.result === 'duplicate' ? 200 : 202).json({ok: true, result: result.result});
}
