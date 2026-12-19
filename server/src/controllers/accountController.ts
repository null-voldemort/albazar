import bcrypt from 'bcrypt';
import type {Request, Response} from 'express';
import {z} from 'zod';
import {config} from '../config.ts';
import db from '../db/database.ts';
import {setAuthCookie} from '../middleware/auth.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {parsePositiveIntId, signJwt} from '../utils/crypto.ts';
import {normalizeBdPhone} from '../utils/phone.ts';
import {getSettingMap} from '../utils/orderCalc.ts';
import {createAuthSession, revokeAllAuthSessions} from '../services/authSessions.ts';
import {releaseCouponRedemptionForOrder} from '../services/couponRedemptions.ts';

const profileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().optional().or(z.literal('')),
  phone: z.string().trim().max(25).optional().or(z.literal('')),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128)
    .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
      message: 'Password must include at least one letter and one number.',
    }),
});

const addressSchema = z.object({
  label: z.string().trim().min(1).max(40).default('Home'),
  recipient_name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(6).max(25),
  zone_id: z.number().int().positive(),
  full_address: z.string().trim().min(5).max(500),
  is_default: z.boolean().optional().default(false),
});

export function getProfile(req: Request, res: Response): void {
  const user = db
    .prepare('SELECT id, name, email, phone, created_at FROM users WHERE id = ?')
    .get(req.customerUser!.id);
  const addresses = db
    .prepare(
      `SELECT a.*, dz.name as zone_name
       FROM addresses a
       LEFT JOIN delivery_zones dz ON dz.id = a.zone_id
       WHERE a.user_id = ?
       ORDER BY a.is_default DESC, a.id DESC`
    )
    .all(req.customerUser!.id);
  res.json({user, addresses});
}

export function updateProfile(req: Request, res: Response): void {
  const parsed = profileSchema.parse(req.body);
  const email = parsed.email ? parsed.email.toLowerCase() : null;
  let phone: string | null = null;
  if (parsed.phone && parsed.phone.trim()) {
    phone = normalizeBdPhone(parsed.phone);
    if (!phone) {
      throw new HttpError(
        'Please enter a valid 11-digit Bangladeshi mobile number (01XXXXXXXXX).',
        400
      );
    }
  }
  if (!email && !phone) {
    throw new HttpError('Keep at least an email or mobile number on your profile.', 400);
  }
  const userId = req.customerUser!.id;

  if (email) {
    const dup = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?')
      .get(email, userId);
    if (dup) throw new HttpError('Email is already used by another account.', 409);
  }
  if (phone) {
    const dup = db
      .prepare('SELECT id FROM users WHERE phone = ? AND id != ?')
      .get(phone, userId);
    if (dup) throw new HttpError('Phone number is already used by another account.', 409);
  }

  db.prepare(
    "UPDATE users SET name = ?, email = ?, phone = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(parsed.name, email, phone, userId);

  const updated = db
    .prepare('SELECT id, name, email, phone, role FROM users WHERE id = ?')
    .get(userId);
  res.json({user: updated});
}

export async function changePassword(req: Request, res: Response): Promise<void> {
  const parsed = passwordSchema.parse(req.body);
  const userId = req.customerUser!.id;
  const row = db
    .prepare('SELECT password_hash, COALESCE(token_version, 1) as token_version FROM users WHERE id = ?')
    .get(userId) as {password_hash: string; token_version: number};

  const valid = await bcrypt.compare(parsed.currentPassword, row.password_hash);
  if (!valid) {
    throw new HttpError('Current password is incorrect.', 400);
  }

  const nextVersion = row.token_version + 1;
  const hash = await bcrypt.hash(parsed.newPassword, 12);
  db.prepare(
    "UPDATE users SET password_hash = ?, token_version = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(hash, nextVersion, userId);

  await revokeAllAuthSessions('customer', userId, 'password_change');
  const sid = await createAuthSession('customer', userId, nextVersion, req, 'password_changed');
  const token = signJwt({
    sub: userId,
    role: 'customer',
    tokenType: 'customer',
    tv: nextVersion,
    sid,
  });
  setAuthCookie(res, req, config.customerCookieName, token);

  res.json({message: 'Password updated successfully.'});
}

export function createAddress(req: Request, res: Response): void {
  const parsed = addressSchema.parse(req.body);
  const normalizedPhone = normalizeBdPhone(parsed.phone);
  if (!normalizedPhone) {
    throw new HttpError(
      'Please enter a valid 11-digit Bangladeshi mobile number (01XXXXXXXXX).',
      400
    );
  }
  const userId = req.customerUser!.id;

  const zone = db
    .prepare('SELECT id FROM delivery_zones WHERE id = ? AND is_active = 1')
    .get(parsed.zone_id);
  if (!zone) {
    throw new HttpError('Selected delivery area is invalid.', 400);
  }

  const tx = db.transaction(() => {
    if (parsed.is_default) {
      db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(userId);
    }
    const existingCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM addresses WHERE user_id = ?')
        .get(userId) as {c: number}
    ).c;

    const makeDefault = parsed.is_default || existingCount === 0 ? 1 : 0;
    const resInsert = db
      .prepare(
        `INSERT INTO addresses (user_id, label, recipient_name, phone, zone_id, full_address, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        parsed.label,
        parsed.recipient_name,
        normalizedPhone,
        parsed.zone_id,
        parsed.full_address,
        makeDefault
      );
    return Number(resInsert.lastInsertRowid);
  });

  const newId = tx();
  const address = db
    .prepare(
      `SELECT a.*, dz.name as zone_name
       FROM addresses a LEFT JOIN delivery_zones dz ON dz.id = a.zone_id
       WHERE a.id = ?`
    )
    .get(newId);
  res.status(201).json({address});
}

export function updateAddress(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid address ID.', 400);
  const parsed = addressSchema.parse(req.body);
  const normalizedPhone = normalizeBdPhone(parsed.phone);
  if (!normalizedPhone) {
    throw new HttpError(
      'Please enter a valid 11-digit Bangladeshi mobile number (01XXXXXXXXX).',
      400
    );
  }
  const userId = req.customerUser!.id;

  const existing = db
    .prepare('SELECT id FROM addresses WHERE id = ? AND user_id = ?')
    .get(id, userId);
  if (!existing) throw new HttpError('Address not found.', 404);

  const tx = db.transaction(() => {
    if (parsed.is_default) {
      db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(userId);
    }
    db.prepare(
      `UPDATE addresses
       SET label = ?, recipient_name = ?, phone = ?, zone_id = ?, full_address = ?, is_default = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      parsed.label,
      parsed.recipient_name,
      normalizedPhone,
      parsed.zone_id,
      parsed.full_address,
      parsed.is_default ? 1 : 0,
      id,
      userId
    );
  });
  tx();

  const address = db
    .prepare(
      `SELECT a.*, dz.name as zone_name
       FROM addresses a LEFT JOIN delivery_zones dz ON dz.id = a.zone_id
       WHERE a.id = ?`
    )
    .get(id);
  res.json({address});
}

export function deleteAddress(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid address ID.', 400);
  const result = db
    .prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?')
    .run(id, req.customerUser!.id);
  if (result.changes === 0) throw new HttpError('Address not found.', 404);
  res.json({ok: true});
}

export function listOrders(req: Request, res: Response): void {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(30, Math.max(1, Number(req.query.limit) || 10));
  const offset = (page - 1) * limit;
  const userId = req.customerUser!.id;

  const total = (
    db
      .prepare('SELECT COUNT(*) as c FROM orders WHERE user_id = ?')
      .get(userId) as {c: number}
  ).c;

  const orders = db
    .prepare(
      `SELECT id, order_number, status, payment_method, cash_collected,
              subtotal, discount_amount, delivery_charge, total_amount,
              delivery_zone_name, delivery_time_slot, created_at
       FROM orders
       WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`
    )
    .all(userId, limit, offset);

  res.json({
    items: orders,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
}

export function getOrderDetail(req: Request, res: Response): void {
  const orderNumber = String(req.params.orderNumber || '').trim();
  const order = db
    .prepare('SELECT * FROM orders WHERE order_number = ? AND user_id = ?')
    .get(orderNumber, req.customerUser!.id) as any;

  if (!order) throw new HttpError('Order not found.', 404);

  const items = db
    .prepare('SELECT * FROM order_items WHERE order_id = ?')
    .all(order.id);
  const history = db
    .prepare(
      'SELECT status, note, created_at FROM order_status_history WHERE order_id = ? ORDER BY id ASC'
    )
    .all(order.id);

  res.json({order: {...order, items, history}});
}

export function cancelOrder(req: Request, res: Response): void {
  const orderNumber = String(req.params.orderNumber || '').trim();
  const userId = req.customerUser!.id;

  const tx = db.transaction(() => {
    const order = db
      .prepare('SELECT id, status, payment_method FROM orders WHERE order_number = ? AND user_id = ?')
      .get(orderNumber, userId) as {id: number; status: string; payment_method: string} | undefined;

    if (!order) throw new HttpError('Order not found.', 404);
    if (order.status !== 'pending') {
      throw new HttpError(
        'Orders can only be cancelled while still pending confirmation.',
        400
      );
    }

    const paidAdvance = db.prepare("SELECT 1 FROM payment_intents WHERE order_id = ? AND status = 'paid'").get(order.id);
    if (paidAdvance) throw new HttpError('This order has a verified payment. Submit a refund request instead of cancelling it.', 409);
    const items = db
      .prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?')
      .all(order.id) as Array<{product_id: number | null; quantity: number}>;

    const stockTrackingEnabled = getSettingMap().stock_tracking_enabled !== 'false';
    const restoreStockStmt = db.prepare(
      'UPDATE products SET stock_quantity = stock_quantity + ?, sales_count = MAX(0, sales_count - ?) WHERE id = ?'
    );
    const restoreSalesStmt = db.prepare(
      'UPDATE products SET sales_count = MAX(0, sales_count - ?) WHERE id = ?'
    );

    for (const item of items) {
      if (!item.product_id) continue;
      if (stockTrackingEnabled) restoreStockStmt.run(item.quantity, item.quantity, item.product_id);
      else restoreSalesStmt.run(item.quantity, item.product_id);
    }

    db.prepare("UPDATE payment_intents SET status = 'cancelled', updated_at = datetime('now') WHERE order_id = ? AND status IN ('awaiting_reference','review_required','rejected')").run(order.id);
    db.prepare(`INSERT INTO payment_intent_events (payment_intent_id, event_type, actor_type, actor_user_id, note)
      SELECT id, 'cancelled', 'customer', ?, 'Order cancelled by customer.' FROM payment_intents WHERE order_id = ? AND status = 'cancelled'`).run(userId, order.id);
    db.prepare(
      "UPDATE orders SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?"
    ).run(order.id);
    releaseCouponRedemptionForOrder(order.id);

    db.prepare(
      `INSERT INTO order_status_history (order_id, status, note, changed_by)
       VALUES (?, 'cancelled', 'Cancelled by customer', ?)`
    ).run(order.id, req.customerUser!.name);
  });

  tx.immediate();
  res.json({ok: true, status: 'cancelled'});
}

export function reorderItems(req: Request, res: Response): void {
  const orderNumber = String(req.params.orderNumber || '').trim();
  const userId = req.customerUser!.id;

  const order = db
    .prepare('SELECT id FROM orders WHERE order_number = ? AND user_id = ?')
    .get(orderNumber, userId) as {id: number} | undefined;
  if (!order) throw new HttpError('Order not found.', 404);

  const items = db
    .prepare('SELECT product_id, product_name, quantity FROM order_items WHERE order_id = ?')
    .all(order.id) as Array<{
    product_id: number | null;
    product_name: string;
    quantity: number;
  }>;

  const skipped: string[] = [];
  let addedCount = 0;

  const tx = db.transaction(() => {
    for (const item of items) {
      if (!item.product_id) {
        skipped.push(item.product_name);
        continue;
      }
      const prod = db
        .prepare(
          'SELECT id, stock_quantity, is_active FROM products WHERE id = ?'
        )
        .get(item.product_id) as
        | {id: number; stock_quantity: number; is_active: number}
        | undefined;
      if (!prod || prod.is_active !== 1 || prod.stock_quantity <= 0) {
        skipped.push(item.product_name);
        continue;
      }

      const existing = db
        .prepare(
          'SELECT quantity FROM cart_items WHERE user_id = ? AND product_id = ?'
        )
        .get(userId, prod.id) as {quantity: number} | undefined;

      const targetQty = Math.min(
        prod.stock_quantity,
        (existing?.quantity || 0) + item.quantity
      );
      db.prepare(
        `INSERT INTO cart_items (user_id, product_id, quantity, updated_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(user_id, product_id) DO UPDATE SET
           quantity = excluded.quantity,
           updated_at = datetime('now')`
      ).run(userId, prod.id, targetQty);
      addedCount++;
    }
  });
  tx();

  res.json({addedCount, skipped});
}
