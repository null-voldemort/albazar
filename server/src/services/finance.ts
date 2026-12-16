import crypto from 'crypto';
import db from '../db/database.ts';
import {toMinorUnits} from '../utils/orderCalc.ts';

export type JournalEntryInput = {
  accountCode: string;
  debitMinor?: number;
  creditMinor?: number;
  sellerId?: number | null;
  shopId?: number | null;
  description?: string;
};

export type JournalActor = {userId?: number | null; role?: 'admin' | 'staff' | 'seller' | 'system'};

function safeMinor(value: unknown, label: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new Error(`${label} must be a non-negative safe integer minor-unit value.`);
  }
  return n;
}

function safeSignedMinor(value: unknown, label: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(`${label} must be a safe integer minor-unit value.`);
  return n;
}

export function postJournal(input: {
  journalType: string;
  sourceType: string;
  sourceId: string | number;
  currencyCode: string;
  memo: string;
  actor?: JournalActor;
  entries: JournalEntryInput[];
}): number {
  const currencyCode = input.currencyCode.trim().toUpperCase();
  if (!/^[A-Z]{3,6}$/.test(currencyCode)) throw new Error('Invalid journal currency code.');
  if (input.entries.length < 2) throw new Error('A journal needs at least two entries.');

  const normalizedEntries = input.entries.map((entry) => {
    const debitMinor = safeMinor(entry.debitMinor ?? 0, 'Debit');
    const creditMinor = safeMinor(entry.creditMinor ?? 0, 'Credit');
    const sellerId = entry.sellerId ?? null;
    const shopId = entry.shopId ?? null;
    if (sellerId !== null && (!Number.isSafeInteger(sellerId) || sellerId <= 0)) {
      throw new Error('Seller dimension must be a positive safe integer ID.');
    }
    if (shopId !== null && (!Number.isSafeInteger(shopId) || shopId <= 0)) {
      throw new Error('Shop dimension must be a positive safe integer ID.');
    }
    if ((debitMinor > 0) === (creditMinor > 0)) {
      throw new Error('Each financial entry must contain either a debit or a credit, not both.');
    }
    return {
      accountCode: entry.accountCode,
      debitMinor,
      creditMinor,
      sellerId,
      shopId,
    };
  });

  let debitTotal = 0;
  let creditTotal = 0;
  for (const entry of normalizedEntries) {
    debitTotal += entry.debitMinor;
    creditTotal += entry.creditMinor;
    if (!Number.isSafeInteger(debitTotal) || !Number.isSafeInteger(creditTotal)) {
      throw new Error('Journal total exceeds the safe integer range.');
    }
  }
  if (debitTotal <= 0 || debitTotal !== creditTotal) {
    throw new Error(`Journal is not balanced: debits=${debitTotal}, credits=${creditTotal}.`);
  }

  const write = db.transaction(() => {
    const existing = db.prepare(
      'SELECT id, status, currency_code FROM financial_journals WHERE source_type = ? AND source_id = ? AND journal_type = ?'
    ).get(input.sourceType, String(input.sourceId), input.journalType) as {id: number; status: string; currency_code: string} | undefined;
    if (existing) {
      if (existing.status !== 'posted') throw new Error('A prior draft journal exists for this source; inspect and repair it before retrying.');
      const storedEntries = db.prepare(
        `SELECT a.code AS accountCode, e.debit_minor AS debitMinor, e.credit_minor AS creditMinor,
                e.seller_id AS sellerId, e.shop_id AS shopId
         FROM financial_entries e JOIN financial_accounts a ON a.id = e.account_id
         WHERE e.journal_id = ?`
      ).all(existing.id) as Array<{accountCode: string; debitMinor: number; creditMinor: number; sellerId: number | null; shopId: number | null}>;
      const canonical = (entries: typeof normalizedEntries) => entries
        .map((entry) => ({...entry}))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
      const canonicalStored = canonical(storedEntries.map((entry) => ({
        accountCode: entry.accountCode,
        debitMinor: Number(entry.debitMinor),
        creditMinor: Number(entry.creditMinor),
        sellerId: entry.sellerId === null ? null : Number(entry.sellerId),
        shopId: entry.shopId === null ? null : Number(entry.shopId),
      })));
      if (existing.currency_code.toUpperCase() !== currencyCode ||
          JSON.stringify(canonicalStored) !== JSON.stringify(canonical(normalizedEntries))) {
        throw new Error('A journal already exists for this source, but its currency or financial entries differ from this retry. Reconcile the original posting instead of silently reusing it.');
      }
      return existing.id;
    }

    const journalNumber = `JRN-${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const journal = db.prepare(
      `INSERT INTO financial_journals
       (journal_number, journal_type, source_type, source_id, currency_code, memo, status, created_by_user_id, created_by_role)
       VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)`
    ).run(
      journalNumber,
      input.journalType,
      input.sourceType,
      String(input.sourceId),
      currencyCode,
      input.memo.slice(0, 500),
      input.actor?.userId ?? null,
      input.actor?.role ?? 'system'
    );
    const journalId = Number(journal.lastInsertRowid);
    const accountStmt = db.prepare('SELECT id FROM financial_accounts WHERE code = ? AND is_active = 1');
    const entryStmt = db.prepare(
      `INSERT INTO financial_entries
       (journal_id, account_id, currency_code, debit_minor, credit_minor, seller_id, shop_id, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (let index = 0; index < input.entries.length; index += 1) {
      const entry = input.entries[index];
      const normalized = normalizedEntries[index];
      const account = accountStmt.get(entry.accountCode) as {id: number} | undefined;
      if (!account) throw new Error(`Financial account ${entry.accountCode} is not configured.`);
      entryStmt.run(
        journalId,
        account.id,
        currencyCode,
        normalized.debitMinor,
        normalized.creditMinor,
        normalized.sellerId,
        normalized.shopId,
        (entry.description || '').slice(0, 250)
      );
    }
    db.prepare("UPDATE financial_journals SET status = 'posted', posted_at = datetime('now') WHERE id = ? AND status = 'draft'").run(journalId);
    return journalId;
  });
  return write.immediate();
}

function orderMoney(order: Record<string, unknown>, key: string, legacyKey: string): number {
  const value = order[key];
  if (value !== undefined && value !== null) return safeMinor(value, key);
  return toMinorUnits(Number(order[legacyKey] || 0));
}

export function postOrderDeliveryJournal(orderId: number, actor: JournalActor = {}): number | null {
  const order = db.prepare(
    `SELECT o.id, o.shop_id, o.order_number, o.status, o.payment_method, o.currency_code,
            o.total_amount, o.platform_commission, o.seller_net_amount,
            o.total_amount_minor, o.platform_commission_minor, o.seller_net_amount_minor,
            sh.seller_id, sh.is_official, sh.name AS shop_name
     FROM orders o LEFT JOIN shops sh ON sh.id = o.shop_id WHERE o.id = ?`
  ).get(orderId) as Record<string, unknown> | undefined;
  if (!order) throw new Error(`Order ${orderId} does not exist.`);
  if (order.status !== 'delivered') throw new Error('Only delivered orders can be posted to the financial ledger.');
  const total = orderMoney(order, 'total_amount_minor', 'total_amount');
  const commission = orderMoney(order, 'platform_commission_minor', 'platform_commission');
  const sellerNet = orderMoney(order, 'seller_net_amount_minor', 'seller_net_amount');
  if (total === 0) return null;
  if (total !== commission + sellerNet) {
    throw new Error(`Order ${String(order.order_number)} does not reconcile: total must equal seller net plus commission.`);
  }
  const currency = String(order.currency_code || 'BDT');
  const hasVerifiedAdvance = Boolean(db.prepare(
    `SELECT 1 FROM financial_journals WHERE source_type = 'order' AND source_id = ?
     AND journal_type = 'payment_receipt' AND status = 'posted' LIMIT 1`
  ).get(String(orderId)));
  const entries: JournalEntryInput[] = [
    {accountCode: hasVerifiedAdvance ? '2020' : '1010', debitMinor: total,
      description: hasVerifiedAdvance ? 'Recognize order against verified customer advance' : 'Delivered order receivable'},
  ];
  const sellerId = order.seller_id === null ? null : Number(order.seller_id);
  const shopId = order.shop_id === null ? null : Number(order.shop_id);
  if (sellerId && shopId && sellerNet > 0) {
    entries.push({accountCode: '2000', creditMinor: sellerNet, sellerId, shopId, description: 'Seller amount payable'});
  } else if (sellerNet > 0) {
    entries.push({accountCode: '4010', creditMinor: sellerNet, shopId, description: 'Official shop sales revenue'});
  }
  if (commission > 0) entries.push({accountCode: '4000', creditMinor: commission, description: 'Marketplace commission revenue'});
  return postJournal({
    journalType: 'order_delivery', sourceType: 'order', sourceId: orderId,
    currencyCode: currency, memo: `Delivery recognition for ${String(order.order_number)}`,
    actor, entries,
  });
}

export function postManualPaymentReceiptJournal(orderId: number, actor: JournalActor = {}): number {
  const order = db.prepare(
    `SELECT id, order_number, status, payment_method, currency_code, total_amount_minor
     FROM orders WHERE id = ?`
  ).get(orderId) as {id: number; order_number: string; status: string; payment_method: string; currency_code: string; total_amount_minor: number} | undefined;
  if (!order) throw new Error('Payment order not found.');
  if (order.payment_method !== 'Bank Transfer') throw new Error('This order is not configured for manual bank transfer.');
  if (!['pending','confirmed','packed','out_for_delivery','delivered'].includes(order.status)) {
    throw new Error('Payment cannot be recorded for a cancelled or returned order.');
  }
  if (!Number.isSafeInteger(order.total_amount_minor) || order.total_amount_minor <= 0) {
    throw new Error('Order amount is invalid for payment reconciliation.');
  }
  const hasDeliveryJournal = Boolean(db.prepare(
    `SELECT 1 FROM financial_journals WHERE source_type = 'order' AND source_id = ?
     AND journal_type = 'order_delivery' AND status = 'posted' LIMIT 1`
  ).get(String(orderId)));
  return postJournal({
    journalType: 'payment_receipt', sourceType: 'order', sourceId: orderId,
    currencyCode: order.currency_code || 'BDT',
    memo: `Verified bank transfer for ${order.order_number}`,
    actor,
    entries: [
      {accountCode: '1040', debitMinor: order.total_amount_minor, description: 'Verified bank funds received'},
      {accountCode: hasDeliveryJournal ? '1010' : '2020', creditMinor: order.total_amount_minor,
        description: hasDeliveryJournal ? 'Clear delivered order receivable' : 'Record customer advance before delivery'},
    ],
  });
}

export function postOrderReturnJournal(orderId: number, actor: JournalActor = {}): number | null {
  const order = db.prepare(
    `SELECT o.id, o.order_number, o.currency_code, o.cash_collected, o.total_amount_minor
     FROM orders o WHERE o.id = ? AND o.status = 'returned'`
  ).get(orderId) as {id: number; order_number: string; currency_code: string; cash_collected: number; total_amount_minor: number} | undefined;
  if (!order) throw new Error('Returned order not found.');
  if (order.total_amount_minor === 0) return null;
  const delivery = db.prepare(
    `SELECT j.id, j.currency_code FROM financial_journals j
     WHERE j.source_type = 'order' AND j.source_id = ? AND j.journal_type = 'order_delivery' AND j.status = 'posted'`
  ).get(String(orderId)) as {id: number; currency_code: string} | undefined;
  if (!delivery) throw new Error(`Order ${order.order_number} has no delivery journal. Reconcile legacy delivered orders before returning them.`);
  const alreadyReturned = db.prepare(
    "SELECT id, status FROM financial_journals WHERE source_type = 'order' AND source_id = ? AND journal_type = 'order_return'"
  ).get(String(orderId));
  if (alreadyReturned) {
    const returned = alreadyReturned as {id: number; status: string};
    if (returned.status !== 'posted') throw new Error('A prior draft return journal exists; inspect and repair it before retrying.');
    return returned.id;
  }

  const originalEntries = db.prepare(
    `SELECT a.code, e.debit_minor, e.credit_minor, e.seller_id, e.shop_id
     FROM financial_entries e JOIN financial_accounts a ON a.id = e.account_id
     WHERE e.journal_id = ? ORDER BY e.id`
  ).all(delivery.id) as Array<{code: string; debit_minor: number; credit_minor: number; seller_id: number | null; shop_id: number | null}>;
  // A partial refund may already have reversed part of the seller payable and
  // commission. The return journal must reverse only what remains, otherwise a
  // subsequent full return would double-credit the customer refund liability.
  const priorRefunds = db.prepare(
    `SELECT a.code, e.seller_id, e.shop_id, SUM(e.debit_minor) AS amount_minor
     FROM order_refund_requests r
     JOIN financial_journals j ON j.source_type = 'refund_request' AND j.source_id = CAST(r.id AS TEXT)
       AND j.journal_type = 'refund_approval' AND j.status = 'posted'
     JOIN financial_entries e ON e.journal_id = j.id
     JOIN financial_accounts a ON a.id = e.account_id
     WHERE r.order_id = ?
     GROUP BY a.code, e.seller_id, e.shop_id`
  ).all(orderId) as Array<{code: string; seller_id: number | null; shop_id: number | null; amount_minor: number}>;
  const priorByDimension = new Map(priorRefunds.map((row) => [
    `${row.code}|${row.seller_id ?? ''}|${row.shop_id ?? ''}`,
    Number(row.amount_minor),
  ]));
  const priorRefundAmountRow = db.prepare(
    `SELECT COALESCE(SUM(amount_minor), 0) AS amount FROM order_refund_requests
     WHERE order_id = ? AND status IN ('approved','paid')`
  ).get(orderId) as {amount: number};
  const priorRefundAmount = Number(priorRefundAmountRow.amount || 0);
  const remainingTotal = Math.max(0, order.total_amount_minor - priorRefundAmount);
  const entries: JournalEntryInput[] = [];
  const hasVerifiedAdvance = Boolean(db.prepare(
    `SELECT 1 FROM financial_journals WHERE source_type = 'order' AND source_id = ?
     AND journal_type = 'payment_receipt' AND status = 'posted' LIMIT 1`
  ).get(String(orderId)));
  const deliveryUsedCustomerAdvance = originalEntries.some((line) => line.code === '2020' && line.debit_minor > 0);
  for (const line of originalEntries) {
    if (line.code === '1010') {
      if (remainingTotal > 0) {
        entries.push({
          accountCode: (order.cash_collected || Boolean(db.prepare(
            `SELECT 1 FROM financial_journals WHERE source_type = 'order' AND source_id = ?
             AND journal_type = 'payment_receipt' AND status = 'posted' LIMIT 1`
          ).get(String(orderId)))) ? '2010' : '1010',
          creditMinor: remainingTotal,
          description: (order.cash_collected || Boolean(db.prepare(
            `SELECT 1 FROM financial_journals WHERE source_type = 'order' AND source_id = ?
             AND journal_type = 'payment_receipt' AND status = 'posted' LIMIT 1`
          ).get(String(orderId)))) ? 'Remaining customer refund payable on returned order' : 'Reverse unpaid COD receivable',
        });
      }
    } else {
      const key = `${line.code}|${line.seller_id ?? ''}|${line.shop_id ?? ''}`;
      const remainingLine = Math.max(0, line.credit_minor - (priorByDimension.get(key) || 0));
      if (remainingLine > 0) {
        if (line.code === '2000' && line.seller_id && line.shop_id) {
          const payable = getSellerPayableMinor(line.seller_id, line.shop_id, order.currency_code);
          const reserved = getReservedPayoutMinor(line.seller_id, line.shop_id, order.currency_code);
          if (remainingLine > Math.max(0, payable - reserved)) {
            throw new Error('Order return would consume seller funds reserved for an outstanding payout. Resolve or reject that payout request before completing the return.');
          }
        }
        entries.push({
          accountCode: line.code,
          debitMinor: remainingLine,
          sellerId: line.seller_id,
          shopId: line.shop_id,
          description: 'Reverse remaining delivered order revenue/payable',
        });
      }
    }
  }
  // A bank transfer received before delivery is first booked as a customer
  // advance, then consumed by the delivery journal (debit 2020). On return,
  // preserve the received bank funds as a customer refund liability instead of
  // attempting to reverse the already-cleared advance account.
  if (deliveryUsedCustomerAdvance && hasVerifiedAdvance && remainingTotal > 0) {
    entries.push({accountCode: '2010', creditMinor: remainingTotal, description: 'Customer refund payable for returned bank-transfer order'});
  }
  if (!entries.length) return null;
  return postJournal({
    journalType: 'order_return', sourceType: 'order', sourceId: orderId,
    currencyCode: delivery.currency_code, memo: `Return accounting for ${order.order_number}`,
    actor, entries,
  });
}

export function postCodCollectionJournal(orderId: number, actor: JournalActor = {}): number {
  const order = db.prepare(
    `SELECT id, order_number, status, payment_method, currency_code,
            total_amount, total_amount_minor FROM orders WHERE id = ?`
  ).get(orderId) as Record<string, unknown> | undefined;
  if (!order) throw new Error('Order not found.');
  if (order.status !== 'delivered' || order.payment_method !== 'Cash on Delivery') {
    throw new Error('COD collection can only be recorded for a delivered Cash on Delivery order.');
  }
  const deliveryJournal = db.prepare(
    `SELECT id FROM financial_journals WHERE source_type = 'order' AND source_id = ?
     AND journal_type = 'order_delivery' AND status = 'posted'`
  ).get(String(orderId));
  if (!deliveryJournal) throw new Error('This historical delivery has no posted delivery journal. Reconcile its opening balance before recording COD collection.');
  const amount = orderMoney(order, 'total_amount_minor', 'total_amount');
  if (amount <= 0) throw new Error('A zero-value order does not require a cash collection journal.');
  return postJournal({
    journalType: 'cod_collection', sourceType: 'order', sourceId: orderId,
    currencyCode: String(order.currency_code || 'BDT'),
    memo: `COD cash collected for ${String(order.order_number)}`,
    actor,
    entries: [
      {accountCode: '1000', debitMinor: amount, description: 'Cash received from COD order'},
      {accountCode: '1010', creditMinor: amount, description: 'Clear COD receivable'},
    ],
  });
}

export function getSellerPayableMinor(sellerId: number, shopId: number, currencyCode: string): number {
  const row = db.prepare(
    `SELECT COALESCE(SUM(e.credit_minor - e.debit_minor), 0) AS balance
     FROM financial_entries e JOIN financial_accounts a ON a.id = e.account_id
     JOIN financial_journals j ON j.id = e.journal_id
     WHERE a.code = '2000' AND j.status = 'posted' AND e.seller_id = ? AND e.shop_id = ? AND e.currency_code = ?`
  ).get(sellerId, shopId, currencyCode.toUpperCase()) as {balance: number};
  return safeSignedMinor(row.balance, 'Seller payable balance');
}

export function getReservedPayoutMinor(sellerId: number, shopId: number, currencyCode: string): number {
  const row = db.prepare(
    `SELECT COALESCE(SUM(amount_minor), 0) AS amount FROM seller_payout_requests
     WHERE seller_id = ? AND shop_id = ? AND currency_code = ? AND status IN ('requested','approved')`
  ).get(sellerId, shopId, currencyCode.toUpperCase()) as {amount: number};
  return safeMinor(row.amount, 'Reserved payout amount');
}

export function createSellerPayoutRequest(input: {
  sellerId: number; shopId: number; amountMinor: number; currencyCode: string;
  payoutMethod: 'bank_transfer' | 'mobile_financial_service' | 'cash'; sellerNote: string;
  idempotencyKey: string; requestHash: string;
}): number {
  const amountMinor = safeMinor(input.amountMinor, 'Payout amount');
  if (amountMinor <= 0) throw new Error('Payout amount must be greater than zero.');
  const previous = db.prepare(
    'SELECT id, request_hash FROM seller_payout_requests WHERE seller_id = ? AND idempotency_key = ?'
  ).get(input.sellerId, input.idempotencyKey) as {id: number; request_hash: string} | undefined;
  if (previous) {
    if (previous.request_hash !== input.requestHash) throw new Error('This idempotency key was already used for a different payout request.');
    return previous.id;
  }
  const available = getSellerPayableMinor(input.sellerId, input.shopId, input.currencyCode);
  const reserved = getReservedPayoutMinor(input.sellerId, input.shopId, input.currencyCode);
  if (amountMinor > available - reserved) throw new Error('Requested payout exceeds the available payable balance.');
  const result = db.prepare(
    `INSERT INTO seller_payout_requests
     (seller_id, shop_id, amount_minor, currency_code, payout_method, seller_note, idempotency_key, request_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(input.sellerId, input.shopId, amountMinor, input.currencyCode.toUpperCase(), input.payoutMethod, input.sellerNote.slice(0, 500), input.idempotencyKey, input.requestHash);
  return Number(result.lastInsertRowid);
}

export function postSellerPayoutJournal(requestId: number, actor: JournalActor): number {
  assertLedgerReadyForPayout();
  const request = db.prepare(
    `SELECT p.id, p.seller_id, p.shop_id, p.amount_minor, p.currency_code, p.status, sh.name AS shop_name
     FROM seller_payout_requests p JOIN shops sh ON sh.id = p.shop_id WHERE p.id = ?`
  ).get(requestId) as {id: number; seller_id: number; shop_id: number; amount_minor: number; currency_code: string; status: string; shop_name: string} | undefined;
  if (!request) throw new Error('Payout request not found.');
  if (request.status !== 'approved') throw new Error('Only approved payout requests can be marked as paid.');
  const payable = getSellerPayableMinor(request.seller_id, request.shop_id, request.currency_code);
  if (request.amount_minor > payable) throw new Error('Seller payable balance is insufficient for this payout.');
  return postJournal({
    journalType: 'seller_payout', sourceType: 'seller_payout_request', sourceId: requestId,
    currencyCode: request.currency_code, memo: `Manual seller payout for ${request.shop_name}`,
    actor,
    entries: [
      {accountCode: '2000', debitMinor: request.amount_minor, sellerId: request.seller_id, shopId: request.shop_id, description: 'Settle seller payable'},
      {accountCode: '1020', creditMinor: request.amount_minor, sellerId: request.seller_id, shopId: request.shop_id, description: 'Manual payout clearing'},
    ],
  });
}

export function getOpeningBalanceCandidates(): Array<{shop_id: number; shop_name: string; seller_id: number; seller_name: string; currency_code: string; legacy_order_count: number; legacy_return_count: number; legacy_gross_minor: number; legacy_seller_net_minor: number; legacy_returned_seller_net_minor: number}> {
  const rows = db.prepare(
    `SELECT sh.id AS shop_id, sh.name AS shop_name, sel.id AS seller_id, sel.full_name AS seller_name,
            UPPER(sh.currency_code) AS currency_code, COUNT(o.id) AS legacy_order_count,
            SUM(CASE WHEN o.status = 'returned' THEN 1 ELSE 0 END) AS legacy_return_count,
            COALESCE(SUM(CASE WHEN o.status = 'delivered' THEN o.total_amount_minor ELSE 0 END), 0) AS legacy_gross_minor,
            COALESCE(SUM(CASE WHEN o.status = 'delivered' THEN o.seller_net_amount_minor ELSE 0 END), 0) AS legacy_seller_net_minor,
            COALESCE(SUM(CASE WHEN o.status = 'returned' THEN o.seller_net_amount_minor ELSE 0 END), 0) AS legacy_returned_seller_net_minor
     FROM shops sh JOIN sellers sel ON sel.id = sh.seller_id
     JOIN orders o ON o.shop_id = sh.id AND o.status IN ('delivered','returned') AND o.total_amount_minor > 0
     WHERE NOT EXISTS (SELECT 1 FROM seller_opening_balances ob WHERE ob.shop_id = sh.id)
       AND NOT EXISTS (SELECT 1 FROM financial_journals j WHERE j.source_type = 'order'
         AND j.source_id = CAST(o.id AS TEXT) AND j.journal_type = 'order_delivery' AND j.status = 'posted')
     GROUP BY sh.id, sel.id ORDER BY sel.full_name, sh.name`
  ).all() as Array<{shop_id: number; shop_name: string; seller_id: number; seller_name: string; currency_code: string; legacy_order_count: number; legacy_return_count: number; legacy_gross_minor: number; legacy_seller_net_minor: number; legacy_returned_seller_net_minor: number}>;
  return rows.map((row) => ({
    ...row,
    legacy_gross_minor: safeMinor(row.legacy_gross_minor, 'Historical gross total'),
    legacy_seller_net_minor: safeMinor(row.legacy_seller_net_minor, 'Historical delivered seller net total'),
    legacy_returned_seller_net_minor: safeMinor(row.legacy_returned_seller_net_minor, 'Historical returned seller net total'),
  }));
}

export function createSellerOpeningBalance(input: {
  sellerId: number; shopId: number; amountMinor: number; currencyCode: string;
  legacyOrderCount: number; evidenceReference: string; adminNote: string; adminId: number;
}): number {
  const shop = db.prepare('SELECT seller_id, currency_code FROM shops WHERE id = ?').get(input.shopId) as {seller_id: number | null; currency_code: string} | undefined;
  if (!shop || shop.seller_id !== input.sellerId) throw new Error('Seller/shop ownership could not be verified.');
  if (shop.currency_code.toUpperCase() !== input.currencyCode.toUpperCase()) throw new Error('Currency changed during opening-balance reconciliation.');
  const candidates = getOpeningBalanceCandidates().find((item) => item.shop_id === input.shopId);
  if (!candidates || candidates.legacy_order_count !== input.legacyOrderCount) throw new Error('Legacy delivered-order set changed; refresh the reconciliation report and retry.');
  const existing = db.prepare('SELECT id FROM seller_opening_balances WHERE shop_id = ?').get(input.shopId) as {id: number} | undefined;
  if (existing) throw new Error('An opening balance has already been recorded for this shop.');
  const amountMinor = safeSignedMinor(input.amountMinor, 'Opening balance');
  if (!input.evidenceReference.trim()) throw new Error('Evidence reference is required.');
  if (amountMinor > 0) {
    postJournal({
      journalType: 'seller_opening_balance', sourceType: 'seller_opening_balance', sourceId: input.shopId,
      currencyCode: input.currencyCode, memo: `Opening payable for ${candidates.shop_name}; evidence ${input.evidenceReference}`,
      actor: {userId: input.adminId, role: 'admin'},
      entries: [
        {accountCode: '3000', debitMinor: amountMinor, description: 'Opening balance equity offset'},
        {accountCode: '2000', creditMinor: amountMinor, sellerId: input.sellerId, shopId: input.shopId, description: 'Verified opening seller payable'},
      ],
    });
  } else if (amountMinor < 0) {
    const amount = Math.abs(amountMinor);
    postJournal({
      journalType: 'seller_opening_balance', sourceType: 'seller_opening_balance', sourceId: input.shopId,
      currencyCode: input.currencyCode, memo: `Opening receivable for ${candidates.shop_name}; evidence ${input.evidenceReference}`,
      actor: {userId: input.adminId, role: 'admin'},
      entries: [
        {accountCode: '2000', debitMinor: amount, sellerId: input.sellerId, shopId: input.shopId, description: 'Verified seller receivable'},
        {accountCode: '3000', creditMinor: amount, description: 'Opening balance equity offset'},
      ],
    });
  }
  const result = db.prepare(
    `INSERT INTO seller_opening_balances
     (seller_id, shop_id, amount_minor, currency_code, legacy_order_count, evidence_reference, admin_note, reconciled_by_admin_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(input.sellerId, input.shopId, amountMinor, input.currencyCode.toUpperCase(), input.legacyOrderCount,
    input.evidenceReference.trim().slice(0, 120), input.adminNote.slice(0, 500), input.adminId);
  return Number(result.lastInsertRowid);
}

export function getFinancialAccountSummary(): Array<{code: string; name: string; account_type: string; currency_code: string | null; debit_minor: number; credit_minor: number; balance_minor: number}> {
  const rows = db.prepare(
    `SELECT a.code, a.name, a.account_type, e.currency_code,
            COALESCE(SUM(e.debit_minor), 0) AS debit_minor,
            COALESCE(SUM(e.credit_minor), 0) AS credit_minor,
            CASE WHEN a.account_type IN ('liability','equity','revenue')
              THEN COALESCE(SUM(e.credit_minor - e.debit_minor), 0)
              ELSE COALESCE(SUM(e.debit_minor - e.credit_minor), 0) END AS balance_minor
     FROM financial_accounts a LEFT JOIN financial_entries e ON e.account_id = a.id
     LEFT JOIN financial_journals j ON j.id = e.journal_id AND j.status = 'posted'
     WHERE a.is_active = 1 AND (e.id IS NULL OR j.status = 'posted')
     GROUP BY a.id, e.currency_code ORDER BY a.code, e.currency_code`
  ).all() as Array<{code: string; name: string; account_type: string; currency_code: string | null; debit_minor: number; credit_minor: number; balance_minor: number}>;
  return rows.map((row) => ({
    ...row,
    debit_minor: safeMinor(row.debit_minor, 'Account debit total'),
    credit_minor: safeMinor(row.credit_minor, 'Account credit total'),
    balance_minor: safeSignedMinor(row.balance_minor, 'Account balance'),
  }));
}

export type LedgerReconciliation = {
  unbalancedJournals: number;
  orphanDraftJournals: number;
  minorUnitMismatches: number;
  legacyDeliveredOrdersNotPosted: number;
  paymentIntentAmountMismatches: number;
  paymentReceiptMismatches: number;
  payoutJournalMismatches: number;
  refundDisbursementMismatches: number;
  payoutReservationsExceedPayable: number;
};

export function getLedgerReconciliation(): LedgerReconciliation {
  const unbalanced = db.prepare(
    `SELECT COUNT(*) AS c FROM (
       SELECT j.id FROM financial_journals j JOIN financial_entries e ON e.journal_id = j.id
       WHERE j.status = 'posted' GROUP BY j.id
       HAVING SUM(e.debit_minor) != SUM(e.credit_minor) OR COUNT(DISTINCT e.currency_code) > 1
     )`
  ).get() as {c: number};
  const drafts = db.prepare("SELECT COUNT(*) AS c FROM financial_journals WHERE status = 'draft'").get() as {c: number};
  const mismatches = db.prepare(
    `SELECT
       (SELECT COUNT(*) FROM orders WHERE total_amount_minor != CAST(ROUND(total_amount * 100.0) AS INTEGER)
          OR subtotal_minor != CAST(ROUND(subtotal * 100.0) AS INTEGER)
          OR discount_amount_minor != CAST(ROUND(discount_amount * 100.0) AS INTEGER)
          OR tax_amount_minor != CAST(ROUND(tax_amount * 100.0) AS INTEGER)
          OR delivery_charge_minor != CAST(ROUND(delivery_charge * 100.0) AS INTEGER)
          OR service_fee_minor != CAST(ROUND(COALESCE(service_fee, 0) * 100.0) AS INTEGER)
          OR platform_commission_minor != CAST(ROUND(COALESCE(platform_commission, 0) * 100.0) AS INTEGER)
          OR seller_net_amount_minor != CAST(ROUND(COALESCE(seller_net_amount, 0) * 100.0) AS INTEGER)) +
       (SELECT COUNT(*) FROM order_items WHERE line_total_minor != CAST(ROUND(line_total * 100.0) AS INTEGER)
          OR unit_price_minor != CAST(ROUND(unit_price * 100.0) AS INTEGER)
          OR item_extra_fee_minor != CAST(ROUND(COALESCE(item_extra_fee, 0) * 100.0) AS INTEGER)) +
       (SELECT COUNT(*) FROM products WHERE price_minor != CAST(ROUND(price * 100.0) AS INTEGER)
          OR (discount_price IS NULL AND discount_price_minor IS NOT NULL)
          OR (discount_price IS NOT NULL AND discount_price_minor != CAST(ROUND(discount_price * 100.0) AS INTEGER))
          OR extra_fee_minor != CAST(ROUND(COALESCE(extra_fee, 0) * 100.0) AS INTEGER)) AS c`
  ).get() as {c: number};
  const legacy = db.prepare(
    `SELECT COUNT(*) AS c FROM orders o JOIN shops sh ON sh.id = o.shop_id
     WHERE sh.seller_id IS NOT NULL AND o.status IN ('delivered','returned') AND o.total_amount_minor > 0
     AND NOT EXISTS (SELECT 1 FROM seller_opening_balances ob WHERE ob.shop_id = sh.id)
     AND NOT EXISTS (SELECT 1 FROM financial_journals j WHERE j.source_type = 'order'
       AND j.source_id = CAST(o.id AS TEXT) AND j.journal_type = 'order_delivery' AND j.status = 'posted')`
  ).get() as {c: number};
  const paymentIntentAmounts = db.prepare(
    `SELECT COUNT(*) AS c FROM payment_intents p JOIN orders o ON o.id = p.order_id
     WHERE p.amount_minor != o.total_amount_minor OR p.currency_code != o.currency_code`
  ).get() as {c: number};
  const paymentReceipts = db.prepare(
    `SELECT COUNT(*) AS c FROM payment_intents p
     WHERE (p.status = 'paid' AND NOT EXISTS (
       SELECT 1 FROM financial_journals j WHERE j.source_type = 'order'
         AND j.source_id = CAST(p.order_id AS TEXT) AND j.journal_type = 'payment_receipt' AND j.status = 'posted'
     )) OR (p.status != 'paid' AND EXISTS (
       SELECT 1 FROM financial_journals j WHERE j.source_type = 'order'
         AND j.source_id = CAST(p.order_id AS TEXT) AND j.journal_type = 'payment_receipt' AND j.status = 'posted'
     ))`
  ).get() as {c: number};
  const payoutJournals = db.prepare(
    `SELECT COUNT(*) AS c FROM seller_payout_requests p
     WHERE (p.status = 'paid' AND NOT EXISTS (
       SELECT 1 FROM financial_journals j WHERE j.source_type = 'seller_payout_request'
         AND j.source_id = CAST(p.id AS TEXT) AND j.journal_type = 'seller_payout' AND j.status = 'posted'
     )) OR (p.status != 'paid' AND EXISTS (
       SELECT 1 FROM financial_journals j WHERE j.source_type = 'seller_payout_request'
         AND j.source_id = CAST(p.id AS TEXT) AND j.journal_type = 'seller_payout' AND j.status = 'posted'
     ))`
  ).get() as {c: number};
  const refundDisbursements = db.prepare(
    `SELECT COUNT(*) AS c FROM order_refund_requests r
     WHERE (r.status = 'paid' AND NOT EXISTS (
       SELECT 1 FROM financial_journals j WHERE j.source_type = 'refund_request'
         AND j.source_id = CAST(r.id AS TEXT) AND j.journal_type = 'refund_disbursement' AND j.status = 'posted'
     )) OR (r.status != 'paid' AND EXISTS (
       SELECT 1 FROM financial_journals j WHERE j.source_type = 'refund_request'
         AND j.source_id = CAST(r.id AS TEXT) AND j.journal_type = 'refund_disbursement' AND j.status = 'posted'
     ))`
  ).get() as {c: number};
  const payoutReservations = db.prepare(
    `SELECT COUNT(*) AS c FROM (
       SELECT p.seller_id, p.shop_id, p.currency_code, SUM(p.amount_minor) AS reserved_minor,
         COALESCE((SELECT SUM(e.credit_minor - e.debit_minor)
           FROM financial_entries e
           JOIN financial_accounts a ON a.id = e.account_id
           JOIN financial_journals j ON j.id = e.journal_id
           WHERE a.code = '2000' AND j.status = 'posted'
             AND e.seller_id = p.seller_id AND e.shop_id = p.shop_id AND e.currency_code = p.currency_code), 0) AS payable_minor
       FROM seller_payout_requests p
       WHERE p.status IN ('requested','approved')
       GROUP BY p.seller_id, p.shop_id, p.currency_code
       HAVING SUM(p.amount_minor) > payable_minor
     )`
  ).get() as {c: number};
  return {
    unbalancedJournals: unbalanced.c,
    orphanDraftJournals: drafts.c,
    minorUnitMismatches: mismatches.c,
    legacyDeliveredOrdersNotPosted: legacy.c,
    paymentIntentAmountMismatches: paymentIntentAmounts.c,
    paymentReceiptMismatches: paymentReceipts.c,
    payoutJournalMismatches: payoutJournals.c,
    refundDisbursementMismatches: refundDisbursements.c,
    payoutReservationsExceedPayable: payoutReservations.c,
  };
}

/** Stop new seller approvals/payments whenever the financial control plane sees an unresolved mismatch. */
export function assertLedgerReadyForPayout(): void {
  const issues = getLedgerReconciliation();
  const blocking = (Object.keys(issues) as Array<keyof LedgerReconciliation>)
    .filter((key) => issues[key] > 0);
  if (blocking.length) {
    throw new Error(`Seller payout approval/payment is locked until financial reconciliation is clear. Outstanding checks: ${blocking.join(', ')}.`);
  }
}
