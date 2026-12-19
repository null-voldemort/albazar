import db from '../database.ts';

import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 7,
    name: 'integer_money_and_double_entry_financial_ledger',
    preflight: () => {
      const checks: Array<[string, string]> = [
        ['products', 'price'], ['products', 'discount_price'], ['products', 'extra_fee'],
        ['orders', 'subtotal'], ['orders', 'discount_amount'], ['orders', 'tax_amount'],
        ['orders', 'delivery_charge'], ['orders', 'service_fee'], ['orders', 'total_amount'],
        ['orders', 'platform_commission'], ['orders', 'seller_net_amount'],
        ['order_items', 'unit_price'], ['order_items', 'item_extra_fee'], ['order_items', 'line_total'],
      ];
      for (const [table, column] of checks) {
        const row = db.prepare(
          `SELECT COUNT(*) AS count FROM ${table} WHERE ${column} IS NOT NULL AND (ABS(${column} * 100.0) > 9007199254740991 OR ${column} != ${column})`
        ).get() as {count: number};
        if (row.count > 0) {
          throw new Error(`Financial migration blocked: ${table}.${column} contains a value outside the safe integer minor-unit range. Back up and reconcile these rows before retrying.`);
        }
      }
    },
    sql: `
      ALTER TABLE products ADD COLUMN price_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE products ADD COLUMN discount_price_minor INTEGER;
      ALTER TABLE products ADD COLUMN extra_fee_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN currency_code TEXT NOT NULL DEFAULT 'BDT';
      ALTER TABLE orders ADD COLUMN subtotal_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN discount_amount_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN tax_amount_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN delivery_charge_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN service_fee_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN total_amount_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN platform_commission_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN seller_net_amount_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE order_items ADD COLUMN unit_price_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE order_items ADD COLUMN item_extra_fee_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE order_items ADD COLUMN line_total_minor INTEGER NOT NULL DEFAULT 0;

      UPDATE products SET price_minor = CAST(ROUND(price * 100.0) AS INTEGER),
        discount_price_minor = CASE WHEN discount_price IS NULL THEN NULL ELSE CAST(ROUND(discount_price * 100.0) AS INTEGER) END,
        extra_fee_minor = CAST(ROUND(COALESCE(extra_fee, 0) * 100.0) AS INTEGER);
      UPDATE orders SET subtotal_minor = CAST(ROUND(subtotal * 100.0) AS INTEGER),
        discount_amount_minor = CAST(ROUND(discount_amount * 100.0) AS INTEGER),
        tax_amount_minor = CAST(ROUND(tax_amount * 100.0) AS INTEGER),
        delivery_charge_minor = CAST(ROUND(delivery_charge * 100.0) AS INTEGER),
        service_fee_minor = CAST(ROUND(COALESCE(service_fee, 0) * 100.0) AS INTEGER),
        total_amount_minor = CAST(ROUND(total_amount * 100.0) AS INTEGER),
        platform_commission_minor = CAST(ROUND(COALESCE(platform_commission, 0) * 100.0) AS INTEGER),
        seller_net_amount_minor = CAST(ROUND(COALESCE(seller_net_amount, 0) * 100.0) AS INTEGER),
        currency_code = COALESCE((SELECT UPPER(sh.currency_code) FROM shops sh WHERE sh.id = orders.shop_id), 'BDT');
      UPDATE order_items SET unit_price_minor = CAST(ROUND(unit_price * 100.0) AS INTEGER),
        item_extra_fee_minor = CAST(ROUND(COALESCE(item_extra_fee, 0) * 100.0) AS INTEGER),
        line_total_minor = CAST(ROUND(line_total * 100.0) AS INTEGER);

      CREATE TRIGGER IF NOT EXISTS trg_products_money_insert AFTER INSERT ON products BEGIN
        UPDATE products SET price_minor = CAST(ROUND(NEW.price * 100.0) AS INTEGER),
          discount_price_minor = CASE WHEN NEW.discount_price IS NULL THEN NULL ELSE CAST(ROUND(NEW.discount_price * 100.0) AS INTEGER) END,
          extra_fee_minor = CAST(ROUND(COALESCE(NEW.extra_fee, 0) * 100.0) AS INTEGER) WHERE id = NEW.id;
      END;
      CREATE TRIGGER IF NOT EXISTS trg_products_money_update AFTER UPDATE OF price, discount_price, extra_fee ON products BEGIN
        UPDATE products SET price_minor = CAST(ROUND(NEW.price * 100.0) AS INTEGER),
          discount_price_minor = CASE WHEN NEW.discount_price IS NULL THEN NULL ELSE CAST(ROUND(NEW.discount_price * 100.0) AS INTEGER) END,
          extra_fee_minor = CAST(ROUND(COALESCE(NEW.extra_fee, 0) * 100.0) AS INTEGER) WHERE id = NEW.id;
      END;
      CREATE TRIGGER IF NOT EXISTS trg_orders_money_insert AFTER INSERT ON orders BEGIN
        UPDATE orders SET subtotal_minor = CAST(ROUND(NEW.subtotal * 100.0) AS INTEGER),
          discount_amount_minor = CAST(ROUND(NEW.discount_amount * 100.0) AS INTEGER),
          tax_amount_minor = CAST(ROUND(NEW.tax_amount * 100.0) AS INTEGER),
          delivery_charge_minor = CAST(ROUND(NEW.delivery_charge * 100.0) AS INTEGER),
          service_fee_minor = CAST(ROUND(COALESCE(NEW.service_fee, 0) * 100.0) AS INTEGER),
          total_amount_minor = CAST(ROUND(NEW.total_amount * 100.0) AS INTEGER),
          platform_commission_minor = CAST(ROUND(COALESCE(NEW.platform_commission, 0) * 100.0) AS INTEGER),
          seller_net_amount_minor = CAST(ROUND(COALESCE(NEW.seller_net_amount, 0) * 100.0) AS INTEGER),
          currency_code = COALESCE((SELECT UPPER(sh.currency_code) FROM shops sh WHERE sh.id = NEW.shop_id), NEW.currency_code, 'BDT')
        WHERE id = NEW.id;
      END;
      CREATE TRIGGER IF NOT EXISTS trg_orders_money_update AFTER UPDATE OF subtotal, discount_amount, tax_amount, delivery_charge, service_fee, total_amount, platform_commission, seller_net_amount, shop_id ON orders BEGIN
        UPDATE orders SET subtotal_minor = CAST(ROUND(NEW.subtotal * 100.0) AS INTEGER),
          discount_amount_minor = CAST(ROUND(NEW.discount_amount * 100.0) AS INTEGER),
          tax_amount_minor = CAST(ROUND(NEW.tax_amount * 100.0) AS INTEGER),
          delivery_charge_minor = CAST(ROUND(NEW.delivery_charge * 100.0) AS INTEGER),
          service_fee_minor = CAST(ROUND(COALESCE(NEW.service_fee, 0) * 100.0) AS INTEGER),
          total_amount_minor = CAST(ROUND(NEW.total_amount * 100.0) AS INTEGER),
          platform_commission_minor = CAST(ROUND(COALESCE(NEW.platform_commission, 0) * 100.0) AS INTEGER),
          seller_net_amount_minor = CAST(ROUND(COALESCE(NEW.seller_net_amount, 0) * 100.0) AS INTEGER),
          currency_code = COALESCE((SELECT UPPER(sh.currency_code) FROM shops sh WHERE sh.id = NEW.shop_id), NEW.currency_code, 'BDT')
        WHERE id = NEW.id;
      END;
      CREATE TRIGGER IF NOT EXISTS trg_order_items_money_insert AFTER INSERT ON order_items BEGIN
        UPDATE order_items SET unit_price_minor = CAST(ROUND(NEW.unit_price * 100.0) AS INTEGER),
          item_extra_fee_minor = CAST(ROUND(COALESCE(NEW.item_extra_fee, 0) * 100.0) AS INTEGER),
          line_total_minor = CAST(ROUND(NEW.line_total * 100.0) AS INTEGER) WHERE id = NEW.id;
      END;
      CREATE TRIGGER IF NOT EXISTS trg_order_items_money_update AFTER UPDATE OF unit_price, item_extra_fee, line_total ON order_items BEGIN
        UPDATE order_items SET unit_price_minor = CAST(ROUND(NEW.unit_price * 100.0) AS INTEGER),
          item_extra_fee_minor = CAST(ROUND(COALESCE(NEW.item_extra_fee, 0) * 100.0) AS INTEGER),
          line_total_minor = CAST(ROUND(NEW.line_total * 100.0) AS INTEGER) WHERE id = NEW.id;
      END;

      CREATE TRIGGER IF NOT EXISTS trg_products_money_safe_insert BEFORE INSERT ON products BEGIN
        SELECT CASE WHEN ABS(NEW.price * 100.0) > 9007199254740991 OR
          (NEW.discount_price IS NOT NULL AND ABS(NEW.discount_price * 100.0) > 9007199254740991) OR
          ABS(COALESCE(NEW.extra_fee, 0) * 100.0) > 9007199254740991
          THEN RAISE(ABORT, 'Product money value exceeds the safe minor-unit range') END;
      END;
      CREATE TRIGGER IF NOT EXISTS trg_products_money_safe_update BEFORE UPDATE OF price, discount_price, extra_fee ON products BEGIN
        SELECT CASE WHEN ABS(NEW.price * 100.0) > 9007199254740991 OR
          (NEW.discount_price IS NOT NULL AND ABS(NEW.discount_price * 100.0) > 9007199254740991) OR
          ABS(COALESCE(NEW.extra_fee, 0) * 100.0) > 9007199254740991
          THEN RAISE(ABORT, 'Product money value exceeds the safe minor-unit range') END;
      END;
      CREATE TRIGGER IF NOT EXISTS trg_orders_money_safe_insert BEFORE INSERT ON orders BEGIN
        SELECT CASE WHEN ABS(NEW.subtotal * 100.0) > 9007199254740991 OR
          ABS(NEW.discount_amount * 100.0) > 9007199254740991 OR ABS(NEW.tax_amount * 100.0) > 9007199254740991 OR
          ABS(NEW.delivery_charge * 100.0) > 9007199254740991 OR ABS(COALESCE(NEW.service_fee, 0) * 100.0) > 9007199254740991 OR
          ABS(NEW.total_amount * 100.0) > 9007199254740991 OR ABS(COALESCE(NEW.platform_commission, 0) * 100.0) > 9007199254740991 OR
          ABS(COALESCE(NEW.seller_net_amount, 0) * 100.0) > 9007199254740991
          THEN RAISE(ABORT, 'Order money value exceeds the safe minor-unit range') END;
      END;
      CREATE TRIGGER IF NOT EXISTS trg_orders_money_safe_update BEFORE UPDATE OF subtotal, discount_amount, tax_amount, delivery_charge, service_fee, total_amount, platform_commission, seller_net_amount ON orders BEGIN
        SELECT CASE WHEN ABS(NEW.subtotal * 100.0) > 9007199254740991 OR
          ABS(NEW.discount_amount * 100.0) > 9007199254740991 OR ABS(NEW.tax_amount * 100.0) > 9007199254740991 OR
          ABS(NEW.delivery_charge * 100.0) > 9007199254740991 OR ABS(COALESCE(NEW.service_fee, 0) * 100.0) > 9007199254740991 OR
          ABS(NEW.total_amount * 100.0) > 9007199254740991 OR ABS(COALESCE(NEW.platform_commission, 0) * 100.0) > 9007199254740991 OR
          ABS(COALESCE(NEW.seller_net_amount, 0) * 100.0) > 9007199254740991
          THEN RAISE(ABORT, 'Order money value exceeds the safe minor-unit range') END;
      END;
      CREATE TRIGGER IF NOT EXISTS trg_order_items_money_safe_insert BEFORE INSERT ON order_items BEGIN
        SELECT CASE WHEN ABS(NEW.unit_price * 100.0) > 9007199254740991 OR
          ABS(COALESCE(NEW.item_extra_fee, 0) * 100.0) > 9007199254740991 OR
          ABS(NEW.line_total * 100.0) > 9007199254740991
          THEN RAISE(ABORT, 'Order item money value exceeds the safe minor-unit range') END;
      END;
      CREATE TRIGGER IF NOT EXISTS trg_order_items_money_safe_update BEFORE UPDATE OF unit_price, item_extra_fee, line_total ON order_items BEGIN
        SELECT CASE WHEN ABS(NEW.unit_price * 100.0) > 9007199254740991 OR
          ABS(COALESCE(NEW.item_extra_fee, 0) * 100.0) > 9007199254740991 OR
          ABS(NEW.line_total * 100.0) > 9007199254740991
          THEN RAISE(ABORT, 'Order item money value exceeds the safe minor-unit range') END;
      END;

      CREATE TABLE IF NOT EXISTS financial_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        account_type TEXT NOT NULL CHECK (account_type IN ('asset','liability','equity','revenue','expense')),
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT OR IGNORE INTO financial_accounts (code, name, account_type) VALUES
        ('1000', 'Cash on hand', 'asset'),
        ('1010', 'Cash on delivery receivable', 'asset'),
        ('1020', 'Payout clearing', 'asset'),
        ('2000', 'Seller payable', 'liability'),
        ('2010', 'Customer refund payable', 'liability'),
        ('4000', 'Marketplace commission revenue', 'revenue'),
        ('4010', 'Official shop sales revenue', 'revenue'),
        ('3000', 'Opening balance equity', 'equity');

      CREATE TABLE IF NOT EXISTS financial_journals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        journal_number TEXT NOT NULL UNIQUE,
        journal_type TEXT NOT NULL,
        source_type TEXT NOT NULL,
        source_id TEXT NOT NULL,
        currency_code TEXT NOT NULL DEFAULT 'BDT',
        memo TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted')),
        created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_by_role TEXT NOT NULL DEFAULT 'system',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        posted_at TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_financial_journal_source
        ON financial_journals(source_type, source_id, journal_type);
      CREATE INDEX IF NOT EXISTS idx_financial_journals_date ON financial_journals(created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_financial_journals_status ON financial_journals(status, created_at);

      CREATE TABLE IF NOT EXISTS financial_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        journal_id INTEGER NOT NULL REFERENCES financial_journals(id) ON DELETE RESTRICT,
        account_id INTEGER NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
        currency_code TEXT NOT NULL DEFAULT 'BDT',
        debit_minor INTEGER NOT NULL DEFAULT 0 CHECK (debit_minor BETWEEN 0 AND 9007199254740991),
        credit_minor INTEGER NOT NULL DEFAULT 0 CHECK (credit_minor BETWEEN 0 AND 9007199254740991),
        seller_id INTEGER REFERENCES sellers(id) ON DELETE RESTRICT,
        shop_id INTEGER REFERENCES shops(id) ON DELETE RESTRICT,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK ((debit_minor > 0 AND credit_minor = 0) OR (credit_minor > 0 AND debit_minor = 0))
      );
      CREATE TRIGGER IF NOT EXISTS trg_financial_entry_seller_dimension BEFORE INSERT ON financial_entries
      WHEN (SELECT code FROM financial_accounts WHERE id = NEW.account_id) = '2000' AND
        (NEW.seller_id IS NULL OR NEW.shop_id IS NULL OR
         (SELECT seller_id FROM shops WHERE id = NEW.shop_id) != NEW.seller_id) BEGIN
        SELECT RAISE(ABORT, 'Seller payable entries require a matching seller and shop');
      END;
      CREATE INDEX IF NOT EXISTS idx_financial_entries_journal ON financial_entries(journal_id, id);
      CREATE INDEX IF NOT EXISTS idx_financial_entries_account_currency ON financial_entries(account_id, currency_code);
      CREATE INDEX IF NOT EXISTS idx_financial_entries_seller_shop ON financial_entries(seller_id, shop_id, currency_code);

      CREATE TRIGGER IF NOT EXISTS trg_financial_journal_insert_draft BEFORE INSERT ON financial_journals
      WHEN NEW.status != 'draft' BEGIN
        SELECT RAISE(ABORT, 'Financial journals must be created as drafts before posting');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_financial_post_balanced BEFORE UPDATE OF status ON financial_journals
      WHEN OLD.status = 'draft' AND NEW.status = 'posted' BEGIN
        SELECT CASE WHEN (SELECT COUNT(*) FROM financial_entries WHERE journal_id = NEW.id) < 2
          THEN RAISE(ABORT, 'A financial journal needs at least two entries') END;
        SELECT CASE WHEN EXISTS (
          SELECT currency_code FROM financial_entries WHERE journal_id = NEW.id
          GROUP BY currency_code HAVING SUM(debit_minor) != SUM(credit_minor)
        ) THEN RAISE(ABORT, 'Financial journal is not balanced') END;
        SELECT CASE WHEN EXISTS (
          SELECT 1 FROM financial_entries WHERE journal_id = NEW.id AND currency_code != NEW.currency_code
        ) THEN RAISE(ABORT, 'Journal entry currency does not match journal currency') END;
      END;
      CREATE TRIGGER IF NOT EXISTS trg_financial_entry_no_insert_posted BEFORE INSERT ON financial_entries
      WHEN (SELECT status FROM financial_journals WHERE id = NEW.journal_id) = 'posted' BEGIN
        SELECT RAISE(ABORT, 'Posted financial entries are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_financial_entry_seller_dimension_update BEFORE UPDATE OF account_id, seller_id, shop_id ON financial_entries
      WHEN (SELECT code FROM financial_accounts WHERE id = NEW.account_id) = '2000' AND
        (NEW.seller_id IS NULL OR NEW.shop_id IS NULL OR
         (SELECT seller_id FROM shops WHERE id = NEW.shop_id) != NEW.seller_id) BEGIN
        SELECT RAISE(ABORT, 'Seller payable entries require a matching seller and shop');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_financial_entry_no_update_posted BEFORE UPDATE ON financial_entries
      WHEN (SELECT status FROM financial_journals WHERE id = OLD.journal_id) = 'posted' BEGIN
        SELECT RAISE(ABORT, 'Posted financial entries are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_financial_entry_no_delete_posted BEFORE DELETE ON financial_entries
      WHEN (SELECT status FROM financial_journals WHERE id = OLD.journal_id) = 'posted' BEGIN
        SELECT RAISE(ABORT, 'Posted financial entries are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_financial_journal_no_update_posted BEFORE UPDATE ON financial_journals
      WHEN OLD.status = 'posted' BEGIN
        SELECT RAISE(ABORT, 'Posted financial journals are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_financial_journal_no_delete_posted BEFORE DELETE ON financial_journals
      WHEN OLD.status = 'posted' BEGIN
        SELECT RAISE(ABORT, 'Posted financial journals cannot be deleted');
      END;

      CREATE TABLE IF NOT EXISTS seller_payout_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seller_id INTEGER NOT NULL REFERENCES sellers(id) ON DELETE RESTRICT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
        amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
        currency_code TEXT NOT NULL DEFAULT 'BDT',
        payout_method TEXT NOT NULL CHECK (payout_method IN ('bank_transfer','mobile_financial_service','cash')),
        status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected','paid')),
        seller_note TEXT NOT NULL DEFAULT '',
        idempotency_key TEXT,
        request_hash TEXT,
        admin_note TEXT NOT NULL DEFAULT '',
        external_reference TEXT NOT NULL DEFAULT '',
        requested_at TEXT NOT NULL DEFAULT (datetime('now')),
        reviewed_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TEXT,
        paid_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK ((idempotency_key IS NULL AND request_hash IS NULL) OR
               (idempotency_key IS NOT NULL AND request_hash IS NOT NULL AND length(idempotency_key) BETWEEN 16 AND 128))
      );
      CREATE TABLE IF NOT EXISTS seller_opening_balances (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seller_id INTEGER NOT NULL REFERENCES sellers(id) ON DELETE RESTRICT,
        shop_id INTEGER NOT NULL UNIQUE REFERENCES shops(id) ON DELETE RESTRICT,
        amount_minor INTEGER NOT NULL DEFAULT 0 CHECK (amount_minor BETWEEN -9007199254740991 AND 9007199254740991),
        currency_code TEXT NOT NULL DEFAULT 'BDT',
        legacy_order_count INTEGER NOT NULL DEFAULT 0 CHECK (legacy_order_count >= 0),
        evidence_reference TEXT NOT NULL CHECK (length(trim(evidence_reference)) BETWEEN 3 AND 120),
        admin_note TEXT NOT NULL DEFAULT '',
        reconciled_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reconciled_at TEXT NOT NULL DEFAULT (datetime('now')),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_seller_opening_balance_seller ON seller_opening_balances(seller_id, shop_id);
      CREATE TRIGGER IF NOT EXISTS trg_seller_opening_balance_no_update BEFORE UPDATE ON seller_opening_balances BEGIN
        SELECT RAISE(ABORT, 'Seller opening balance reconciliations are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_seller_opening_balance_no_delete BEFORE DELETE ON seller_opening_balances BEGIN
        SELECT RAISE(ABORT, 'Seller opening balance reconciliations cannot be deleted');
      END;

      CREATE INDEX IF NOT EXISTS idx_payout_requests_seller_status ON seller_payout_requests(seller_id, shop_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_payout_requests_status_date ON seller_payout_requests(status, created_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_payout_request_idempotency ON seller_payout_requests(seller_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
      CREATE TRIGGER IF NOT EXISTS trg_payout_request_insert_status BEFORE INSERT ON seller_payout_requests
      WHEN NEW.status != 'requested' BEGIN
        SELECT RAISE(ABORT, 'New payout requests must start in requested status');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_payout_request_valid_status BEFORE UPDATE OF status ON seller_payout_requests
      WHEN NEW.status != OLD.status AND NOT (
        (OLD.status = 'requested' AND NEW.status IN ('approved','rejected')) OR
        (OLD.status = 'approved' AND NEW.status IN ('rejected','paid'))
      ) BEGIN
        SELECT RAISE(ABORT, 'Invalid payout request status transition');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_payout_request_paid_reference BEFORE UPDATE OF status ON seller_payout_requests
      WHEN NEW.status = 'paid' AND (TRIM(NEW.external_reference) = '' OR NEW.paid_at IS NULL) BEGIN
        SELECT RAISE(ABORT, 'Paid payout requires a transfer reference and paid timestamp');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_payout_request_financial_fields_immutable BEFORE UPDATE OF seller_id, shop_id, amount_minor, currency_code, payout_method, idempotency_key, request_hash ON seller_payout_requests BEGIN
        SELECT RAISE(ABORT, 'Payout request financial fields are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_payout_request_no_delete BEFORE DELETE ON seller_payout_requests BEGIN
        SELECT RAISE(ABORT, 'Payout requests cannot be deleted');
      END;
    `,
  };
