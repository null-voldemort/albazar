import crypto from 'crypto';
import type {Request, Response} from 'express';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {parsePositiveIntId} from '../utils/crypto.ts';
import {toMinorUnits} from '../utils/orderCalc.ts';
import {recordRefundRiskSignals} from '../services/risk.ts';
import {createRefundRequest, getRefundRequestsForOrder, reviewRefundRequest} from '../services/refunds.ts';

const refundRequestSchema = z.object({
  amount: z.number().finite().positive().max(100000000)
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-7, 'Amount supports at most two decimal places.'),
  reason_code: z.enum(['damaged_item','missing_item','wrong_item','quality_issue','delivery_issue','other']),
  customer_note: z.string().trim().max(1000).optional().default(''),
});

export function createCustomerRefundRequest(req: Request, res: Response): void {
  const orderNumber = String(req.params.orderNumber || '').trim();
  if (!orderNumber || orderNumber.length > 64) throw new HttpError('Invalid order number.', 400);
  const userId = req.customerUser!.id;
  const order = db.prepare('SELECT id FROM orders WHERE order_number = ? AND user_id = ?').get(orderNumber, userId) as {id: number} | undefined;
  if (!order) throw new HttpError('Order not found.', 404);
  const parsed = refundRequestSchema.parse(req.body);
  const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();
  if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    throw new HttpError('Idempotency-Key must contain 16–128 safe characters.', 400);
  }
  let amountMinor: number;
  try {
    amountMinor = toMinorUnits(parsed.amount);
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : 'Invalid refund amount.', 400);
  }
  const requestHash = crypto.createHash('sha256').update(JSON.stringify({orderId: order.id, userId, amountMinor, reasonCode: parsed.reason_code, customerNote: parsed.customer_note})).digest('hex');
  try {
    const requestId = createRefundRequest({
      orderId: order.id,
      userId,
      amountMinor,
      reasonCode: parsed.reason_code,
      customerNote: parsed.customer_note,
      idempotencyKey,
      requestHash,
    });
    try { recordRefundRiskSignals(requestId); } catch { /* Risk telemetry must not affect a committed refund request. */ }
    const refund = db.prepare('SELECT id, refund_number, amount_minor, currency_code, status, requested_at FROM order_refund_requests WHERE id = ?').get(requestId);
    res.status(201).json({refund});
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : 'Unable to submit refund request.', 409);
  }
}

export function listCustomerRefundRequests(req: Request, res: Response): void {
  const orderNumber = String(req.params.orderNumber || '').trim();
  const order = db.prepare('SELECT id FROM orders WHERE order_number = ? AND user_id = ?').get(orderNumber, req.customerUser!.id) as {id: number} | undefined;
  if (!order) throw new HttpError('Order not found.', 404);
  res.json({items: getRefundRequestsForOrder(order.id)});
}

const adminRefundFilter = z.object({
  status: z.enum(['all','requested','approved','rejected','paid']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export function listAdminRefundRequests(req: Request, res: Response): void {
  const parsed = adminRefundFilter.parse(req.query);
  const where = parsed.status === 'all' ? '' : 'WHERE r.status = ?';
  const params = parsed.status === 'all' ? [] : [parsed.status];
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM order_refund_requests r ${where}`).get(...params) as {c: number}).c;
  const items = db.prepare(
    `SELECT r.id, r.refund_number, r.order_id, r.amount_minor, r.currency_code, r.reason_code,
            r.customer_note, r.status, r.admin_note, r.refund_method, r.external_reference,
            r.requested_at, r.reviewed_at, r.paid_at,
            o.order_number, o.customer_name, o.customer_phone, o.status AS order_status,
            u.name AS account_name, u.email AS account_email
     FROM order_refund_requests r JOIN orders o ON o.id = r.order_id
     LEFT JOIN users u ON u.id = r.user_id
     ${where}
     ORDER BY CASE r.status WHEN 'requested' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
              r.requested_at ASC, r.id ASC LIMIT ? OFFSET ?`
  ).all(...params, parsed.limit, (parsed.page - 1) * parsed.limit);
  res.json({items, pagination: {page: parsed.page, limit: parsed.limit, total, totalPages: Math.max(1, Math.ceil(total / parsed.limit))}});
}

const adminRefundReviewSchema = z.object({
  action: z.enum(['approve','reject','mark_paid']),
  admin_note: z.string().trim().max(500).optional().default(''),
  refund_method: z.enum(['cash','bank_transfer','mobile_financial_service']).optional(),
  external_reference: z.string().trim().min(3).max(120).optional(),
}).superRefine((value, ctx) => {
  if (value.action === 'mark_paid' && !value.refund_method) {
    ctx.addIssue({code: 'custom', path: ['refund_method'], message: 'Refund method is required.'});
  }
  if (value.action === 'mark_paid' && !value.external_reference) {
    ctx.addIssue({code: 'custom', path: ['external_reference'], message: 'A transfer reference is required.'});
  }
});

export function reviewAdminRefundRequest(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid refund request ID.', 400);
  const parsed = adminRefundReviewSchema.parse(req.body);
  const admin = req.adminUser!;
  try {
    const status = reviewRefundRequest({
      requestId: id,
      action: parsed.action,
      adminId: admin.id,
      adminName: admin.name,
      adminNote: parsed.admin_note,
      refundMethod: parsed.refund_method,
      externalReference: parsed.external_reference,
    });
    res.json({ok: true, id, status});
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : 'Unable to update refund request.', 409);
  }
}
