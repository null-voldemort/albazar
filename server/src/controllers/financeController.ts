import crypto from 'crypto';
import type {Request, Response} from 'express';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {
  createSellerPayoutRequest,
  assertLedgerReadyForPayout,
  getFinancialAccountSummary,
  getLedgerReconciliation,
  getOpeningBalanceCandidates,
  createSellerOpeningBalance,
  getReservedPayoutMinor,
  getSellerPayableMinor,
  postSellerPayoutJournal,
} from '../services/finance.ts';
import {toMinorUnits} from '../utils/orderCalc.ts';
import {parsePositiveIntId} from '../utils/crypto.ts';

const payoutRequestSchema = z.object({
  amount: z.number().finite().positive().max(100000000).refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-7, 'Amount supports at most two decimal places.'),
  payout_method: z.enum(['bank_transfer', 'mobile_financial_service', 'cash']),
  seller_note: z.string().trim().max(500).optional().default(''),
});

export function getSellerFinance(req: Request, res: Response): void {
  const seller = req.sellerUser!;
  const shop = req.sellerShop!;
  if (!shop.seller_id || shop.seller_id !== seller.id) throw new HttpError('Seller shop ownership could not be verified.', 403);
  const currency = shop.currency_code.toUpperCase();
  const payableMinor = getSellerPayableMinor(seller.id, shop.id, currency);
  const reservedMinor = getReservedPayoutMinor(seller.id, shop.id, currency);
  const payoutRequests = db.prepare(
    `SELECT id, amount_minor, currency_code, payout_method, status, seller_note, admin_note,
            external_reference, requested_at, reviewed_at, paid_at
     FROM seller_payout_requests WHERE seller_id = ? AND shop_id = ?
     ORDER BY id DESC LIMIT 50`
  ).all(seller.id, shop.id);
  const ledgerEntries = db.prepare(
    `SELECT j.id AS journal_id, j.journal_number, j.journal_type, j.memo, j.created_at,
            e.debit_minor, e.credit_minor, e.currency_code, a.code AS account_code, a.name AS account_name
     FROM financial_entries e JOIN financial_journals j ON j.id = e.journal_id
     JOIN financial_accounts a ON a.id = e.account_id
     WHERE j.status = 'posted' AND e.seller_id = ? AND e.shop_id = ?
     ORDER BY j.id DESC, e.id DESC LIMIT 50`
  ).all(seller.id, shop.id);
  res.json({
    currencyCode: currency,
    currencySymbol: shop.currency_symbol,
    payableMinor,
    reservedPayoutMinor: reservedMinor,
    availableForRequestMinor: Math.max(0, payableMinor - reservedMinor),
    payoutRequests,
    ledgerEntries,
  });
}

export function createSellerPayoutRequestEndpoint(req: Request, res: Response): void {
  const seller = req.sellerUser!;
  const shop = req.sellerShop!;
  if (!shop.seller_id || shop.seller_id !== seller.id) throw new HttpError('Seller shop ownership could not be verified.', 403);
  const parsed = payoutRequestSchema.parse(req.body);
  const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();
  if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    throw new HttpError('Idempotency-Key must contain 16–128 safe characters.', 400);
  }
  let amountMinor: number;
  try {
    amountMinor = toMinorUnits(parsed.amount);
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : 'Invalid payout amount.', 400);
  }
  try {
    const tx = db.transaction(() => createSellerPayoutRequest({
      sellerId: seller.id,
      shopId: shop.id,
      amountMinor,
      currencyCode: shop.currency_code,
      payoutMethod: parsed.payout_method,
      sellerNote: parsed.seller_note,
      idempotencyKey,
      requestHash: crypto.createHash('sha256').update(JSON.stringify({sellerId: seller.id, shopId: shop.id, currencyCode: shop.currency_code, amountMinor, payoutMethod: parsed.payout_method, sellerNote: parsed.seller_note})).digest('hex'),
    }));
    const requestId = tx.immediate();
    const current = db.prepare('SELECT status, amount_minor, currency_code FROM seller_payout_requests WHERE id = ?').get(requestId) as {status: string; amount_minor: number; currency_code: string};
    res.status(201).json({id: requestId, status: current.status, amountMinor: current.amount_minor, currencyCode: current.currency_code});
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : 'Unable to create payout request.', 409);
  }
}

export function getAdminFinanceOverview(_req: Request, res: Response): void {
  const accountSummary = getFinancialAccountSummary();
  const reconciliation = getLedgerReconciliation();
  const payoutCounts = db.prepare(
    `SELECT status, COUNT(*) AS count, COALESCE(SUM(amount_minor), 0) AS amount_minor
     FROM seller_payout_requests GROUP BY status ORDER BY status`
  ).all();
  const recentJournal = db.prepare(
    `SELECT j.id, j.journal_number, j.journal_type, j.source_type, j.source_id,
            j.currency_code, j.memo, j.status, j.created_at,
            COALESCE(SUM(e.debit_minor), 0) AS debit_minor,
            COALESCE(SUM(e.credit_minor), 0) AS credit_minor
     FROM financial_journals j LEFT JOIN financial_entries e ON e.journal_id = j.id
     GROUP BY j.id ORDER BY j.id DESC LIMIT 40`
  ).all();
  res.json({accountSummary, reconciliation, payoutCounts, recentJournal});
}

export function listOpeningBalanceCandidates(_req: Request, res: Response): void {
  res.json({items: getOpeningBalanceCandidates()});
}

const openingBalanceSchema = z.object({
  shop_id: z.number().int().positive(),
  amount: z.number().finite().nonnegative().max(100000000)
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-7, 'Amount supports at most two decimal places.'),
  direction: z.enum(['payable_to_seller', 'receivable_from_seller', 'fully_settled']),
  evidence_reference: z.string().trim().min(3).max(120),
  admin_note: z.string().trim().max(500).optional().default(''),
}).superRefine((value, ctx) => {
  if (value.direction === 'fully_settled' && value.amount !== 0) {
    ctx.addIssue({code: 'custom', path: ['amount'], message: 'Use an amount of zero when all historical settlements are complete.'});
  }
  if (value.direction !== 'fully_settled' && value.amount <= 0) {
    ctx.addIssue({code: 'custom', path: ['amount'], message: 'Enter a positive amount for a payable or receivable opening balance.'});
  }
});

export function recordSellerOpeningBalance(req: Request, res: Response): void {
  const parsed = openingBalanceSchema.parse(req.body);
  const admin = req.adminUser!;
  const candidate = getOpeningBalanceCandidates().find((item) => item.shop_id === parsed.shop_id);
  if (!candidate) throw new HttpError('This shop has no unreconciled historical seller deliveries/returns, or it has already been reconciled.', 409);
  let magnitude: number;
  try { magnitude = toMinorUnits(parsed.amount); }
  catch (error) { throw new HttpError(error instanceof Error ? error.message : 'Invalid opening balance amount.', 400); }
  const signedAmount = parsed.direction === 'payable_to_seller' ? magnitude
    : parsed.direction === 'receivable_from_seller' ? -magnitude : 0;
  const tx = db.transaction(() => {
    const recordId = createSellerOpeningBalance({
      sellerId: candidate.seller_id,
      shopId: candidate.shop_id,
      amountMinor: signedAmount,
      currencyCode: candidate.currency_code,
      legacyOrderCount: candidate.legacy_order_count,
      evidenceReference: parsed.evidence_reference,
      adminNote: parsed.admin_note,
      adminId: admin.id,
    });
    db.prepare(
      `INSERT INTO admin_logs (admin_user_id, admin_name, action, entity_type, entity_id, details)
       VALUES (?, ?, 'FINANCE_OPENING_BALANCE_RECONCILED', 'shop', ?, ?)`
    ).run(admin.id, admin.name, String(candidate.shop_id),
      `Opening balance recorded for ${candidate.shop_name}; direction=${parsed.direction}; amountMinor=${signedAmount}; evidence=${parsed.evidence_reference}; legacyOrders=${candidate.legacy_order_count}`);
    return recordId;
  });
  try {
    const id = tx.immediate();
    res.status(201).json({id, shopId: candidate.shop_id, sellerId: candidate.seller_id, amountMinor: signedAmount, currencyCode: candidate.currency_code, legacyOrderCount: candidate.legacy_order_count});
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : 'Opening-balance reconciliation failed.', 409);
  }
}

const adminPayoutFilter = z.object({
  status: z.enum(['all', 'requested', 'approved', 'rejected', 'paid']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export function listAdminPayoutRequests(req: Request, res: Response): void {
  const parsed = adminPayoutFilter.parse(req.query);
  const where = parsed.status === 'all' ? '' : 'WHERE p.status = ?';
  const params = parsed.status === 'all' ? [] : [parsed.status];
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM seller_payout_requests p ${where}`).get(...params) as {c: number}).c;
  const items = db.prepare(
    `SELECT p.id, p.seller_id, p.shop_id, p.amount_minor, p.currency_code,
            p.payout_method, p.status, p.seller_note, p.admin_note, p.external_reference,
            p.requested_at, p.reviewed_at, p.paid_at,
            s.full_name AS seller_name, s.email AS seller_email, s.phone AS seller_phone,
            sh.name AS shop_name
     FROM seller_payout_requests p JOIN sellers s ON s.id = p.seller_id
     JOIN shops sh ON sh.id = p.shop_id ${where}
     ORDER BY CASE p.status WHEN 'requested' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
              p.requested_at ASC, p.id ASC LIMIT ? OFFSET ?`
  ).all(...params, parsed.limit, (parsed.page - 1) * parsed.limit);
  res.json({items, pagination: {page: parsed.page, limit: parsed.limit, total, totalPages: Math.max(1, Math.ceil(total / parsed.limit))}});
}

const reviewPayoutSchema = z.object({
  action: z.enum(['approve', 'reject', 'mark_paid']),
  admin_note: z.string().trim().max(500).optional().default(''),
  external_reference: z.string().trim().min(3).max(120).optional(),
});

export function reviewPayoutRequest(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid payout request ID.', 400);
  const parsed = reviewPayoutSchema.parse(req.body);
  const admin = req.adminUser!;
  if (parsed.action === 'mark_paid' && !parsed.external_reference) {
    throw new HttpError('A transfer reference is required to confirm a manual payout.', 400);
  }
  const tx = db.transaction(() => {
    const payout = db.prepare('SELECT * FROM seller_payout_requests WHERE id = ?').get(id) as {
      id: number; status: string; amount_minor: number; currency_code: string; seller_id: number; shop_id: number;
    } | undefined;
    if (!payout) throw new HttpError('Payout request not found.', 404);
    if (parsed.action === 'approve' || parsed.action === 'mark_paid') {
      try {
        assertLedgerReadyForPayout();
      } catch (error) {
        throw new HttpError(error instanceof Error ? error.message : 'Financial reconciliation is not clear.', 409);
      }
    }
    if (parsed.action === 'approve') {
      if (payout.status !== 'requested') throw new HttpError('Only a requested payout can be approved.', 409);
      db.prepare(
        `UPDATE seller_payout_requests SET status = 'approved', admin_note = ?, reviewed_by_admin_id = ?,
         reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(parsed.admin_note, admin.id, id);
    } else if (parsed.action === 'reject') {
      if (!['requested', 'approved'].includes(payout.status)) throw new HttpError('This payout request can no longer be rejected.', 409);
      db.prepare(
        `UPDATE seller_payout_requests SET status = 'rejected', admin_note = ?, reviewed_by_admin_id = ?,
         reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(parsed.admin_note, admin.id, id);
    } else {
      if (payout.status !== 'approved') throw new HttpError('Only an approved payout can be marked as paid.', 409);
      // This action records a manual transfer made outside the platform; it does not initiate a bank/mobile-money transfer.
      postSellerPayoutJournal(id, {userId: admin.id, role: 'admin'});
      db.prepare(
        `UPDATE seller_payout_requests SET status = 'paid', admin_note = ?, external_reference = ?,
         reviewed_by_admin_id = ?, reviewed_at = COALESCE(reviewed_at, datetime('now')),
         paid_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(parsed.admin_note, parsed.external_reference, admin.id, id);
    }
    db.prepare(
      `INSERT INTO admin_logs (admin_user_id, admin_name, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'seller_payout_request', ?, ?)`
    ).run(admin.id, admin.name, `PAYOUT_${parsed.action.toUpperCase()}`, String(id),
      `Payout #${id}: ${parsed.action}; note=${parsed.admin_note}; reference=${parsed.external_reference || ''}`);
  });
  try {
    tx.immediate();
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : 'Unable to update payout request.', 409);
  }
  res.json({ok: true, id, status: parsed.action === 'mark_paid' ? 'paid' : parsed.action === 'approve' ? 'approved' : 'rejected'});
}
