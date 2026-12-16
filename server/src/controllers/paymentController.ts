import crypto from 'crypto';
import type {Request, Response} from 'express';
import {z} from 'zod';
import {config} from '../config.ts';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {getCustomerPaymentIntent, listAdminPaymentIntents, reviewPaymentIntent, submitCustomerPaymentReference, verifyPaymentBySignedEvent, getPaymentProviderStatus} from '../services/payments.ts';
import {getNotificationConfiguration, listNotificationOutbox, retryNotification} from '../services/notifications.ts';
import {getPaymentGatewayReadiness} from '../services/paymentProviders.ts';

export function getCustomerPayment(req: Request, res: Response): void {
  const orderNumber = String(req.params.orderNumber || '').trim();
  if (!orderNumber || orderNumber.length > 64) throw new HttpError('Invalid order number.', 400);
  const payment = getCustomerPaymentIntent(orderNumber, req.customerUser!.id);
  if (!payment) throw new HttpError('Payment request not found.', 404);
  res.json({payment});
}

const customerReferenceSchema = z.object({reference: z.string().trim().min(4).max(100), note: z.string().trim().max(300).optional().default('')});
export function submitCustomerPayment(req: Request, res: Response): void {
  const parsed = customerReferenceSchema.parse(req.body);
  const orderNumber = String(req.params.orderNumber || '').trim();
  if (!orderNumber || orderNumber.length > 64) throw new HttpError('Invalid order number.', 400);
  try {
    const id = submitCustomerPaymentReference({orderNumber, userId: req.customerUser!.id, reference: parsed.reference, note: parsed.note});
    res.status(202).json({ok: true, paymentIntentId: id, status: 'review_required'});
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : 'Could not submit payment reference.', 409);
  }
}

export function listPayments(req: Request, res: Response): void {
  const status = String(req.query.status || 'all');
  if (!['all','awaiting_reference','review_required','paid','rejected','cancelled'].includes(status)) throw new HttpError('Invalid payment status filter.', 400);
  const page = Math.max(1, Math.min(100000, Number(req.query.page) || 1));
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 20));
  res.json(listAdminPaymentIntents(status, page, limit));
}

const reviewSchema = z.object({action: z.enum(['verify','reject']), note: z.string().trim().max(500).optional().default('')}).refine((value) => value.action !== 'reject' || value.note.length >= 3, {message: 'A rejection reason of at least three characters is required.', path: ['note']});
export function reviewPayment(req: Request, res: Response): void {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError('Invalid payment request ID.', 400);
  const parsed = reviewSchema.parse(req.body);
  try {
    const status = reviewPaymentIntent({intentId: id, action: parsed.action, adminId: req.adminUser!.id, adminName: req.adminUser!.name, note: parsed.note});
    res.json({ok: true, status});
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : 'Payment review failed.', 409);
  }
}

function constantTimeHexMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(actual, 'hex');
  return a.length === 32 && b.length === 32 && crypto.timingSafeEqual(a, b);
}

const paymentWebhookSchema = z.object({
  event_id: z.string().min(8).max(160),
  order_number: z.string().trim().min(3).max(64),
  reference: z.string().trim().min(4).max(100),
  amount_minor: z.number().int().positive().safe(),
  currency_code: z.string().regex(/^[A-Za-z]{3}$/),
  event_type: z.literal('payment.confirmed'),
});

export function receivePaymentWebhook(req: Request, res: Response): void {
  if (!config.paymentWebhookSecret) throw new HttpError('Payment event receiver is not configured.', 503);
  const enabled = db.prepare("SELECT value FROM settings WHERE key = 'payment_webhooks_enabled'").get() as {value: string} | undefined;
  if (enabled?.value !== 'true') throw new HttpError('Payment event receiver is disabled.', 503);
  const rawBody = (req as Request & {rawBody?: Buffer}).rawBody;
  const timestamp = String(req.get('x-ab-timestamp') || '');
  const providerCode = String(req.get('x-ab-provider') || '').toLowerCase();
  const signature = String(req.get('x-ab-signature') || '').replace(/^sha256=/i, '').toLowerCase();
  const timestampNumber = Number(timestamp);
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(providerCode)) throw new HttpError('Invalid payment provider code.', 400);
  if (!rawBody || !Number.isSafeInteger(timestampNumber) || Math.abs(Date.now() / 1000 - timestampNumber) > config.webhookMaxSkewSeconds || !/^[a-f0-9]{64}$/.test(signature)) {
    throw new HttpError('Invalid or expired payment event signature.', 401);
  }
  const expected = crypto.createHmac('sha256', config.paymentWebhookSecret).update(`${timestamp}.${providerCode}.`).update(rawBody).digest('hex');
  if (!constantTimeHexMatch(expected, signature)) throw new HttpError('Invalid payment event signature.', 401);
  const parsed = paymentWebhookSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError('Invalid normalized payment event payload.', 400);
  const result = verifyPaymentBySignedEvent({
    eventId: parsed.data.event_id,
    orderNumber: parsed.data.order_number,
    reference: parsed.data.reference,
    amountMinor: parsed.data.amount_minor,
    currencyCode: parsed.data.currency_code,
    providerCode, payloadSha256: crypto.createHash('sha256').update(rawBody).digest('hex')});
  if (result === 'conflict') throw new HttpError('This provider event ID was previously used with a different signed payload.', 409);
  res.status(result === 'duplicate' ? 200 : 202).json({ok: true, result});
}

export function getIntegrationReadiness(_req: Request, res: Response): void {
  const status = getPaymentProviderStatus();
  res.json({
    payments: {...status, webhookSecretConfigured: Boolean(config.paymentWebhookSecret), gateways: getPaymentGatewayReadiness()},
    shipments: {webhookEnabled: (db.prepare("SELECT value FROM settings WHERE key = 'shipment_webhooks_enabled'").get() as {value: string} | undefined)?.value === 'true', webhookSecretConfigured: Boolean(config.shipmentWebhookSecret)},
    notifications: getNotificationConfiguration(),
  });
}


export function listAdminNotifications(req: Request, res: Response): void {
  const status = String(req.query.status || 'all');
  if (!['all','queued','sending','sent','failed','not_configured','suppressed'].includes(status)) throw new HttpError('Invalid notification status filter.', 400);
  const page = Math.max(1, Math.min(100000, Number(req.query.page) || 1));
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 20));
  res.json(listNotificationOutbox(page, limit, status));
}

export function retryAdminNotification(req: Request, res: Response): void {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError('Invalid notification ID.', 400);
  try { retryNotification(id); }
  catch (error) { throw new HttpError(error instanceof Error ? error.message : 'Could not retry notification.', 409); }
  res.json({ok: true});
}
