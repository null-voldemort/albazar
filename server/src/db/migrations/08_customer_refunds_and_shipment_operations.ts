import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 8,
    name: 'customer_refunds_and_shipment_operations',
    sql: `
      CREATE TABLE IF NOT EXISTS order_refund_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        refund_number TEXT NOT NULL UNIQUE,
        order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
        currency_code TEXT NOT NULL DEFAULT 'BDT',
        reason_code TEXT NOT NULL CHECK (reason_code IN ('damaged_item','missing_item','wrong_item','quality_issue','delivery_issue','other')),
        customer_note TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected','paid')),
        idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
        request_hash TEXT NOT NULL,
        admin_note TEXT NOT NULL DEFAULT '',
        refund_method TEXT NOT NULL DEFAULT '',
        external_reference TEXT NOT NULL DEFAULT '',
        requested_at TEXT NOT NULL DEFAULT (datetime('now')),
        reviewed_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TEXT,
        paid_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        paid_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(order_id, idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS idx_refunds_order_status ON order_refund_requests(order_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_refunds_status_date ON order_refund_requests(status, requested_at DESC);
      CREATE INDEX IF NOT EXISTS idx_refunds_user_date ON order_refund_requests(user_id, requested_at DESC);
      CREATE TRIGGER IF NOT EXISTS trg_refund_request_insert_status BEFORE INSERT ON order_refund_requests
      WHEN NEW.status != 'requested' BEGIN
        SELECT RAISE(ABORT, 'New refund requests must start in requested status');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_refund_request_valid_status BEFORE UPDATE OF status ON order_refund_requests
      WHEN NEW.status != OLD.status AND NOT (
        (OLD.status = 'requested' AND NEW.status IN ('approved','rejected')) OR
        (OLD.status = 'approved' AND NEW.status = 'paid')
      ) BEGIN
        SELECT RAISE(ABORT, 'Invalid refund request status transition');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_refund_request_paid_reference BEFORE UPDATE OF status ON order_refund_requests
      WHEN NEW.status = 'paid' AND (TRIM(NEW.external_reference) = '' OR TRIM(NEW.refund_method) = '' OR NEW.paid_at IS NULL) BEGIN
        SELECT RAISE(ABORT, 'Paid refunds require a method, reference and paid timestamp');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_refund_request_financial_fields_immutable
      BEFORE UPDATE OF order_id, user_id, amount_minor, currency_code, reason_code, idempotency_key, request_hash ON order_refund_requests BEGIN
        SELECT RAISE(ABORT, 'Refund request financial fields are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_refund_request_no_delete BEFORE DELETE ON order_refund_requests BEGIN
        SELECT RAISE(ABORT, 'Refund requests cannot be deleted');
      END;

      CREATE TABLE IF NOT EXISTS order_shipments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
        carrier_name TEXT NOT NULL,
        service_name TEXT NOT NULL DEFAULT '',
        tracking_number TEXT NOT NULL DEFAULT '',
        tracking_url TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'label_created' CHECK (status IN ('label_created','picked_up','in_transit','out_for_delivery','delivered','delivery_failed','returned_to_sender','cancelled')),
        estimated_delivery_at TEXT,
        shipping_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK (shipping_cost_minor BETWEEN 0 AND 9007199254740991),
        admin_note TEXT NOT NULL DEFAULT '',
        created_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK (tracking_url = '' OR lower(tracking_url) LIKE 'https://%')
      );
      CREATE INDEX IF NOT EXISTS idx_shipments_status_date ON order_shipments(status, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_shipments_tracking ON order_shipments(tracking_number) WHERE tracking_number != '';
      CREATE TRIGGER IF NOT EXISTS trg_shipment_initial_status BEFORE INSERT ON order_shipments
      WHEN NEW.status != 'label_created' BEGIN
        SELECT RAISE(ABORT, 'New shipments must start in label_created status');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_shipment_valid_status BEFORE UPDATE OF status ON order_shipments
      WHEN NEW.status != OLD.status AND NOT (
        (OLD.status = 'label_created' AND NEW.status IN ('picked_up','cancelled')) OR
        (OLD.status = 'picked_up' AND NEW.status IN ('in_transit','delivery_failed','returned_to_sender')) OR
        (OLD.status = 'in_transit' AND NEW.status IN ('out_for_delivery','delivery_failed','returned_to_sender')) OR
        (OLD.status = 'out_for_delivery' AND NEW.status IN ('delivered','delivery_failed','returned_to_sender')) OR
        (OLD.status = 'delivery_failed' AND NEW.status IN ('out_for_delivery','in_transit','returned_to_sender'))
      ) BEGIN
        SELECT RAISE(ABORT, 'Invalid shipment status transition');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_shipment_delivery_requires_order BEFORE UPDATE OF status ON order_shipments
      WHEN NEW.status = 'delivered' AND NOT EXISTS (
        SELECT 1 FROM orders o JOIN financial_journals j ON j.source_type = 'order'
          AND j.source_id = CAST(o.id AS TEXT) AND j.journal_type = 'order_delivery' AND j.status = 'posted'
        WHERE o.id = NEW.order_id AND o.status = 'delivered'
      ) BEGIN
        SELECT RAISE(ABORT, 'Shipment cannot be delivered before the order delivery journal is posted');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_shipment_tracking_locked_after_pickup
      BEFORE UPDATE OF carrier_name, tracking_number ON order_shipments
      WHEN OLD.status != 'label_created' AND
        (NEW.carrier_name != OLD.carrier_name OR NEW.tracking_number != OLD.tracking_number) BEGIN
        SELECT RAISE(ABORT, 'Carrier and tracking identifiers are locked after pickup');
      END;

      CREATE TABLE IF NOT EXISTS shipment_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shipment_id INTEGER NOT NULL REFERENCES order_shipments(id) ON DELETE RESTRICT,
        status TEXT NOT NULL CHECK (status IN ('label_created','picked_up','in_transit','out_for_delivery','delivered','delivery_failed','returned_to_sender','cancelled')),
        note TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'admin' CHECK (source IN ('admin','system','carrier')),
        event_key TEXT,
        created_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(shipment_id, event_key)
      );
      CREATE INDEX IF NOT EXISTS idx_shipment_events_timeline ON shipment_events(shipment_id, occurred_at DESC, id DESC);
      CREATE TRIGGER IF NOT EXISTS trg_shipment_event_no_update BEFORE UPDATE ON shipment_events BEGIN
        SELECT RAISE(ABORT, 'Shipment history events are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_shipment_event_no_delete BEFORE DELETE ON shipment_events BEGIN
        SELECT RAISE(ABORT, 'Shipment history events cannot be deleted');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_shipment_no_delete BEFORE DELETE ON order_shipments BEGIN
        SELECT RAISE(ABORT, 'Shipment records cannot be deleted; cancel the shipment instead');
      END;
    `,
  };
