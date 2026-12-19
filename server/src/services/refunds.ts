import crypto from 'crypto';
import db from '../db/database.ts';
import {getReservedPayoutMinor, getSellerPayableMinor, postJournal, type JournalActor, type JournalEntryInput} from './finance.ts';

type RefundReason = 'damaged_item' | 'missing_item' | 'wrong_item' | 'quality_issue' | 'delivery_issue' | 'other';
type RefundMethod = 'cash' | 'bank_transfer' | 'mobile_financial_service';

type OrderForRefund = {
  id: number;
  order_number: string;
  user_id: number | null;
  status: string;
  payment_method: string;
  cash_collected: number;
  currency_code: string;
  total_amount_minor: number;
  created_at: string;
};

type SourceLine = {
  account_code: string;
  credit_minor: number;
  seller_id: number | null;
  shop_id: number | null;
};

function assertMinor(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${label} must be a positive safe integer minor-unit amount.`);
  return value;
}

function getOrder(orderId: number): OrderForRefund {
  const row = db.prepare(
    `SELECT id, order_number, user_id, status, payment_method, cash_collected,
            currency_code, total_amount_minor, created_at
     FROM orders WHERE id = ?`
  ).get(orderId) as OrderForRefund | undefined;
  if (!row) throw new Error('Order not found.');
  return row;
}

function getReservedRefundMinor(orderId: number, exceptRequestId?: number): number {
  const row = db.prepare(
    `SELECT COALESCE(SUM(amount_minor), 0) AS amount FROM order_refund_requests
     WHERE order_id = ? AND status IN ('requested','approved','paid') AND (? IS NULL OR id != ?)`
  ).get(orderId, exceptRequestId ?? null, exceptRequestId ?? null) as {amount: number};
  return Number(row.amount || 0);
}

function settingValue(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as {value: string} | undefined;
  return row?.value ?? fallback;
}

function enforceCustomerRefundPolicy(order: OrderForRefund): void {
  if (settingValue('refunds_enabled', 'true') !== 'true') {
    throw new Error('Customer refund requests are currently disabled by the administrator.');
  }
  const configuredWindow = Number(settingValue('refund_window_days', '30'));
  const windowDays = Number.isSafeInteger(configuredWindow) && configuredWindow >= 1 && configuredWindow <= 365
    ? configuredWindow : 30;
  const age = db.prepare(
    `SELECT CASE WHEN datetime(?) IS NULL OR datetime(?) < datetime('now', ?) THEN 1 ELSE 0 END AS expired`
  ).get(order.created_at, order.created_at, `-${windowDays} days`) as {expired: number};
  if (age.expired === 1) {
    throw new Error(`The refund request window is ${windowDays} days from the order date and has expired.`);
  }
  const configuredMaximum = Number(settingValue('refund_max_requests_per_order', '5'));
  const maximum = Number.isSafeInteger(configuredMaximum) && configuredMaximum >= 1 && configuredMaximum <= 20
    ? configuredMaximum : 5;
  const count = db.prepare('SELECT COUNT(*) AS count FROM order_refund_requests WHERE order_id = ?').get(order.id) as {count: number};
  if (count.count >= maximum) {
    throw new Error(`This order has reached the maximum of ${maximum} refund requests.`);
  }
}

function ensureRefundablePayment(order: OrderForRefund): void {
  if (!['delivered', 'returned'].includes(order.status)) {
    throw new Error('Refunds can only be requested for delivered or returned orders.');
  }
  const isCod = order.payment_method === 'Cash on Delivery';
  if (isCod && order.cash_collected !== 1) {
    throw new Error('The order has no confirmed COD collection. Refunds cannot be requested before collection is verified.');
  }
  const verifiedTransfer = db.prepare(
    `SELECT id FROM financial_journals WHERE source_type = 'order' AND source_id = ?
     AND journal_type = 'payment_receipt' AND status = 'posted'`
  ).get(String(order.id));
  if (!isCod && !verifiedTransfer) {
    throw new Error('The order has no verified bank-transfer receipt. Refunds cannot be requested before payment verification.');
  }
  const delivery = db.prepare(
    `SELECT id FROM financial_journals WHERE source_type = 'order' AND source_id = ?
     AND journal_type = 'order_delivery' AND status = 'posted'`
  ).get(String(order.id));
  if (!delivery) throw new Error('This order has not been reconciled into the financial ledger.');
  if (order.status === 'delivered' && isCod) {
    const collected = db.prepare(
      `SELECT id FROM financial_journals WHERE source_type = 'order' AND source_id = ?
       AND journal_type = 'cod_collection' AND status = 'posted'`
    ).get(String(order.id));
    if (!collected) throw new Error('The customer COD payment collection has not been posted to the ledger.');
  } else if (order.status === 'returned') {
    const returned = db.prepare(
      `SELECT id FROM financial_journals WHERE source_type = 'order' AND source_id = ?
       AND journal_type = 'order_return' AND status = 'posted'`
    ).get(String(order.id));
    if (!returned) throw new Error('The returned order has no posted return journal.');
  }
  if (!Number.isSafeInteger(order.total_amount_minor) || order.total_amount_minor <= 0) {
    throw new Error('The order total is invalid for refund processing.');
  }
}

export function createRefundRequest(input: {
  orderId: number;
  userId: number;
  amountMinor: number;
  reasonCode: RefundReason;
  customerNote: string;
  idempotencyKey: string;
  requestHash: string;
}): number {
  const amountMinor = assertMinor(input.amountMinor, 'Refund amount');
  const tx = db.transaction(() => {
    const order = getOrder(input.orderId);
    if (order.user_id !== input.userId) throw new Error('Order ownership could not be verified.');
    const existing = db.prepare(
      `SELECT id, request_hash FROM order_refund_requests WHERE order_id = ? AND idempotency_key = ?`
    ).get(order.id, input.idempotencyKey) as {id: number; request_hash: string} | undefined;
    if (existing) {
      if (existing.request_hash !== input.requestHash) throw new Error('This idempotency key was used for a different refund request.');
      return existing.id;
    }
    enforceCustomerRefundPolicy(order);
    ensureRefundablePayment(order);
    const alreadyReserved = getReservedRefundMinor(order.id);
    if (amountMinor > order.total_amount_minor - alreadyReserved) {
      throw new Error('The requested refund exceeds the remaining refundable amount.');
    }
    const refundNumber = `RFD-${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const inserted = db.prepare(
      `INSERT INTO order_refund_requests
       (refund_number, order_id, user_id, amount_minor, currency_code, reason_code, customer_note, idempotency_key, request_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(refundNumber, order.id, input.userId, amountMinor, order.currency_code.toUpperCase(), input.reasonCode,
      input.customerNote.trim().slice(0, 1000), input.idempotencyKey, input.requestHash);
    return Number(inserted.lastInsertRowid);
  });
  return tx.immediate();
}

function allocateProRata(amountMinor: number, sourceLines: SourceLine[]): JournalEntryInput[] {
  const totalWeight = sourceLines.reduce((sum, line) => sum + BigInt(line.credit_minor), 0n);
  if (totalWeight <= 0n) throw new Error('Original order journal has no allocatable revenue/payable entries.');
  const amount = BigInt(amountMinor);
  const allocations = sourceLines.map((line, index) => {
    const product = amount * BigInt(line.credit_minor);
    return {line, index, amount: product / totalWeight, remainder: product % totalWeight};
  });
  let allocated = allocations.reduce((sum, row) => sum + row.amount, 0n);
  let remaining = amount - allocated;
  const order = [...allocations].sort((a, b) => {
    if (a.remainder === b.remainder) return a.index - b.index;
    return a.remainder > b.remainder ? -1 : 1;
  });
  for (let i = 0; remaining > 0n; i += 1, remaining -= 1n) {
    order[i % order.length].amount += 1n;
  }
  return allocations
    .filter((row) => row.amount > 0n)
    .map(({line, amount: value}) => ({
      accountCode: line.account_code,
      debitMinor: Number(value),
      sellerId: line.seller_id,
      shopId: line.shop_id,
      description: `Refund allocation from order delivery`,
    }));
}

function getPreviouslyAllocatedByDimension(orderId: number): Map<string, number> {
  const rows = db.prepare(
    `SELECT a.code AS account_code, e.seller_id, e.shop_id, SUM(e.debit_minor) AS amount_minor
     FROM order_refund_requests r
     JOIN financial_journals j ON j.source_type = 'refund_request' AND j.source_id = CAST(r.id AS TEXT)
       AND j.journal_type = 'refund_approval' AND j.status = 'posted'
     JOIN financial_entries e ON e.journal_id = j.id
     JOIN financial_accounts a ON a.id = e.account_id
     WHERE r.order_id = ?
     GROUP BY a.code, e.seller_id, e.shop_id`
  ).all(orderId) as Array<{account_code: string; seller_id: number | null; shop_id: number | null; amount_minor: number}>;
  return new Map(rows.map((row) => [
    `${row.account_code}|${row.seller_id ?? ''}|${row.shop_id ?? ''}`,
    Number(row.amount_minor),
  ]));
}

function approveRefundAccounting(requestId: number, actor: JournalActor): number | null {
  const request = db.prepare(
    `SELECT r.id, r.order_id, r.amount_minor, r.currency_code, r.status,
            o.status AS order_status, o.total_amount_minor, o.cash_collected, o.order_number
     FROM order_refund_requests r JOIN orders o ON o.id = r.order_id WHERE r.id = ?`
  ).get(requestId) as {
    id: number; order_id: number; amount_minor: number; currency_code: string; status: string;
    order_status: string; total_amount_minor: number; cash_collected: number; order_number: string;
  } | undefined;
  if (!request) throw new Error('Refund request not found.');
  if (request.status !== 'requested') throw new Error('Only requested refunds can be approved.');
  const order = getOrder(request.order_id);
  ensureRefundablePayment(order);
  const reservedByOthers = getReservedRefundMinor(order.id, requestId);
  if (reservedByOthers + request.amount_minor > order.total_amount_minor) {
    throw new Error('Refund reservations exceed the amount actually collected. Refresh the refund queue and review again.');
  }

  // A fully returned order already generated a refund liability for its remaining
  // amount. Approval therefore must not recognize the same liability a second time.
  if (request.order_status === 'returned') return null;

  const delivery = db.prepare(
    `SELECT id FROM financial_journals WHERE source_type = 'order' AND source_id = ?
     AND journal_type = 'order_delivery' AND status = 'posted'`
  ).get(String(order.id)) as {id: number} | undefined;
  if (!delivery) throw new Error('Original delivery journal is missing.');
  const sourceLines = db.prepare(
    `SELECT a.code AS account_code, e.credit_minor, e.seller_id, e.shop_id
     FROM financial_entries e JOIN financial_accounts a ON a.id = e.account_id
     WHERE e.journal_id = ? AND e.credit_minor > 0
       AND a.code IN ('2000','4000','4010') ORDER BY e.id`
  ).all(delivery.id) as SourceLine[];
  const prior = getPreviouslyAllocatedByDimension(order.id);
  const remainingLines = sourceLines.map((line) => {
    const key = `${line.account_code}|${line.seller_id ?? ''}|${line.shop_id ?? ''}`;
    return {...line, credit_minor: Math.max(0, line.credit_minor - (prior.get(key) || 0))};
  }).filter((line) => line.credit_minor > 0);
  const availableByLine = remainingLines.reduce((sum, line) => sum + line.credit_minor, 0);
  if (request.amount_minor > availableByLine) {
    throw new Error('The remaining seller/commission allocation is insufficient for this refund.');
  }
  const debits = allocateProRata(request.amount_minor, remainingLines);
  // A refund must not consume seller funds already reserved by an outstanding payout.
  // Both payout requests and refund approvals run under IMMEDIATE transactions, so
  // this balance check and the journal posting serialize with other financial writes.
  const sellerDebits = new Map<string, {sellerId: number; shopId: number; amountMinor: number}>();
  for (const entry of debits) {
    if (entry.accountCode !== '2000' || !entry.sellerId || !entry.shopId) continue;
    const key = `${entry.sellerId}|${entry.shopId}`;
    const current = sellerDebits.get(key) || {sellerId: entry.sellerId, shopId: entry.shopId, amountMinor: 0};
    current.amountMinor += entry.debitMinor ?? 0;
    sellerDebits.set(key, current);
  }
  for (const sellerDebit of sellerDebits.values()) {
    const payable = getSellerPayableMinor(sellerDebit.sellerId, sellerDebit.shopId, request.currency_code);
    const reserved = getReservedPayoutMinor(sellerDebit.sellerId, sellerDebit.shopId, request.currency_code);
    if (sellerDebit.amountMinor > Math.max(0, payable - reserved)) {
      throw new Error('Refund approval would consume seller funds reserved for an existing payout. Resolve or reject the payout request first.');
    }
  }
  return postJournal({
    journalType: 'refund_approval', sourceType: 'refund_request', sourceId: request.id,
    currencyCode: request.currency_code,
    memo: `Approved refund ${request.id} for order ${request.order_number}`,
    actor,
    entries: [
      ...debits,
      {accountCode: '2010', creditMinor: request.amount_minor, description: 'Customer refund payable'},
    ],
  });
}

export function reviewRefundRequest(input: {
  requestId: number;
  action: 'approve' | 'reject' | 'mark_paid';
  adminId: number;
  adminName: string;
  adminNote: string;
  refundMethod?: RefundMethod;
  externalReference?: string;
}): string {
  const tx = db.transaction(() => {
    const request = db.prepare(
      `SELECT r.*, o.order_number, o.status AS order_status
       FROM order_refund_requests r JOIN orders o ON o.id = r.order_id WHERE r.id = ?`
    ).get(input.requestId) as {
      id: number; status: string; order_id: number; order_number: string; order_status: string;
      amount_minor: number; currency_code: string;
    } | undefined;
    if (!request) throw new Error('Refund request not found.');
    if (input.action === 'approve') {
      if (request.status !== 'requested') throw new Error('Only requested refunds can be approved.');
      approveRefundAccounting(request.id, {userId: input.adminId, role: 'admin'});
      db.prepare(
        `UPDATE order_refund_requests SET status = 'approved', admin_note = ?,
         reviewed_by_admin_id = ?, reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(input.adminNote.slice(0, 500), input.adminId, request.id);
    } else if (input.action === 'reject') {
      if (request.status !== 'requested') throw new Error('Only requested refunds can be rejected.');
      db.prepare(
        `UPDATE order_refund_requests SET status = 'rejected', admin_note = ?,
         reviewed_by_admin_id = ?, reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(input.adminNote.slice(0, 500), input.adminId, request.id);
    } else {
      if (request.status !== 'approved') throw new Error('Only approved refunds can be marked as paid.');
      if (!input.externalReference || input.externalReference.trim().length < 3) {
        throw new Error('A valid transfer reference is required to confirm a refund payment.');
      }
      const liability = db.prepare(
        `SELECT COALESCE(SUM(e.credit_minor - e.debit_minor), 0) AS available
         FROM financial_entries e JOIN financial_accounts a ON a.id = e.account_id
         JOIN financial_journals j ON j.id = e.journal_id
         WHERE a.code = '2010' AND j.status = 'posted' AND e.currency_code = ?
           AND ((j.source_type = 'order' AND j.source_id = ? AND j.journal_type = 'order_return')
             OR (j.source_type = 'refund_request' AND j.journal_type = 'refund_approval'
                 AND CAST(j.source_id AS INTEGER) IN (SELECT id FROM order_refund_requests WHERE order_id = ?)))`
      ).get(request.currency_code, String(request.order_id), request.order_id) as {available: number};
      // The 2010 account balance already includes prior disbursement debits;
      // subtracting paid request totals again would double-count those payments.
      if (request.amount_minor > Number(liability.available || 0)) {
        throw new Error('Customer refund payable balance is insufficient. Reconcile the order ledger before paying this refund.');
      }
      postJournal({
        journalType: 'refund_disbursement', sourceType: 'refund_request', sourceId: request.id,
        currencyCode: request.currency_code,
        memo: `Refund payment ${request.id} for order ${request.order_number}`,
        actor: {userId: input.adminId, role: 'admin'},
        entries: [
          {accountCode: '2010', debitMinor: request.amount_minor, description: 'Settle customer refund payable'},
          {accountCode: input.refundMethod === 'cash' ? '1000' : '1040', creditMinor: request.amount_minor, description: `Customer refund via ${input.refundMethod}`},
        ],
      });
      db.prepare(
        `UPDATE order_refund_requests SET status = 'paid', admin_note = ?, refund_method = ?,
         external_reference = ?, reviewed_by_admin_id = COALESCE(reviewed_by_admin_id, ?),
         paid_by_admin_id = ?, reviewed_at = COALESCE(reviewed_at, datetime('now')),
         paid_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(input.adminNote.slice(0, 500), input.refundMethod, input.externalReference.trim().slice(0, 120),
        input.adminId, input.adminId, request.id);
    }
    db.prepare(
      `INSERT INTO admin_logs (admin_user_id, admin_name, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'order_refund_request', ?, ?)`
    ).run(input.adminId, input.adminName, `REFUND_${input.action.toUpperCase()}`, String(request.id),
      `Order ${request.order_number}; action=${input.action}; note=${input.adminNote.slice(0, 500)}; reference=${input.externalReference || ''}`);
    return input.action === 'mark_paid' ? 'paid' : input.action === 'approve' ? 'approved' : 'rejected';
  });
  return tx.immediate();
}

export function getRefundRequestsForOrder(orderId: number): unknown[] {
  return db.prepare(
    `SELECT id, refund_number, amount_minor, currency_code, reason_code, customer_note, status,
            requested_at, reviewed_at, paid_at
     FROM order_refund_requests WHERE order_id = ? ORDER BY id DESC`
  ).all(orderId);
}
