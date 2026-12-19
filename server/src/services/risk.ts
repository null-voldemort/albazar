import crypto from 'crypto';
import db from '../db/database.ts';
import {config} from '../config.ts';

export function normalizeRiskPhone(value: string): string {
  return value.replace(/\D/g, '');
}

export function hashRiskPhone(value: string): string {
  const normalized = normalizeRiskPhone(value);
  return crypto.createHmac('sha256', config.jwtSecret).update(normalized).digest('hex');
}

function maskedRiskPhone(value: string): string {
  const normalized = normalizeRiskPhone(value);
  return normalized.length >= 4 ? `••••${normalized.slice(-4)}` : '••••';
}

function readSetting(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as {value: string} | undefined;
  return row?.value ?? fallback;
}

function riskInsert(input: {
  dedupeKey: string;
  signalCode: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  entityType: 'user' | 'order' | 'seller' | 'phone';
  entityId: string;
  userId: number | null;
  orderId: number | null;
  details: Record<string, unknown>;
}): void {
  db.prepare(
    `INSERT OR IGNORE INTO risk_flags(
      dedupe_key, source, signal_code, severity, entity_type, entity_id,
      user_id, order_id, details_json
    ) VALUES (?, 'automated', ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    input.dedupeKey,
    input.signalCode,
    input.severity,
    input.entityType,
    input.entityId,
    input.userId,
    input.orderId,
    JSON.stringify(input.details)
  );
}

export function recordOrderRiskSignals(orderId: number): void {
  if (readSetting('risk_monitoring_enabled', 'true') !== 'true') return;
  const order = db.prepare(
    'SELECT id, order_number, user_id, customer_phone, total_amount_minor, currency_code FROM orders WHERE id = ?'
  ).get(orderId) as {
    id: number;
    order_number: string;
    user_id: number | null;
    customer_phone: string;
    total_amount_minor: number;
    currency_code: string;
  } | undefined;
  if (!order) return;

  const perHourThreshold = Math.max(2, Math.min(100, Number(readSetting('risk_orders_per_hour_threshold', '5')) || 5));
  const totalThreshold = Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Number(readSetting('risk_order_total_threshold_minor', '5000000')) || 5000000));
  const normalizedPhone = normalizeRiskPhone(order.customer_phone || '');
  if (normalizedPhone.length >= 7) {
    const phoneCount = (db.prepare(
      "SELECT COUNT(*) AS c FROM orders WHERE customer_phone = ? AND created_at >= datetime('now', '-1 hour')"
    ).get(order.customer_phone) as {c: number}).c;

    if (phoneCount >= perHourThreshold) {
      riskInsert({
        dedupeKey: crypto.createHash('sha256').update(`order-volume:${order.id}`).digest('hex'),
        signalCode: 'repeated_orders_same_phone',
        severity: phoneCount >= perHourThreshold * 2 ? 'high' : 'medium',
        entityType: 'phone', entityId: hashRiskPhone(order.customer_phone),
        userId: order.user_id, orderId: order.id,
        details: {phone_hint: maskedRiskPhone(order.customer_phone), orders_in_last_hour: phoneCount, threshold: perHourThreshold, order_number: order.order_number},
      });
    }
  }
  if (order.total_amount_minor >= totalThreshold) {
    riskInsert({
      dedupeKey: crypto.createHash('sha256').update(`high-order-total:${order.id}`).digest('hex'),
      signalCode: 'order_total_threshold',
      severity: order.total_amount_minor >= totalThreshold * 2 ? 'high' : 'medium',
      entityType: 'order', entityId: String(order.id),
      userId: order.user_id, orderId: order.id,
      details: {total_minor: order.total_amount_minor, currency_code: order.currency_code, threshold_minor: totalThreshold},
    });
  }
}

export function recordRefundRiskSignals(refundRequestId: number): void {
  if (readSetting('risk_monitoring_enabled', 'true') !== 'true') return;
  const refund = db.prepare(
    `SELECT r.id, r.user_id, r.order_id, o.order_number
     FROM order_refund_requests r JOIN orders o ON o.id = r.order_id WHERE r.id = ?`
  ).get(refundRequestId) as {id: number; user_id: number | null; order_id: number; order_number: string} | undefined;
  if (!refund?.user_id) return;
  const threshold = Math.max(2, Math.min(100, Number(readSetting('risk_refund_requests_24h_threshold', '5')) || 5));
  const count = (db.prepare(
    "SELECT COUNT(*) AS c FROM order_refund_requests WHERE user_id = ? AND requested_at >= datetime('now', '-24 hours')"
  ).get(refund.user_id) as {c: number}).c;
  if (count < threshold) return;
  riskInsert({
    dedupeKey: crypto.createHash('sha256').update(`refund-volume:${refund.user_id}:${new Date().toISOString().slice(0,13)}`).digest('hex'),
    signalCode: 'repeated_refund_requests_24h',
    severity: count >= threshold * 2 ? 'high' : 'medium',
    entityType: 'user', entityId: String(refund.user_id),
    userId: refund.user_id, orderId: refund.order_id,
    details: {refund_requests_24h: count, threshold, related_order: refund.order_number},
  });
}
