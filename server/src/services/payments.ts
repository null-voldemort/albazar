import db from '../db/database.ts';
import {postManualPaymentReceiptJournal} from './finance.ts';

export function getCustomerPaymentIntent(orderNumber: string, userId: number): unknown | null {
  const row = db.prepare(
    `SELECT p.id, p.intent_number, p.status, p.method_code, p.amount_minor, p.currency_code,
      p.customer_reference, p.customer_note, p.submitted_at, p.reviewed_at, p.paid_at,
      p.created_at, p.updated_at
     FROM payment_intents p JOIN orders o ON o.id = p.order_id
     WHERE o.order_number = ? AND o.user_id = ?`
  ).get(orderNumber, userId) as Record<string, unknown> | undefined;
  if (!row) return null;
  const events = db.prepare(
    `SELECT event_type, actor_type, note, created_at FROM payment_intent_events
     WHERE payment_intent_id = ? ORDER BY id ASC`
  ).all(row.id);
  return {...row, events};
}

export function submitCustomerPaymentReference(input: {
  orderNumber: string; userId: number; reference: string; note: string;
}): number {
  const reference = input.reference.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._\/-]{3,99}$/.test(reference)) throw new Error('Payment reference must contain 4–100 letters, numbers or basic reference characters.');
  const tx = db.transaction(() => {
    const payment = db.prepare(
      `SELECT p.id, p.status, o.id AS order_id, o.status AS order_status, o.order_number,
              o.user_id, o.payment_method
       FROM payment_intents p JOIN orders o ON o.id = p.order_id
       WHERE o.order_number = ? AND o.user_id = ?`
    ).get(input.orderNumber, input.userId) as {
      id: number; status: string; order_id: number; order_status: string; order_number: string;
      user_id: number; payment_method: string;
    } | undefined;
    if (!payment) throw new Error('Bank transfer payment request not found.');
    if (payment.payment_method !== 'Bank Transfer') throw new Error('This order is not configured for bank transfer.');
    if (['cancelled','returned'].includes(payment.order_status)) throw new Error('Payment reference cannot be submitted for a cancelled or returned order.');
    if (!['awaiting_reference','rejected'].includes(payment.status)) throw new Error('A payment reference is already under review or the payment has been verified.');
    const referenceOwner = db.prepare(
      `SELECT id FROM payment_intents WHERE customer_reference = ? COLLATE NOCASE AND id != ? LIMIT 1`
    ).get(reference, payment.id) as {id: number} | undefined;
    if (referenceOwner) throw new Error('This transfer reference has already been submitted for another order.');
    db.prepare(
      `UPDATE payment_intents SET status = 'review_required', customer_reference = ?, customer_note = ?,
       submitted_at = datetime('now'), admin_note = '', updated_at = datetime('now') WHERE id = ?`
    ).run(reference, input.note.trim().slice(0, 300), payment.id);
    db.prepare(`INSERT INTO payment_intent_events (payment_intent_id, event_type, actor_type, actor_user_id, note)
      VALUES (?, 'reference_submitted', 'customer', ?, 'Customer submitted a transfer reference for review.')`).run(payment.id, input.userId);
    return payment.id;
  });
  return tx.immediate();
}

export function listAdminPaymentIntents(status: string, page: number, limit: number) {
  const where = status === 'all' ? '' : 'WHERE p.status = ?';
  const params = status === 'all' ? [] : [status];
  const total = (db.prepare(`SELECT COUNT(*) AS count FROM payment_intents p ${where}`).get(...params) as {count: number}).count;
  const items = db.prepare(
    `SELECT p.id, p.intent_number, p.order_id, p.user_id, p.method_code, p.provider_code,
      p.amount_minor, p.currency_code, p.status, p.customer_reference, p.customer_note,
      p.admin_note, p.submitted_at, p.reviewed_at, p.paid_at, p.created_at,
      o.order_number, o.status AS order_status, o.customer_name, o.customer_phone
     FROM payment_intents p JOIN orders o ON o.id = p.order_id ${where}
     ORDER BY CASE p.status WHEN 'review_required' THEN 0 WHEN 'awaiting_reference' THEN 1 ELSE 2 END,
      p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`
  ).all(...params, limit, (page - 1) * limit);
  return {items, pagination: {page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit))}};
}

export function reviewPaymentIntent(input: {
  intentId: number; action: 'verify' | 'reject'; adminId: number; adminName: string; note: string;
}): string {
  const tx = db.transaction(() => {
    const payment = db.prepare(
      `SELECT p.*, o.order_number, o.status AS order_status
       FROM payment_intents p JOIN orders o ON o.id = p.order_id WHERE p.id = ?`
    ).get(input.intentId) as {
      id: number; order_id: number; intent_number: string; status: string; amount_minor: number;
      currency_code: string; order_number: string; order_status: string;
    } | undefined;
    if (!payment) throw new Error('Payment request not found.');
    if (payment.status !== 'review_required') throw new Error('Only payment references awaiting review can be verified or rejected.');
    if (['cancelled','returned'].includes(payment.order_status)) throw new Error('A cancelled or returned order cannot receive a new payment confirmation.');
    if (input.action === 'verify') {
      postManualPaymentReceiptJournal(payment.order_id, {userId: input.adminId, role: 'admin'});
      db.prepare(
        `UPDATE payment_intents SET status = 'paid', admin_note = ?, reviewed_by_admin_id = ?,
         reviewed_at = datetime('now'), paid_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(input.note.trim().slice(0, 500), input.adminId, payment.id);
      db.prepare(`INSERT INTO payment_intent_events (payment_intent_id, event_type, actor_type, actor_user_id, note)
        VALUES (?, 'verified', 'admin', ?, ?)`).run(payment.id, input.adminId, input.note.trim().slice(0, 300) || 'Payment verified by the primary administrator.');
    } else {
      db.prepare(
        `UPDATE payment_intents SET status = 'rejected', admin_note = ?, reviewed_by_admin_id = ?,
         reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(input.note.trim().slice(0, 500), input.adminId, payment.id);
      db.prepare(`INSERT INTO payment_intent_events (payment_intent_id, event_type, actor_type, actor_user_id, note)
        VALUES (?, 'rejected', 'admin', ?, ?)`).run(payment.id, input.adminId, input.note.trim().slice(0, 300) || 'Payment reference rejected by the primary administrator.');
    }
    db.prepare(
      `INSERT INTO admin_logs (admin_user_id, admin_name, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'payment_intent', ?, ?)`
    ).run(input.adminId, input.adminName, `PAYMENT_${input.action.toUpperCase()}`, String(payment.id),
      `Order ${payment.order_number}; intent=${payment.intent_number}; note=${input.note.trim().slice(0, 400)}`);
    return input.action === 'verify' ? 'paid' : 'rejected';
  });
  return tx.immediate();
}

export function verifyPaymentBySignedEvent(input: {
  providerCode: string; eventId: string; orderNumber: string; reference: string;
  amountMinor: number; currencyCode: string; payloadSha256: string;
}): 'processed' | 'duplicate' | 'conflict' {
  const tx = db.transaction(() => {
    const inserted = db.prepare(
      `INSERT INTO integration_webhook_events
       (channel, provider_code, external_event_id, event_type, payload_sha256, signature_verified, outcome)
       VALUES ('payments', ?, ?, 'payment.confirmed', ?, 1, 'received')
       ON CONFLICT(channel, provider_code, external_event_id) DO NOTHING`
    ).run(input.providerCode, input.eventId, input.payloadSha256);
    if (inserted.changes === 0) {
      const existing = db.prepare(
        `SELECT payload_sha256 FROM integration_webhook_events
         WHERE channel = 'payments' AND provider_code = ? AND external_event_id = ?`
      ).get(input.providerCode, input.eventId) as {payload_sha256: string} | undefined;
      return existing?.payload_sha256 === input.payloadSha256 ? 'duplicate' as const : 'conflict' as const;
    }
    const payment = db.prepare(
      `SELECT p.id, p.status, p.amount_minor, p.currency_code, p.customer_reference,
              o.id AS order_id, o.order_number, o.status AS order_status
       FROM payment_intents p JOIN orders o ON o.id = p.order_id
       WHERE o.order_number = ? COLLATE NOCASE`
    ).get(input.orderNumber) as {
      id: number; status: string; amount_minor: number; currency_code: string;
      customer_reference: string; order_id: number; order_number: string; order_status: string;
    } | undefined;
    if (!payment || payment.status !== 'review_required' || payment.customer_reference !== input.reference ||
        payment.amount_minor !== input.amountMinor || payment.currency_code !== input.currencyCode.toUpperCase() ||
        ['cancelled','returned'].includes(payment.order_status)) {
      db.prepare(`UPDATE integration_webhook_events SET outcome = 'rejected', outcome_note = ?, processed_at = datetime('now')
        WHERE channel = 'payments' AND provider_code = ? AND external_event_id = ?`)
        .run('No matching payment request or amount/reference/state mismatch.', input.providerCode, input.eventId);
      return 'processed' as const;
    }
    postManualPaymentReceiptJournal(payment.order_id, {role: 'system'});
    db.prepare(`UPDATE payment_intents SET status = 'paid', provider_reference = ?, admin_note = 'Confirmed by signed payment event.',
      reviewed_at = datetime('now'), paid_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`)
      .run(input.reference, payment.id);
    db.prepare(`INSERT INTO payment_intent_events (payment_intent_id, event_type, actor_type, note)
      VALUES (?, 'verified', 'webhook', 'Payment confirmed by a signature-verified event.')`).run(payment.id);
    db.prepare(`UPDATE integration_webhook_events SET outcome = 'processed', outcome_note = 'Payment receipt journal posted.', processed_at = datetime('now')
      WHERE channel = 'payments' AND provider_code = ? AND external_event_id = ?`).run(input.providerCode, input.eventId);
    return 'processed' as const;
  });
  return tx.immediate();
}

export function getPaymentProviderStatus() {
  const pending = (db.prepare("SELECT COUNT(*) AS count FROM payment_intents WHERE status = 'review_required'").get() as {count: number}).count;
  return {bankTransferEnabled: (db.prepare("SELECT value FROM settings WHERE key = 'bank_transfer_enabled'").get() as {value: string} | undefined)?.value === 'true',
    webhookEnabled: (db.prepare("SELECT value FROM settings WHERE key = 'payment_webhooks_enabled'").get() as {value: string} | undefined)?.value === 'true', pendingReviewCount: pending};
}
