import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 9,
    name: 'refund_request_serialization_and_reference_integrity',
    sql: `
      -- The request service uses an IMMEDIATE transaction; these triggers are a second
      -- enforcement layer so direct or future code paths cannot over-reserve a refund.
      CREATE TRIGGER IF NOT EXISTS trg_refund_policy_enabled BEFORE INSERT ON order_refund_requests
      WHEN COALESCE((SELECT value FROM settings WHERE key = 'refunds_enabled'), 'true') != 'true' BEGIN
        SELECT RAISE(ABORT, 'Customer refund requests are disabled');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_refund_policy_window BEFORE INSERT ON order_refund_requests
      WHEN datetime((SELECT created_at FROM orders WHERE id = NEW.order_id)) < datetime(
        'now', '-' || CASE
          WHEN CAST(COALESCE((SELECT value FROM settings WHERE key = 'refund_window_days'), '30') AS INTEGER) BETWEEN 1 AND 365
          THEN CAST(COALESCE((SELECT value FROM settings WHERE key = 'refund_window_days'), '30') AS INTEGER)
          ELSE 30 END || ' days'
      ) BEGIN
        SELECT RAISE(ABORT, 'Refund request window has expired');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_refund_policy_request_limit BEFORE INSERT ON order_refund_requests
      WHEN (SELECT COUNT(*) FROM order_refund_requests WHERE order_id = NEW.order_id) >= CASE
        WHEN CAST(COALESCE((SELECT value FROM settings WHERE key = 'refund_max_requests_per_order'), '5') AS INTEGER) BETWEEN 1 AND 20
        THEN CAST(COALESCE((SELECT value FROM settings WHERE key = 'refund_max_requests_per_order'), '5') AS INTEGER)
        ELSE 5 END BEGIN
        SELECT RAISE(ABORT, 'Maximum refund requests per order reached');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_refund_amount_reservation_limit BEFORE INSERT ON order_refund_requests
      WHEN COALESCE((SELECT SUM(amount_minor) FROM order_refund_requests
        WHERE order_id = NEW.order_id AND status IN ('requested','approved','paid')), 0) + NEW.amount_minor >
        COALESCE((SELECT total_amount_minor FROM orders WHERE id = NEW.order_id), 0) BEGIN
        SELECT RAISE(ABORT, 'Refund reservations exceed order total');
      END;

      -- FK ON DELETE SET NULL must be allowed for an erased account reference while
      -- preventing financial or identity reassignment on normal application writes.
      DROP TRIGGER IF EXISTS trg_refund_request_financial_fields_immutable;
      CREATE TRIGGER trg_refund_request_financial_fields_immutable
      BEFORE UPDATE ON order_refund_requests
      WHEN NEW.refund_number IS NOT OLD.refund_number
        OR NEW.order_id IS NOT OLD.order_id
        OR (NEW.user_id IS NOT OLD.user_id AND NEW.user_id IS NOT NULL)
        OR NEW.amount_minor IS NOT OLD.amount_minor
        OR NEW.currency_code IS NOT OLD.currency_code
        OR NEW.reason_code IS NOT OLD.reason_code
        OR NEW.idempotency_key IS NOT OLD.idempotency_key
        OR NEW.request_hash IS NOT OLD.request_hash BEGIN
        SELECT RAISE(ABORT, 'Refund request financial fields are immutable');
      END;

      -- Reconciliation rows stay immutable, while the nullable actor FK can be cleared
      -- if an administrator account is removed under the platform's retention rules.
      DROP TRIGGER IF EXISTS trg_seller_opening_balance_no_update;
      CREATE TRIGGER trg_seller_opening_balance_no_update BEFORE UPDATE ON seller_opening_balances
      WHEN NEW.seller_id IS NOT OLD.seller_id
        OR NEW.shop_id IS NOT OLD.shop_id
        OR NEW.amount_minor IS NOT OLD.amount_minor
        OR NEW.currency_code IS NOT OLD.currency_code
        OR NEW.legacy_order_count IS NOT OLD.legacy_order_count
        OR NEW.evidence_reference IS NOT OLD.evidence_reference
        OR NEW.admin_note IS NOT OLD.admin_note
        OR (NEW.reconciled_by_admin_id IS NOT OLD.reconciled_by_admin_id AND NEW.reconciled_by_admin_id IS NOT NULL)
        OR NEW.reconciled_at IS NOT OLD.reconciled_at
        OR NEW.created_at IS NOT OLD.created_at BEGIN
        SELECT RAISE(ABORT, 'Seller opening balance reconciliations are immutable');
      END;
    `,
  };
