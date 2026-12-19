import crypto from 'crypto';
import type {Request, Response} from 'express';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {parsePositiveIntId} from '../utils/crypto.ts';
import {toMinorUnits} from '../utils/orderCalc.ts';
import {hashRiskPhone, normalizeRiskPhone} from '../services/risk.ts';
import {logAdminAction} from './adminAuthController.ts';
import {enqueueNotification, notificationPreferenceAllows} from '../services/notifications.ts';
import {listEvidenceForCase} from './trustEvidenceController.ts';

function setting(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as {value: string} | undefined;
  return row?.value ?? fallback;
}

function makePublicNumber(prefix: string): string {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${prefix}-${day}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function pageQuery(req: Request) {
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 25);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw new HttpError('page must be an integer from 1 to 100000.', 400);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new HttpError('limit must be an integer from 1 to 100.', 400);
  return {page, limit, offset: (page - 1) * limit};
}

function pagination(page: number, limit: number, total: number) {
  return {page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit))};
}

export function listEligibleReviewItems(req: Request, res: Response): void {
  const rows = db.prepare(
    `SELECT o.id AS order_id, o.order_number,
            COALESCE((SELECT MAX(h.created_at) FROM order_status_history h WHERE h.order_id = o.id AND h.status = 'delivered'), o.updated_at) AS delivered_at,
            oi.id AS order_item_id, oi.product_id, oi.product_name, oi.product_sku,
            COALESCE(oi.shop_id, p.shop_id) AS shop_id, sh.name AS shop_name,
            p.slug AS product_slug
     FROM orders o JOIN order_items oi ON oi.order_id = o.id
     LEFT JOIN products p ON p.id = oi.product_id
     LEFT JOIN shops sh ON sh.id = COALESCE(oi.shop_id, p.shop_id)
     WHERE o.user_id = ? AND o.status = 'delivered' AND oi.product_id IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM product_reviews r
         WHERE r.order_item_id = oi.id AND r.user_id = o.user_id
       )
     ORDER BY o.updated_at DESC, oi.id DESC LIMIT 100`
  ).all(req.customerUser!.id);
  res.json({items: rows});
}

const customerReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(120).optional().default(''),
  review_text: z.string().trim().min(10).max(2000),
});

export function createCustomerReview(req: Request, res: Response): void {
  if (setting('reviews_enabled', 'true') !== 'true') throw new HttpError('Product reviews are currently disabled.', 503);
  const orderNumber = String(req.params.orderNumber || '').trim();
  const orderItemId = parsePositiveIntId(req.params.itemId);
  if (!orderNumber || orderNumber.length > 64 || !orderItemId) throw new HttpError('Invalid order or item reference.', 400);
  const parsed = customerReviewSchema.parse(req.body);
  const eligible = db.prepare(
    `SELECT o.id AS order_id, oi.product_id, COALESCE(oi.shop_id, p.shop_id) AS shop_id,
            sh.seller_id
     FROM orders o JOIN order_items oi ON oi.order_id = o.id
     JOIN products p ON p.id = oi.product_id
     LEFT JOIN shops sh ON sh.id = COALESCE(oi.shop_id, p.shop_id)
     WHERE o.order_number = ? AND o.user_id = ? AND o.status = 'delivered' AND oi.id = ?`
  ).get(orderNumber, req.customerUser!.id, orderItemId) as {order_id: number; product_id: number; shop_id: number | null; seller_id: number | null} | undefined;
  if (!eligible) throw new HttpError('A review can only be submitted for an item in your delivered order.', 409);

  const autoPublish = setting('review_auto_publish', 'false') === 'true';
  try {
    const id = db.transaction(() => {
      const result = db.prepare(
        `INSERT INTO product_reviews (
          order_id, order_item_id, product_id, shop_id, seller_id, user_id,
          rating, title, review_text, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
      ).run(eligible.order_id, orderItemId, eligible.product_id, eligible.shop_id, eligible.seller_id,
        req.customerUser!.id, parsed.rating, parsed.title, parsed.review_text);
      const reviewId = Number(result.lastInsertRowid);
      if (autoPublish) {
        db.prepare("UPDATE product_reviews SET status = 'published', moderated_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND status = 'pending'").run(reviewId);
      }
      return reviewId;
    })();
    const review = db.prepare(
      'SELECT id, product_id, rating, title, review_text, status, created_at FROM product_reviews WHERE id = ?'
    ).get(id);
    res.status(201).json({review});
  } catch (error) {
    if (String(error).includes('UNIQUE')) throw new HttpError('You have already reviewed this purchased item.', 409);
    throw error;
  }
}

export function listCustomerReviews(req: Request, res: Response): void {
  const rows = db.prepare(
    `SELECT r.id, r.rating, r.title, r.review_text, r.status, r.created_at,
            p.name AS product_name, p.slug AS product_slug, sh.name AS shop_name,
            r.seller_response, r.seller_responded_at
     FROM product_reviews r
     LEFT JOIN products p ON p.id = r.product_id
     LEFT JOIN shops sh ON sh.id = r.shop_id
     WHERE r.user_id = ? ORDER BY r.created_at DESC, r.id DESC LIMIT 100`
  ).all(req.customerUser!.id);
  res.json({items: rows});
}

const adminReviewFilter = z.object({
  status: z.enum(['all','pending','published','rejected','hidden']).default('pending'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export function listAdminReviews(req: Request, res: Response): void {
  const q = adminReviewFilter.parse(req.query);
  const where = q.status === 'all' ? '' : 'WHERE r.status = ?';
  const params = q.status === 'all' ? [] : [q.status];
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM product_reviews r ${where}`).get(...params) as {c: number}).c;
  const items = db.prepare(
    `SELECT r.id, r.order_id, r.order_item_id, r.product_id, r.shop_id, r.seller_id,
            r.rating, r.title, r.review_text, r.status, r.admin_note, r.seller_response,
            r.created_at, r.moderated_at, o.order_number,
            oi.product_name, sh.name AS shop_name, u.name AS customer_name, u.email AS customer_email
     FROM product_reviews r JOIN orders o ON o.id = r.order_id
     JOIN order_items oi ON oi.id = r.order_item_id
     LEFT JOIN shops sh ON sh.id = r.shop_id
     JOIN users u ON u.id = r.user_id
     ${where} ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at ASC, r.id ASC
     LIMIT ? OFFSET ?`
  ).all(...params, q.limit, (q.page - 1) * q.limit);
  res.json({items, pagination: pagination(q.page, q.limit, total)});
}

const reviewModerationSchema = z.object({
  status: z.enum(['published','rejected','hidden']),
  admin_note: z.string().trim().max(1000).optional().default(''),
});

export function moderateReview(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid review ID.', 400);
  const parsed = reviewModerationSchema.parse(req.body);
  try {
    db.transaction(() => {
      const current = db.prepare('SELECT status FROM product_reviews WHERE id = ?').get(id) as {status: string} | undefined;
      if (!current) throw new HttpError('Review not found.', 404);
      db.prepare(
        `UPDATE product_reviews SET status = ?, admin_note = ?, moderated_by_admin_id = ?,
         moderated_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(parsed.status, parsed.admin_note, req.adminUser!.id, id);
      // The moderation state and its audit record must commit or roll back together.
      logAdminAction(req.adminUser, 'REVIEW_MODERATED', 'product_review', id, `${current.status} -> ${parsed.status}`);
    }).immediate();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(error instanceof Error ? error.message : 'Review moderation failed.', 409);
  }
  res.json({ok: true, id, status: parsed.status});
}

const ticketCreateSchema = z.object({
  order_number: z.string().trim().max(64).optional().default(''),
  category: z.enum(['general','order','payment','delivery','product','seller','account','other']),
  subject: z.string().trim().min(4).max(140),
  message: z.string().trim().min(10).max(5000),
});

export function createCustomerSupportTicket(req: Request, res: Response): void {
  if (setting('support_enabled', 'true') !== 'true') throw new HttpError('Customer support requests are temporarily unavailable.', 503);
  const parsed = ticketCreateSchema.parse(req.body);
  const userId = req.customerUser!.id;
  const maxOpen = Math.max(1, Math.min(30, Number(setting('support_max_open_tickets', '5')) || 5));
  const openCount = (db.prepare("SELECT COUNT(*) AS c FROM support_tickets WHERE user_id = ? AND status IN ('open','in_progress','waiting_customer')").get(userId) as {c: number}).c;
  if (openCount >= maxOpen) throw new HttpError(`You can have at most ${maxOpen} open support tickets at a time.`, 409);
  let orderId: number | null = null;
  if (parsed.order_number) {
    const order = db.prepare('SELECT id FROM orders WHERE order_number = ? AND user_id = ?').get(parsed.order_number, userId) as {id: number} | undefined;
    if (!order) throw new HttpError('The referenced order was not found in your account.', 404);
    orderId = order.id;
  }
  const ticketNumber = makePublicNumber('SUP');
  const id = db.transaction(() => {
    const insert = db.prepare(
      `INSERT INTO support_tickets(ticket_number, user_id, order_id, category, subject)
       VALUES (?, ?, ?, ?, ?)`
    ).run(ticketNumber, userId, orderId, parsed.category, parsed.subject);
    const ticketId = Number(insert.lastInsertRowid);
    db.prepare("INSERT INTO support_messages(ticket_id, sender_type, sender_id, body) VALUES (?, 'customer', ?, ?)").run(ticketId, userId, parsed.message);
    db.prepare("INSERT INTO support_ticket_events(ticket_id, from_status, to_status, note, actor_type, actor_id) VALUES (?, NULL, 'open', 'Ticket created', 'customer', ?)").run(ticketId, userId);
    return ticketId;
  })();
  res.status(201).json({ticket: {id, ticket_number: ticketNumber, status: 'open'}});
}

export function listCustomerSupportTickets(req: Request, res: Response): void {
  const items = db.prepare(
    `SELECT t.id, t.ticket_number, t.category, t.subject, t.priority, t.status, t.order_id,
            o.order_number, t.last_message_at, t.created_at,
            (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id AND m.is_internal = 0) AS message_count
     FROM support_tickets t LEFT JOIN orders o ON o.id = t.order_id
     WHERE t.user_id = ? ORDER BY t.last_message_at DESC, t.id DESC LIMIT 100`
  ).all(req.customerUser!.id);
  res.json({items});
}

function assertCustomerTicket(ticketId: number, userId: number) {
  const ticket = db.prepare('SELECT id, status FROM support_tickets WHERE id = ? AND user_id = ?').get(ticketId, userId) as {id: number; status: string} | undefined;
  if (!ticket) throw new HttpError('Support ticket not found.', 404);
  return ticket;
}

export function getCustomerSupportMessages(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid ticket ID.', 400);
  assertCustomerTicket(id, req.customerUser!.id);
  const messages = db.prepare(
    `SELECT id, sender_type, body, created_at FROM support_messages
     WHERE ticket_id = ? AND is_internal = 0 ORDER BY id ASC`
  ).all(id);
  res.json({messages});
}

const supportMessageSchema = z.object({body: z.string().trim().min(1).max(5000)});

export function addCustomerSupportMessage(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid ticket ID.', 400);
  const ticket = assertCustomerTicket(id, req.customerUser!.id);
  if (ticket.status === 'closed') throw new HttpError('This ticket is closed. Create a new ticket for additional help.', 409);
  const parsed = supportMessageSchema.parse(req.body);
  db.transaction(() => {
    db.prepare("INSERT INTO support_messages(ticket_id, sender_type, sender_id, body) VALUES (?, 'customer', ?, ?)").run(id, req.customerUser!.id, parsed.body);
    const nextStatus = ticket.status === 'resolved' ? 'open' : ticket.status;
    db.prepare("UPDATE support_tickets SET status = ?, last_message_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(nextStatus, id);
    if (nextStatus !== ticket.status) db.prepare("INSERT INTO support_ticket_events(ticket_id, from_status, to_status, note, actor_type, actor_id) VALUES (?, ?, ?, 'Customer reopened ticket with a reply', 'customer', ?)").run(id, ticket.status, nextStatus, req.customerUser!.id);
  })();
  res.status(201).json({ok: true});
}

const adminTicketFilter = z.object({
  status: z.enum(['all','open','in_progress','waiting_customer','resolved','closed']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export function listSupportAssignees(_req: Request, res: Response): void {
  const items = db.prepare(
    "SELECT id, name FROM users WHERE role IN ('admin','staff') AND is_blocked = 0 ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, name COLLATE NOCASE ASC, id ASC"
  ).all();
  res.json({items});
}

export function listAdminSupportTickets(req: Request, res: Response): void {
  const q = adminTicketFilter.parse(req.query);
  const where = q.status === 'all' ? '' : 'WHERE t.status = ?';
  const params = q.status === 'all' ? [] : [q.status];
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM support_tickets t ${where}`).get(...params) as {c: number}).c;
  const items = db.prepare(
    `SELECT t.id, t.ticket_number, t.category, t.subject, t.priority, t.status,
            t.assigned_admin_id, t.last_message_at, t.created_at, o.order_number,
            u.name AS customer_name, u.email AS customer_email, u.phone AS customer_phone,
            (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id) AS message_count
     FROM support_tickets t JOIN users u ON u.id = t.user_id
     LEFT JOIN orders o ON o.id = t.order_id ${where}
     ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,
              t.last_message_at DESC, t.id DESC LIMIT ? OFFSET ?`
  ).all(...params, q.limit, (q.page - 1) * q.limit);
  res.json({items, pagination: pagination(q.page, q.limit, total)});
}

export function getAdminSupportMessages(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid ticket ID.', 400);
  const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id);
  if (!ticket) throw new HttpError('Support ticket not found.', 404);
  const messages = db.prepare(
    'SELECT id, sender_type, sender_id, body, is_internal, created_at FROM support_messages WHERE ticket_id = ? ORDER BY id ASC'
  ).all(id);
  const events = db.prepare(
    'SELECT id, from_status, to_status, note, actor_type, created_at FROM support_ticket_events WHERE ticket_id = ? ORDER BY id ASC'
  ).all(id);
  res.json({ticket, messages, events, evidence: listEvidenceForCase('support_ticket', id)});
}

const adminTicketUpdateSchema = z.object({
  status: z.enum(['open','in_progress','waiting_customer','resolved','closed']).optional(),
  priority: z.enum(['normal','high','urgent']).optional(),
  assigned_admin_id: z.number().int().positive().nullable().optional(),
  note: z.string().trim().max(500).optional().default(''),
}).refine((v) => v.status !== undefined || v.priority !== undefined || v.assigned_admin_id !== undefined, 'At least one field must change.');

export function updateAdminSupportTicket(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid ticket ID.', 400);
  const parsed = adminTicketUpdateSchema.parse(req.body);
  try {
    db.transaction(() => {
      const existing = db.prepare('SELECT status FROM support_tickets WHERE id = ?').get(id) as {status: string} | undefined;
      if (!existing) throw new HttpError('Support ticket not found.', 404);
      if (parsed.assigned_admin_id !== undefined && parsed.assigned_admin_id !== null) {
        const staff = db.prepare("SELECT id FROM users WHERE id = ? AND role IN ('admin','staff') AND is_blocked = 0").get(parsed.assigned_admin_id);
        if (!staff) throw new HttpError('Assigned staff account is not active.', 400);
      }
      db.prepare(
        `UPDATE support_tickets SET status = COALESCE(?, status), priority = COALESCE(?, priority),
         assigned_admin_id = CASE WHEN ? = 1 THEN ? ELSE assigned_admin_id END, updated_at = datetime('now')
         WHERE id = ?`
      ).run(parsed.status ?? null, parsed.priority ?? null, parsed.assigned_admin_id !== undefined ? 1 : 0,
        parsed.assigned_admin_id ?? null, id);
      if (parsed.status && parsed.status !== existing.status) {
        db.prepare("INSERT INTO support_ticket_events(ticket_id, from_status, to_status, note, actor_type, actor_id) VALUES (?, ?, ?, ?, 'admin', ?)").run(id, existing.status, parsed.status, parsed.note, req.adminUser!.id);
      }
      logAdminAction(req.adminUser, 'SUPPORT_TICKET_UPDATED', 'support_ticket', id, JSON.stringify({status: parsed.status, priority: parsed.priority, assigned_admin_id: parsed.assigned_admin_id}));
    }).immediate();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(error instanceof Error ? error.message : 'Support ticket update failed.', 409);
  }
  res.json({ok: true});
}

export function addAdminSupportMessage(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid ticket ID.', 400);
  const parsed = z.object({body: z.string().trim().min(1).max(5000), internal_only: z.boolean().optional().default(false)}).parse(req.body);
  let committedNotice: {messageId:number;userId:number;email:string|null;phone:string|null;ticketNumber:string}|null = null;
  try {
    committedNotice = db.transaction(() => {
      const ticket = db.prepare(`SELECT t.id,t.ticket_number,t.user_id,u.email,u.phone FROM support_tickets t JOIN users u ON u.id=t.user_id WHERE t.id = ?`).get(id) as {id:number;ticket_number:string;user_id:number;email:string|null;phone:string|null}|undefined;
      if (!ticket) throw new HttpError('Support ticket not found.', 404);
      const inserted = db.prepare("INSERT INTO support_messages(ticket_id, sender_type, sender_id, body, is_internal) VALUES (?, 'admin', ?, ?, ?)").run(id, req.adminUser!.id, parsed.body, parsed.internal_only ? 1 : 0);
      db.prepare("UPDATE support_tickets SET last_message_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(id);
      logAdminAction(req.adminUser, parsed.internal_only ? 'SUPPORT_INTERNAL_NOTE' : 'SUPPORT_REPLY', 'support_ticket', id, 'Support message added.');
      return parsed.internal_only ? null : {messageId:Number(inserted.lastInsertRowid),userId:ticket.user_id,email:ticket.email,phone:ticket.phone,ticketNumber:ticket.ticket_number};
    }).immediate();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(error instanceof Error ? error.message : 'Support message could not be saved.', 409);
  }
  if (committedNotice) {
    const message = `There is a new reply on your Al Bazar support ticket ${committedNotice.ticketNumber}. Sign in to view it.`;
    if (committedNotice.email && notificationPreferenceAllows(committedNotice.userId,'support_updates','email')) enqueueNotification({channel:'email',recipient:committedNotice.email,subject:`Support ticket update: ${committedNotice.ticketNumber}`,message,templateCode:'support_reply',idempotencyKey:`support-reply:${committedNotice.messageId}:email`,preference:{userId:committedNotice.userId,purpose:'support_updates'}});
    if (committedNotice.phone && notificationPreferenceAllows(committedNotice.userId,'support_updates','sms')) enqueueNotification({channel:'sms',recipient:committedNotice.phone,message,templateCode:'support_reply',idempotencyKey:`support-reply:${committedNotice.messageId}:sms`,preference:{userId:committedNotice.userId,purpose:'support_updates'}});
  }
  res.status(201).json({ok: true});
}

const disputeCreateSchema = z.object({
  order_number: z.string().trim().min(3).max(64),
  order_item_id: z.number().int().positive().nullable().optional(),
  reason_code: z.enum(['not_received','damaged_item','missing_item','wrong_item','quality_issue','seller_conduct','other']),
  description: z.string().trim().min(10).max(3000),
  amount: z.number().finite().positive().max(100000000).optional(),
});

export function createCustomerDispute(req: Request, res: Response): void {
  if (setting('disputes_enabled', 'true') !== 'true') throw new HttpError('Dispute submissions are currently disabled.', 503);
  const parsed = disputeCreateSchema.parse(req.body);
  const userId = req.customerUser!.id;
  const order = db.prepare(
    `SELECT o.id, COALESCE((SELECT MAX(h.created_at) FROM order_status_history h WHERE h.order_id = o.id AND h.status = 'delivered'), o.updated_at) AS delivered_at
     FROM orders o WHERE o.order_number = ? AND o.user_id = ? AND o.status = 'delivered'`
  ).get(parsed.order_number, userId) as {id: number; delivered_at: string} | undefined;
  if (!order) throw new HttpError('Disputes are available only for your delivered orders.', 409);
  const windowDays = Math.max(1, Math.min(180, Number(setting('dispute_window_days', '14')) || 14));
  const age = Date.now() - new Date(order.delivered_at).getTime();
  if (!Number.isFinite(age) || age > windowDays * 86400000) throw new HttpError('The dispute submission window has expired.', 409);
  let shopId: number | null = null;
  let sellerId: number | null = null;
  if (parsed.order_item_id) {
    const item = db.prepare(
      `SELECT COALESCE(oi.shop_id, p.shop_id) AS shop_id, sh.seller_id
       FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
       LEFT JOIN shops sh ON sh.id = COALESCE(oi.shop_id, p.shop_id)
       WHERE oi.id = ? AND oi.order_id = ?`
    ).get(parsed.order_item_id, order.id) as {shop_id: number | null; seller_id: number | null} | undefined;
    if (!item) throw new HttpError('Selected item does not belong to this order.', 400);
    shopId = item.shop_id;
    sellerId = item.seller_id;
  }
  const amountMinor = parsed.amount === undefined ? null : toMinorUnits(parsed.amount);
  const disputeNumber = makePublicNumber('DSP');
  const id = db.transaction(() => {
    const active = db.prepare(
      `SELECT id FROM order_disputes WHERE order_id = ? AND customer_user_id = ?
       AND status NOT IN ('resolved_customer','resolved_seller','rejected','withdrawn')
       AND COALESCE(order_item_id, 0) = COALESCE(?, 0)`
    ).get(order.id, userId, parsed.order_item_id ?? null);
    if (active) throw new HttpError('An active dispute already exists for this order item.', 409);
    const result = db.prepare(
      `INSERT INTO order_disputes(dispute_number, order_id, order_item_id, customer_user_id,
       shop_id, seller_id, reason_code, description, amount_minor)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(disputeNumber, order.id, parsed.order_item_id ?? null, userId, shopId, sellerId, parsed.reason_code, parsed.description, amountMinor);
    return Number(result.lastInsertRowid);
  })();
  res.status(201).json({dispute: {id, dispute_number: disputeNumber, status: 'open'}});
}

export function listCustomerDisputes(req: Request, res: Response): void {
  const items = db.prepare(
    `SELECT d.id, d.dispute_number, d.order_id, d.reason_code, d.description, d.amount_minor,
            d.status, d.seller_reply, d.created_at, d.updated_at, o.order_number,
            sh.name AS shop_name
     FROM order_disputes d JOIN orders o ON o.id = d.order_id
     LEFT JOIN shops sh ON sh.id = d.shop_id
     WHERE d.customer_user_id = ? ORDER BY d.created_at DESC, d.id DESC LIMIT 100`
  ).all(req.customerUser!.id) as Array<Record<string, any>>;
  res.json({items: items.map((item) => ({...item, evidence: listEvidenceForCase('order_dispute', Number(item.id))}))});
}

export function listSellerReviews(req: Request, res: Response): void {
  const shopId = req.sellerShop?.id;
  if (!shopId) throw new HttpError('Seller shop not found.', 404);
  const items = db.prepare(
    `SELECT r.id, r.rating, r.title, r.review_text, r.seller_response,
            r.seller_responded_at, r.created_at, p.name AS product_name,
            u.name AS customer_name, o.order_number
     FROM product_reviews r JOIN products p ON p.id = r.product_id
     JOIN users u ON u.id = r.user_id JOIN orders o ON o.id = r.order_id
     WHERE r.shop_id = ? AND r.seller_id = ? AND r.status = 'published'
     ORDER BY r.created_at DESC, r.id DESC LIMIT 100`
  ).all(shopId, req.sellerUser!.id);
  res.json({items});
}

export function replySellerReview(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid review ID.', 400);
  const parsed = z.object({seller_response: z.string().trim().min(10).max(1500)}).parse(req.body);
  const review = db.prepare(
    `SELECT seller_response FROM product_reviews
     WHERE id = ? AND shop_id = ? AND seller_id = ? AND status = 'published'`
  ).get(id, req.sellerShop?.id ?? 0, req.sellerUser!.id) as {seller_response: string} | undefined;
  if (!review) throw new HttpError('Published review not found for this shop.', 404);
  if (review.seller_response) throw new HttpError('A seller response has already been recorded.', 409);
  try {
    db.prepare(
      `UPDATE product_reviews SET seller_response = ?, seller_responded_at = datetime('now'),
       updated_at = datetime('now') WHERE id = ?`
    ).run(parsed.seller_response, id);
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : 'Unable to save seller response.', 409);
  }
  res.status(201).json({ok: true});
}

export function listSellerDisputes(req: Request, res: Response): void {
  const shopId = req.sellerShop?.id;
  if (!shopId) throw new HttpError('Seller shop not found.', 404);
  const items = db.prepare(
    `SELECT d.id, d.dispute_number, d.order_id, d.order_item_id, d.reason_code,
            d.description, d.amount_minor, d.status, d.created_at, d.updated_at,
            o.order_number, u.name AS customer_name
     FROM order_disputes d JOIN orders o ON o.id = d.order_id
     JOIN users u ON u.id = d.customer_user_id
     WHERE d.shop_id = ? AND d.seller_id = ? ORDER BY d.created_at DESC, d.id DESC LIMIT 100`
  ).all(shopId, req.sellerUser!.id) as Array<Record<string, any>>;
  res.json({items: items.map((item) => ({...item, evidence: listEvidenceForCase('order_dispute', Number(item.id))}))});
}

export function replySellerDispute(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid dispute ID.', 400);
  const body = z.object({seller_reply: z.string().trim().min(10).max(2000)}).parse(req.body);
  const dispute = db.prepare('SELECT status, seller_reply FROM order_disputes WHERE id = ? AND shop_id = ? AND seller_id = ?')
    .get(id, req.sellerShop?.id ?? 0, req.sellerUser!.id) as {status: string; seller_reply: string} | undefined;
  if (!dispute) throw new HttpError('Dispute not found for this shop.', 404);
  if (!['open','under_review','awaiting_seller'].includes(dispute.status)) throw new HttpError('This dispute is not accepting seller responses.', 409);
  if (dispute.seller_reply) throw new HttpError('A seller response has already been recorded.', 409);
  try {
    db.prepare("UPDATE order_disputes SET seller_reply = ?, seller_replied_at = datetime('now'), status = 'under_review', updated_at = datetime('now') WHERE id = ?")
      .run(body.seller_reply, id);
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : 'Unable to record seller response.', 409);
  }
  res.status(201).json({ok: true});
}

const adminDisputeFilter = z.object({
  status: z.enum(['all','open','under_review','awaiting_customer','awaiting_seller','resolved_customer','resolved_seller','rejected','withdrawn']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export function listAdminDisputes(req: Request, res: Response): void {
  const q = adminDisputeFilter.parse(req.query);
  const where = q.status === 'all' ? '' : 'WHERE d.status = ?';
  const params = q.status === 'all' ? [] : [q.status];
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM order_disputes d ${where}`).get(...params) as {c: number}).c;
  const items = db.prepare(
    `SELECT d.*, o.order_number, o.status AS order_status, u.name AS customer_name,
            u.email AS customer_email, sh.name AS shop_name
     FROM order_disputes d JOIN orders o ON o.id = d.order_id
     JOIN users u ON u.id = d.customer_user_id LEFT JOIN shops sh ON sh.id = d.shop_id
     ${where} ORDER BY CASE d.status WHEN 'open' THEN 0 WHEN 'under_review' THEN 1 ELSE 2 END,
     d.created_at ASC, d.id ASC LIMIT ? OFFSET ?`
  ).all(...params, q.limit, (q.page - 1) * q.limit) as Array<Record<string, any>>;
  res.json({items: items.map((item) => ({...item, evidence: listEvidenceForCase('order_dispute', Number(item.id))})), pagination: pagination(q.page, q.limit, total)});
}

const adminDisputeUpdateSchema = z.object({
  status: z.enum(['under_review','awaiting_customer','awaiting_seller','resolved_customer','resolved_seller','rejected']),
  resolution_note: z.string().trim().max(2000).optional().default(''),
});

export function updateAdminDispute(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid dispute ID.', 400);
  const parsed = adminDisputeUpdateSchema.parse(req.body);
  try {
    db.transaction(() => {
      const result = db.prepare(
        `UPDATE order_disputes SET status = ?, resolution_note = ?, reviewed_by_admin_id = ?,
         reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(parsed.status, parsed.resolution_note, req.adminUser!.id, id);
      if (result.changes === 0) throw new HttpError('Dispute not found.', 404);
      logAdminAction(req.adminUser, 'DISPUTE_UPDATED', 'order_dispute', id, parsed.status);
    }).immediate();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(error instanceof Error ? error.message : 'Dispute update failed.', 409);
  }
  res.json({ok: true, id, status: parsed.status});
}

export function listAdminRiskFlags(req: Request, res: Response): void {
  const {page, limit, offset} = pageQuery(req);
  const status = typeof req.query.status === 'string' ? req.query.status : 'open';
  if (!['all','open','reviewing','cleared','confirmed'].includes(status)) throw new HttpError('Invalid risk status.', 400);
  const where = status === 'all' ? '' : 'WHERE r.status = ?';
  const params = status === 'all' ? [] : [status];
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM risk_flags r ${where}`).get(...params) as {c: number}).c;
  const items = db.prepare(
    `SELECT r.*, u.name AS user_name, u.email AS user_email, o.order_number
     FROM risk_flags r LEFT JOIN users u ON u.id = r.user_id LEFT JOIN orders o ON o.id = r.order_id
     ${where} ORDER BY CASE r.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
     r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`
  ).all(...params, limit, offset);
  res.json({items, pagination: pagination(page, limit, total)});
}

const riskReviewSchema = z.object({
  status: z.enum(['reviewing','cleared','confirmed','open']),
  review_note: z.string().trim().max(1000).optional().default(''),
});

export function reviewRiskFlag(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid risk record ID.', 400);
  const parsed = riskReviewSchema.parse(req.body);
  try {
    db.transaction(() => {
      const existing = db.prepare('SELECT status FROM risk_flags WHERE id = ?').get(id) as {status: string} | undefined;
      if (!existing) throw new HttpError('Risk record not found.', 404);
      db.prepare(
        `UPDATE risk_flags SET status = ?, review_note = ?, reviewed_by_admin_id = ?,
         reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(parsed.status, parsed.review_note, req.adminUser!.id, id);
      logAdminAction(req.adminUser, 'RISK_FLAG_REVIEWED', 'risk_flag', id, `${existing.status} -> ${parsed.status}`);
    }).immediate();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(error instanceof Error ? error.message : 'Risk review update failed.', 409);
  }
  res.json({ok: true, id, status: parsed.status});
}

const manualRiskSchema = z.object({
  severity: z.enum(['low','medium','high','critical']),
  entity_type: z.enum(['user','order','seller','phone']),
  entity_id: z.string().trim().min(1).max(120),
  user_id: z.number().int().positive().nullable().optional(),
  order_id: z.number().int().positive().nullable().optional(),
  signal_code: z.string().trim().min(3).max(80),
  details: z.string().trim().min(5).max(1000),
});

export function createManualRiskFlag(req: Request, res: Response): void {
  const parsed = manualRiskSchema.parse(req.body);
  if (parsed.entity_type === 'phone' && normalizeRiskPhone(parsed.entity_id).length < 7) {
    throw new HttpError('A phone risk record requires at least seven digits.', 400);
  }
  const storedEntityId = parsed.entity_type === 'phone' ? hashRiskPhone(parsed.entity_id) : parsed.entity_id;
  const riskDetails = parsed.entity_type === 'phone'
    ? {note: parsed.details, phone_hint: `••••${normalizeRiskPhone(parsed.entity_id).slice(-4)}`}
    : {note: parsed.details};
  const dedupeKey = crypto.createHash('sha256').update(`manual|${req.adminUser!.id}|${parsed.entity_type}|${storedEntityId}|${parsed.signal_code}|${Date.now()}`).digest('hex');
  let id = 0;
  try {
    db.transaction(() => {
      if (parsed.user_id && !db.prepare('SELECT id FROM users WHERE id = ?').get(parsed.user_id)) throw new HttpError('Referenced user does not exist.', 400);
      if (parsed.order_id && !db.prepare('SELECT id FROM orders WHERE id = ?').get(parsed.order_id)) throw new HttpError('Referenced order does not exist.', 400);
      const result = db.prepare(
        `INSERT INTO risk_flags(dedupe_key, source, signal_code, severity, entity_type, entity_id, user_id, order_id, details_json)
         VALUES (?, 'manual', ?, ?, ?, ?, ?, ?, ?)`
      ).run(dedupeKey, parsed.signal_code, parsed.severity, parsed.entity_type, storedEntityId,
        parsed.user_id ?? null, parsed.order_id ?? null, JSON.stringify(riskDetails));
      id = Number(result.lastInsertRowid);
      logAdminAction(req.adminUser, 'RISK_FLAG_CREATED', 'risk_flag', id, parsed.signal_code);
    }).immediate();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(error instanceof Error ? error.message : 'Risk record could not be created.', 409);
  }
  res.status(201).json({id});
}

export function getTrustSafetyOverview(_req: Request, res: Response): void {
  const countable = new Set(['product_reviews', 'support_tickets', 'order_disputes', 'risk_flags']);
  const count = (table: string, where = '') => {
    if (!countable.has(table)) throw new Error(`Table not allowed in overview counts: ${table}`);
    return (db.prepare(`SELECT COUNT(*) AS c FROM ${table} ${where}`).get() as {c: number}).c;
  };
  res.json({
    reviews: {pending: count('product_reviews', "WHERE status = 'pending'"), published: count('product_reviews', "WHERE status = 'published'"), total: count('product_reviews')},
    support: {open: count('support_tickets', "WHERE status IN ('open','in_progress','waiting_customer')"), urgent: count('support_tickets', "WHERE priority = 'urgent' AND status NOT IN ('resolved','closed')"), total: count('support_tickets')},
    disputes: {open: count('order_disputes', "WHERE status IN ('open','under_review','awaiting_customer','awaiting_seller')"), total: count('order_disputes')},
    risk: {open: count('risk_flags', "WHERE status IN ('open','reviewing')"), critical: count('risk_flags', "WHERE severity = 'critical' AND status IN ('open','reviewing')"), total: count('risk_flags')},
  });
}

