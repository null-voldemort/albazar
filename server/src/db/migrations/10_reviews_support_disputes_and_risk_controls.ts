import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 10,
    name: 'reviews_support_disputes_and_risk_controls',
    sql: `
      CREATE TABLE IF NOT EXISTS product_reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
        order_item_id INTEGER NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
        shop_id INTEGER REFERENCES shops(id) ON DELETE SET NULL,
        seller_id INTEGER REFERENCES sellers(id) ON DELETE SET NULL,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
        title TEXT NOT NULL DEFAULT '' CHECK (length(title) <= 120),
        review_text TEXT NOT NULL CHECK (length(review_text) BETWEEN 10 AND 2000),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','rejected','hidden')),
        admin_note TEXT NOT NULL DEFAULT '',
        seller_response TEXT NOT NULL DEFAULT '',
        seller_responded_at TEXT,
        moderated_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        moderated_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(order_item_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_reviews_product_status_date ON product_reviews(product_id, status, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_reviews_shop_status_date ON product_reviews(shop_id, status, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_reviews_user_date ON product_reviews(user_id, created_at DESC);
      CREATE TRIGGER IF NOT EXISTS trg_review_insert_pending BEFORE INSERT ON product_reviews
      WHEN NEW.status != 'pending' BEGIN
        SELECT RAISE(ABORT, 'New reviews must start in pending moderation');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_review_verified_purchase BEFORE INSERT ON product_reviews
      WHEN NOT EXISTS (
        SELECT 1 FROM order_items oi JOIN orders o ON o.id = oi.order_id
        LEFT JOIN products p ON p.id = oi.product_id
        LEFT JOIN shops sh ON sh.id = COALESCE(oi.shop_id, p.shop_id)
        WHERE oi.id = NEW.order_item_id AND oi.order_id = NEW.order_id
          AND oi.product_id = NEW.product_id AND o.user_id = NEW.user_id
          AND o.status = 'delivered'
          AND COALESCE(oi.shop_id, p.shop_id) IS NEW.shop_id
          AND sh.seller_id IS NEW.seller_id
      ) BEGIN
        SELECT RAISE(ABORT, 'Review requires a delivered purchase by the same customer and the correct seller');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_review_policy_enabled BEFORE INSERT ON product_reviews
      WHEN COALESCE((SELECT value FROM settings WHERE key = 'reviews_enabled'), 'true') != 'true' BEGIN
        SELECT RAISE(ABORT, 'Product reviews are disabled');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_review_valid_status BEFORE UPDATE OF status ON product_reviews
      WHEN NEW.status != OLD.status AND NOT (
        (OLD.status = 'pending' AND NEW.status IN ('published','rejected')) OR
        (OLD.status = 'published' AND NEW.status = 'hidden') OR
        (OLD.status = 'hidden' AND NEW.status = 'published')
      ) BEGIN
        SELECT RAISE(ABORT, 'Invalid review moderation transition');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_review_content_immutable BEFORE UPDATE ON product_reviews
      WHEN NEW.order_id IS NOT OLD.order_id OR NEW.order_item_id IS NOT OLD.order_item_id
        OR NEW.product_id IS NOT OLD.product_id OR NEW.shop_id IS NOT OLD.shop_id
        OR NEW.seller_id IS NOT OLD.seller_id OR NEW.user_id IS NOT OLD.user_id
        OR NEW.rating IS NOT OLD.rating OR NEW.title IS NOT OLD.title
        OR NEW.review_text IS NOT OLD.review_text OR NEW.created_at IS NOT OLD.created_at BEGIN
        SELECT RAISE(ABORT, 'Review purchase proof and submitted content are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_review_seller_response_once BEFORE UPDATE OF seller_response ON product_reviews
      WHEN OLD.seller_response != '' OR NEW.seller_response = '' OR NEW.seller_response IS NULL BEGIN
        SELECT RAISE(ABORT, 'Seller response can be added once and cannot be removed');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_review_seller_response_length BEFORE UPDATE OF seller_response ON product_reviews
      WHEN length(NEW.seller_response) NOT BETWEEN 10 AND 1500 BEGIN
        SELECT RAISE(ABORT, 'Seller response must contain 10 to 1500 characters');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_review_no_delete BEFORE DELETE ON product_reviews BEGIN
        SELECT RAISE(ABORT, 'Reviews cannot be deleted; use moderation status');
      END;

      CREATE TABLE IF NOT EXISTS support_tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_number TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        order_id INTEGER REFERENCES orders(id) ON DELETE RESTRICT,
        category TEXT NOT NULL CHECK (category IN ('general','order','payment','delivery','product','seller','account','other')),
        subject TEXT NOT NULL CHECK (length(subject) BETWEEN 4 AND 140),
        priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','high','urgent')),
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','waiting_customer','resolved','closed')),
        assigned_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        last_message_at TEXT NOT NULL DEFAULT (datetime('now')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_support_user_date ON support_tickets(user_id, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_support_status_priority ON support_tickets(status, priority, last_message_at DESC);
      CREATE TABLE IF NOT EXISTS support_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
        sender_type TEXT NOT NULL CHECK (sender_type IN ('customer','admin','seller','system')),
        sender_id INTEGER,
        body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
        is_internal INTEGER NOT NULL DEFAULT 0 CHECK (is_internal IN (0,1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK (is_internal = 0 OR sender_type = 'admin')
      );
      CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages(ticket_id, id ASC);
      CREATE TRIGGER IF NOT EXISTS trg_support_message_no_update BEFORE UPDATE ON support_messages BEGIN
        SELECT RAISE(ABORT, 'Support messages are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_support_message_no_delete BEFORE DELETE ON support_messages BEGIN
        SELECT RAISE(ABORT, 'Support messages cannot be deleted');
      END;
      CREATE TABLE IF NOT EXISTS support_ticket_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
        from_status TEXT,
        to_status TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        actor_type TEXT NOT NULL CHECK (actor_type IN ('customer','admin','seller','system')),
        actor_id INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_support_events_ticket ON support_ticket_events(ticket_id, id ASC);
      CREATE TRIGGER IF NOT EXISTS trg_support_event_no_update BEFORE UPDATE ON support_ticket_events BEGIN
        SELECT RAISE(ABORT, 'Support ticket history is immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_support_event_no_delete BEFORE DELETE ON support_ticket_events BEGIN
        SELECT RAISE(ABORT, 'Support ticket history cannot be deleted');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_support_ticket_policy BEFORE INSERT ON support_tickets
      WHEN COALESCE((SELECT value FROM settings WHERE key = 'support_enabled'), 'true') != 'true'
        OR (SELECT COUNT(*) FROM support_tickets WHERE user_id = NEW.user_id AND status IN ('open','in_progress','waiting_customer')) >= CASE
          WHEN CAST(COALESCE((SELECT value FROM settings WHERE key = 'support_max_open_tickets'), '5') AS INTEGER) BETWEEN 1 AND 30
          THEN CAST(COALESCE((SELECT value FROM settings WHERE key = 'support_max_open_tickets'), '5') AS INTEGER)
          ELSE 5 END BEGIN
        SELECT RAISE(ABORT, 'Support request policy limit reached');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_support_ticket_status_transition BEFORE UPDATE OF status ON support_tickets
      WHEN NEW.status != OLD.status AND NOT (
        (OLD.status = 'open' AND NEW.status IN ('in_progress','waiting_customer','resolved','closed')) OR
        (OLD.status = 'in_progress' AND NEW.status IN ('open','waiting_customer','resolved','closed')) OR
        (OLD.status = 'waiting_customer' AND NEW.status IN ('open','in_progress','resolved','closed')) OR
        (OLD.status = 'resolved' AND NEW.status IN ('open','closed'))
      ) BEGIN
        SELECT RAISE(ABORT, 'Invalid support ticket status transition');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_support_ticket_reopen_policy BEFORE UPDATE OF status ON support_tickets
      WHEN NEW.status IN ('open','in_progress','waiting_customer')
        AND OLD.status NOT IN ('open','in_progress','waiting_customer')
        AND (SELECT COUNT(*) FROM support_tickets WHERE user_id = NEW.user_id
             AND id != NEW.id AND status IN ('open','in_progress','waiting_customer')) >= CASE
          WHEN CAST(COALESCE((SELECT value FROM settings WHERE key = 'support_max_open_tickets'), '5') AS INTEGER) BETWEEN 1 AND 30
          THEN CAST(COALESCE((SELECT value FROM settings WHERE key = 'support_max_open_tickets'), '5') AS INTEGER)
          ELSE 5 END BEGIN
        SELECT RAISE(ABORT, 'Support request policy limit reached');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_support_ticket_order_owner BEFORE INSERT ON support_tickets
      WHEN NEW.order_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM orders WHERE id = NEW.order_id AND user_id = NEW.user_id
      ) BEGIN
        SELECT RAISE(ABORT, 'Linked support order must belong to the ticket customer');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_support_ticket_no_delete BEFORE DELETE ON support_tickets BEGIN
        SELECT RAISE(ABORT, 'Support tickets cannot be deleted; close them instead');
      END;

      CREATE TABLE IF NOT EXISTS order_disputes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        dispute_number TEXT NOT NULL UNIQUE,
        order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
        order_item_id INTEGER REFERENCES order_items(id) ON DELETE RESTRICT,
        customer_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        shop_id INTEGER REFERENCES shops(id) ON DELETE SET NULL,
        seller_id INTEGER REFERENCES sellers(id) ON DELETE SET NULL,
        reason_code TEXT NOT NULL CHECK (reason_code IN ('not_received','damaged_item','missing_item','wrong_item','quality_issue','seller_conduct','other')),
        description TEXT NOT NULL CHECK (length(description) BETWEEN 10 AND 3000),
        amount_minor INTEGER CHECK (amount_minor IS NULL OR amount_minor BETWEEN 0 AND 9007199254740991),
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','under_review','awaiting_customer','awaiting_seller','resolved_customer','resolved_seller','rejected','withdrawn')),
        seller_reply TEXT NOT NULL DEFAULT '',
        seller_replied_at TEXT,
        resolution_note TEXT NOT NULL DEFAULT '',
        reviewed_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_disputes_customer_date ON order_disputes(customer_user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_disputes_shop_status_date ON order_disputes(shop_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_disputes_status_date ON order_disputes(status, created_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_disputes_one_active_order_item
        ON order_disputes(order_id, customer_user_id, COALESCE(order_item_id, 0))
        WHERE status NOT IN ('resolved_customer','resolved_seller','rejected','withdrawn');
      CREATE TRIGGER IF NOT EXISTS trg_dispute_verified_order BEFORE INSERT ON order_disputes
      WHEN NOT EXISTS (
        SELECT 1 FROM orders o
        WHERE o.id = NEW.order_id AND o.user_id = NEW.customer_user_id AND o.status = 'delivered'
          AND COALESCE(
            (SELECT MAX(h.created_at) FROM order_status_history h WHERE h.order_id = o.id AND h.status = 'delivered'),
            o.updated_at
          ) >= datetime('now', '-' || CASE
            WHEN CAST(COALESCE((SELECT value FROM settings WHERE key = 'dispute_window_days'), '14') AS INTEGER) BETWEEN 1 AND 180
            THEN CAST(COALESCE((SELECT value FROM settings WHERE key = 'dispute_window_days'), '14') AS INTEGER)
            ELSE 14 END || ' days')
      ) OR (NEW.order_item_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM order_items oi
        LEFT JOIN products p ON p.id = oi.product_id
        LEFT JOIN shops sh ON sh.id = COALESCE(oi.shop_id, p.shop_id)
        WHERE oi.id = NEW.order_item_id AND oi.order_id = NEW.order_id
          AND COALESCE(oi.shop_id, p.shop_id) IS NEW.shop_id
          AND sh.seller_id IS NEW.seller_id
      )) BEGIN
        SELECT RAISE(ABORT, 'Dispute requires the customer own delivered order within the policy window and matching item');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_dispute_status_transition BEFORE UPDATE OF status ON order_disputes
      WHEN NEW.status != OLD.status AND NOT (
        (OLD.status = 'open' AND NEW.status IN ('under_review','awaiting_customer','awaiting_seller','rejected','withdrawn')) OR
        (OLD.status = 'under_review' AND NEW.status IN ('awaiting_customer','awaiting_seller','resolved_customer','resolved_seller','rejected')) OR
        (OLD.status = 'awaiting_customer' AND NEW.status IN ('under_review','resolved_customer','resolved_seller','rejected','withdrawn')) OR
        (OLD.status = 'awaiting_seller' AND NEW.status IN ('under_review','resolved_customer','resolved_seller','rejected'))
      ) BEGIN
        SELECT RAISE(ABORT, 'Invalid dispute status transition');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_dispute_identity_immutable BEFORE UPDATE ON order_disputes
      WHEN NEW.dispute_number IS NOT OLD.dispute_number OR NEW.order_id IS NOT OLD.order_id
        OR NEW.order_item_id IS NOT OLD.order_item_id OR NEW.customer_user_id IS NOT OLD.customer_user_id
        OR NEW.shop_id IS NOT OLD.shop_id OR NEW.seller_id IS NOT OLD.seller_id
        OR NEW.reason_code IS NOT OLD.reason_code OR NEW.description IS NOT OLD.description
        OR NEW.amount_minor IS NOT OLD.amount_minor OR NEW.created_at IS NOT OLD.created_at BEGIN
        SELECT RAISE(ABORT, 'Dispute evidence and ownership are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_dispute_policy BEFORE INSERT ON order_disputes
      WHEN COALESCE((SELECT value FROM settings WHERE key = 'disputes_enabled'), 'true') != 'true' BEGIN
        SELECT RAISE(ABORT, 'Dispute submissions are disabled');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_dispute_seller_reply_once BEFORE UPDATE OF seller_reply ON order_disputes
      WHEN OLD.seller_reply != '' OR NEW.seller_reply = '' OR NEW.seller_reply IS NULL BEGIN
        SELECT RAISE(ABORT, 'Seller response can be added once and cannot be removed');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_dispute_seller_reply_length BEFORE UPDATE OF seller_reply ON order_disputes
      WHEN length(NEW.seller_reply) NOT BETWEEN 10 AND 2000 BEGIN
        SELECT RAISE(ABORT, 'Seller reply must contain 10 to 2000 characters');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_dispute_no_delete BEFORE DELETE ON order_disputes BEGIN
        SELECT RAISE(ABORT, 'Disputes cannot be deleted; resolve or reject them');
      END;

      CREATE TABLE IF NOT EXISTS risk_flags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        dedupe_key TEXT NOT NULL UNIQUE,
        source TEXT NOT NULL CHECK (source IN ('automated','manual')),
        signal_code TEXT NOT NULL,
        severity TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
        entity_type TEXT NOT NULL CHECK (entity_type IN ('user','order','seller','phone')),
        entity_id TEXT NOT NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','cleared','confirmed')),
        review_note TEXT NOT NULL DEFAULT '',
        reviewed_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_risk_status_severity ON risk_flags(status, severity, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_risk_user_date ON risk_flags(user_id, created_at DESC);
      CREATE TRIGGER IF NOT EXISTS trg_risk_identity_immutable BEFORE UPDATE ON risk_flags
      WHEN NEW.dedupe_key IS NOT OLD.dedupe_key OR NEW.source IS NOT OLD.source
        OR NEW.signal_code IS NOT OLD.signal_code OR NEW.severity IS NOT OLD.severity
        OR NEW.entity_type IS NOT OLD.entity_type OR NEW.entity_id IS NOT OLD.entity_id
        OR NEW.user_id IS NOT OLD.user_id OR NEW.order_id IS NOT OLD.order_id
        OR NEW.details_json IS NOT OLD.details_json OR NEW.created_at IS NOT OLD.created_at BEGIN
        SELECT RAISE(ABORT, 'Risk signal evidence is immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_risk_status_transition BEFORE UPDATE OF status ON risk_flags
      WHEN NEW.status != OLD.status AND NOT (
        (OLD.status = 'open' AND NEW.status IN ('reviewing','cleared','confirmed')) OR
        (OLD.status = 'reviewing' AND NEW.status IN ('cleared','confirmed','open')) OR
        (OLD.status IN ('cleared','confirmed') AND NEW.status = 'reviewing')
      ) BEGIN
        SELECT RAISE(ABORT, 'Invalid risk review status transition');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_risk_no_delete BEFORE DELETE ON risk_flags BEGIN
        SELECT RAISE(ABORT, 'Risk records cannot be deleted');
      END;

      INSERT INTO settings(key, value) VALUES
        ('reviews_enabled','true'),('review_auto_publish','false'),
        ('support_enabled','true'),('support_max_open_tickets','5'),
        ('disputes_enabled','true'),('dispute_window_days','14'),
        ('risk_monitoring_enabled','true'),('risk_orders_per_hour_threshold','5'),
        ('risk_order_total_threshold_minor','5000000'),('risk_refund_requests_24h_threshold','5')
      ON CONFLICT(key) DO NOTHING;
    `,
  };
