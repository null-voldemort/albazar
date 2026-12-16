import crypto from 'crypto';
import {config} from '../config.ts';
import db from '../db/database.ts';
import {enqueueJob} from './jobs.ts';

type Channel = 'email' | 'sms';
type OutboxRow = {id: number; channel: Channel; recipient: string; subject: string; message: string; attempts: number; status: string; preference_user_id?: number | null; preference_purpose?: NotificationPurpose | null};

const PREFERENCE_COLUMNS: ReadonlySet<string> = new Set([
  'order_updates_email', 'order_updates_sms', 'product_alerts_email', 'product_alerts_sms',
  'support_updates_email', 'support_updates_sms', 'promotional_email', 'promotional_sms',
]);

export type NotificationPurpose = 'order_updates' | 'product_alerts' | 'support_updates' | 'promotional';

/** Returns whether the account permits this non-essential notification channel. Guests have no stored preferences. */
export function notificationPreferenceAllows(userId: number | null, purpose: NotificationPurpose, channel: Channel): boolean {
  if (userId === null) return true;
  if (!db.prepare('SELECT id FROM users WHERE id = ? AND is_blocked = 0').get(userId)) return false;
  const key = `${purpose}_${channel}`;
  // `key` is interpolated as a column name below, so it must come from a fixed allowlist.
  if (!PREFERENCE_COLUMNS.has(key)) throw new Error(`Unknown notification preference: ${key}`);
  db.prepare('INSERT OR IGNORE INTO customer_notification_preferences(user_id) VALUES(?)').run(userId);
  const allowed = db.prepare(`SELECT ${key} AS allowed FROM customer_notification_preferences WHERE user_id=?`).get(userId) as {allowed:number}|undefined;
  return allowed?.allowed === 1;
}

function setting(key: string): boolean {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as {value: string} | undefined;
  return row?.value === 'true';
}

export function enqueueNotification(input: {
  channel: Channel; recipient: string; subject?: string; message: string;
  templateCode?: string; idempotencyKey: string;
  preference: {userId: number | null; purpose: NotificationPurpose};
}): number | null {
  if (!setting('notifications_enabled')) return null;
  if (input.channel === 'email' && (!setting('email_notifications_enabled') || !config.emailApiUrl || !config.emailApiKey)) return null;
  if (input.channel === 'sms' && (!setting('sms_notifications_enabled') || !config.smsApiUrl || !config.smsApiKey)) return null;
  const recipient = input.recipient.trim();
  const message = input.message.trim();
  if (!recipient || recipient.length > 254 || !message || message.length > 5000) return null;
  const inserted = db.prepare(
    `INSERT INTO notification_outbox (channel, recipient, subject, message, template_code, idempotency_key, preference_user_id, preference_purpose)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(idempotency_key) DO NOTHING`
  ).run(input.channel, recipient, (input.subject || '').slice(0, 180), message,
    (input.templateCode || 'generic').slice(0, 80), input.idempotencyKey.slice(0, 180),
    input.preference.userId, input.preference.userId !== null ? input.preference.purpose : null);
  const row = inserted.changes
    ? {id: Number(inserted.lastInsertRowid)}
    : db.prepare('SELECT id FROM notification_outbox WHERE idempotency_key = ?').get(input.idempotencyKey) as {id: number} | undefined;
  if (!row) return null;
  try {
    enqueueJob('notifications.deliver', {outboxId: row.id}, {queueName: 'notifications', priority: 0, maxAttempts: 6, idempotencyKey: `notification:${row.id}`});
  } catch (error) {
    db.prepare("UPDATE notification_outbox SET status = 'failed', last_error = ?, updated_at = datetime('now') WHERE id = ? AND status = 'queued'")
      .run(String(error instanceof Error ? error.message : error).slice(0, 500), row.id);
  }
  return row.id;
}

async function sendThroughConfiguredGateway(row: OutboxRow): Promise<string> {
  const endpoint = row.channel === 'email' ? config.emailApiUrl : config.smsApiUrl;
  const apiKey = row.channel === 'email' ? config.emailApiKey : config.smsApiKey;
  if (!endpoint || !apiKey) throw new Error('Notification gateway is not configured.');
  const payload = row.channel === 'email'
    ? {to: row.recipient, subject: row.subject || 'Al Bazar notification', text: row.message}
    : {to: row.recipient, message: row.message, sender_id: config.smsSenderId};
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'Idempotency-Key': `albazar-notification-${row.id}`},
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Notification gateway returned HTTP ${response.status}.`);
  const responseText = await response.text();
  let reference = '';
  if (responseText && responseText.length <= 16_000) {
    try {
      const parsed = JSON.parse(responseText) as Record<string, unknown>;
      const raw = parsed.message_id ?? parsed.id ?? parsed.reference;
      if (typeof raw === 'string' || typeof raw === 'number') reference = String(raw).slice(0, 120);
    } catch {
      // Providers may return an empty or non-JSON response; response content is not persisted.
    }
  }
  return reference;
}

export async function deliverNotificationJob(payload: Record<string, unknown>, context: {attempt: number}): Promise<unknown> {
  const id = Number(payload.outboxId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid notification outbox identifier.');
  const row = db.prepare('SELECT id, channel, recipient, subject, message, attempts, status, preference_user_id, preference_purpose FROM notification_outbox WHERE id = ?').get(id) as OutboxRow | undefined;
  if (!row || ['sent','not_configured','suppressed'].includes(row.status)) return {ignored: true};
  if (row.preference_user_id !== null && row.preference_user_id !== undefined && row.preference_purpose) {
    if (!notificationPreferenceAllows(row.preference_user_id, row.preference_purpose, row.channel)) {
      db.prepare("UPDATE notification_outbox SET status='suppressed', last_error='Suppressed because the customer opted out or the account is no longer eligible before delivery.', updated_at=datetime('now') WHERE id=? AND status NOT IN ('sent','not_configured','suppressed')").run(id);
      return {suppressed: true};
    }
  }
  const endpoint = row.channel === 'email' ? config.emailApiUrl : config.smsApiUrl;
  const key = row.channel === 'email' ? config.emailApiKey : config.smsApiKey;
  if (!endpoint || !key) {
    db.prepare("UPDATE notification_outbox SET status = 'not_configured', last_error = 'Delivery gateway is not configured.', updated_at = datetime('now') WHERE id = ? AND status != 'sent'").run(id);
    return {notConfigured: true};
  }
  db.prepare("UPDATE notification_outbox SET status = 'sending', attempts = ?, updated_at = datetime('now') WHERE id = ? AND status IN ('queued','failed','sending')")
    .run(Math.max(row.attempts, context.attempt), id);
  try {
    const providerReference = await sendThroughConfiguredGateway(row);
    db.prepare("UPDATE notification_outbox SET status = 'sent', provider_reference = ?, last_error = '', sent_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
      .run(providerReference, id);
    return {sent: true};
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error).replace(/[\r\n\t]+/g, ' ').slice(0, 500);
    const terminal = context.attempt >= 6;
    db.prepare("UPDATE notification_outbox SET status = ?, last_error = ?, updated_at = datetime('now') WHERE id = ?")
      .run(terminal ? 'failed' : 'queued', message, id);
    throw error;
  }
}

export function listNotificationOutbox(page: number, limit: number, status: string) {
  const where = status === 'all' ? '' : 'WHERE status = ?';
  const params = status === 'all' ? [] : [status];
  const total = (db.prepare(`SELECT COUNT(*) AS count FROM notification_outbox ${where}`).get(...params) as {count: number}).count;
  const items = db.prepare(
    `SELECT id, channel, recipient, subject, template_code, status, attempts, provider_reference,
      last_error, created_at, updated_at, sent_at
     FROM notification_outbox ${where} ORDER BY id DESC LIMIT ? OFFSET ?`
  ).all(...params, limit, (page - 1) * limit);
  return {items, pagination: {page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit))}};
}

export function retryNotification(id: number): void {
  const tx = db.transaction(() => {
    const row = db.prepare('SELECT id, status FROM notification_outbox WHERE id = ?').get(id) as {id: number; status: string} | undefined;
    if (!row) throw new Error('Notification record not found.');
    if (!['failed','queued'].includes(row.status)) throw new Error('Only queued or failed notification records can be retried.');
    db.prepare("UPDATE notification_outbox SET status = 'queued', attempts = 0, last_error = '', updated_at = datetime('now') WHERE id = ?").run(id);
  });
  tx.immediate();
  enqueueJob('notifications.deliver', {outboxId: id}, {queueName: 'notifications', priority: 1, maxAttempts: 6, idempotencyKey: `notification-retry:${id}:${crypto.randomUUID()}`});
}

export function getNotificationConfiguration() {
  return {enabled: setting('notifications_enabled'), emailEnabled: setting('email_notifications_enabled'),
    smsEnabled: setting('sms_notifications_enabled'), emailConfigured: Boolean(config.emailApiUrl && config.emailApiKey),
    smsConfigured: Boolean(config.smsApiUrl && config.smsApiKey)};
}
