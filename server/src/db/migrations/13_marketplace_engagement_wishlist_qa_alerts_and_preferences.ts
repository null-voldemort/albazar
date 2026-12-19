import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 13,
    name: 'marketplace_engagement_wishlist_qa_alerts_and_preferences',
    sql: `
      CREATE TABLE IF NOT EXISTS product_questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
        shop_id INTEGER REFERENCES shops(id) ON DELETE SET NULL,
        seller_id INTEGER REFERENCES sellers(id) ON DELETE SET NULL,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        question_text TEXT NOT NULL CHECK (length(question_text) BETWEEN 10 AND 1500),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','rejected','hidden')),
        answer_text TEXT NOT NULL DEFAULT '',
        answered_by_seller_id INTEGER REFERENCES sellers(id) ON DELETE SET NULL,
        answered_at TEXT,
        moderated_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        moderated_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_product_questions_product_status ON product_questions(product_id, status, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_product_questions_seller_status ON product_questions(seller_id, status, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_product_questions_user_date ON product_questions(user_id, created_at DESC, id DESC);
      CREATE TRIGGER IF NOT EXISTS trg_product_question_insert_policy BEFORE INSERT ON product_questions
      WHEN COALESCE((SELECT value FROM settings WHERE key='questions_enabled'),'true') != 'true'
        OR (SELECT COUNT(*) FROM product_questions WHERE user_id=NEW.user_id AND created_at >= datetime('now','start of day')) >= CAST(COALESCE((SELECT value FROM settings WHERE key='questions_per_customer_daily'),'5') AS INTEGER)
      BEGIN SELECT RAISE(ABORT, 'Product questions are disabled or the daily customer limit was reached'); END;
      CREATE TRIGGER IF NOT EXISTS trg_product_question_identity_immutable BEFORE UPDATE ON product_questions
      WHEN NEW.product_id IS NOT OLD.product_id OR NEW.shop_id IS NOT OLD.shop_id
        OR NEW.seller_id IS NOT OLD.seller_id OR NEW.user_id IS NOT OLD.user_id
        OR NEW.question_text IS NOT OLD.question_text OR NEW.created_at IS NOT OLD.created_at
      BEGIN SELECT RAISE(ABORT, 'Product question identity and content are immutable'); END;
      CREATE TRIGGER IF NOT EXISTS trg_product_question_status_transition BEFORE UPDATE OF status ON product_questions
      WHEN NEW.status != OLD.status AND NOT (
        (OLD.status='pending' AND NEW.status IN ('published','rejected')) OR
        (OLD.status='published' AND NEW.status='hidden') OR
        (OLD.status='hidden' AND NEW.status='published')
      ) BEGIN SELECT RAISE(ABORT, 'Invalid product question moderation transition'); END;
      CREATE TRIGGER IF NOT EXISTS trg_product_question_answer_once BEFORE UPDATE OF answer_text ON product_questions
      WHEN OLD.answer_text != '' OR NEW.answer_text IS NULL OR length(trim(NEW.answer_text)) NOT BETWEEN 10 AND 2000
      BEGIN SELECT RAISE(ABORT, 'A product question may receive one valid seller answer'); END;
      CREATE TRIGGER IF NOT EXISTS trg_product_question_answer_owner BEFORE UPDATE OF answer_text ON product_questions
      WHEN NEW.answer_text != OLD.answer_text AND (
        NEW.answered_by_seller_id IS NOT OLD.seller_id OR NEW.answered_at IS NULL
        OR NOT EXISTS (SELECT 1 FROM sellers s WHERE s.id=NEW.answered_by_seller_id AND s.status='approved' AND s.is_blocked=0)
      ) BEGIN SELECT RAISE(ABORT, 'Only the approved product seller may answer this question'); END;
      CREATE TRIGGER IF NOT EXISTS trg_product_question_no_delete BEFORE DELETE ON product_questions
      BEGIN SELECT RAISE(ABORT, 'Product questions cannot be deleted'); END;

      CREATE TABLE IF NOT EXISTS customer_wishlist_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(user_id, product_id)
      );
      CREATE INDEX IF NOT EXISTS idx_customer_wishlist_user_date ON customer_wishlist_items(user_id, created_at DESC, id DESC);
      CREATE TRIGGER IF NOT EXISTS trg_customer_wishlist_insert_policy BEFORE INSERT ON customer_wishlist_items
      WHEN COALESCE((SELECT value FROM settings WHERE key='wishlists_enabled'),'true') != 'true'
        OR (SELECT COUNT(*) FROM customer_wishlist_items WHERE user_id=NEW.user_id) >= CAST(COALESCE((SELECT value FROM settings WHERE key='wishlist_items_per_customer'),'200') AS INTEGER)
      BEGIN SELECT RAISE(ABORT, 'Wishlists are disabled or the customer item limit was reached'); END;

      CREATE TABLE IF NOT EXISTS customer_saved_carts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL CHECK (length(title) BETWEEN 2 AND 100),
        item_count INTEGER NOT NULL DEFAULT 0 CHECK (item_count BETWEEN 0 AND 100),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_customer_saved_carts_user_date ON customer_saved_carts(user_id, created_at DESC, id DESC);
      CREATE TRIGGER IF NOT EXISTS trg_customer_saved_carts_insert_policy BEFORE INSERT ON customer_saved_carts
      WHEN COALESCE((SELECT value FROM settings WHERE key='saved_carts_enabled'),'true') != 'true'
        OR (SELECT COUNT(*) FROM customer_saved_carts WHERE user_id=NEW.user_id) >= CAST(COALESCE((SELECT value FROM settings WHERE key='saved_carts_per_customer'),'10') AS INTEGER)
      BEGIN SELECT RAISE(ABORT, 'Saved carts are disabled or the customer cart limit was reached'); END;
      CREATE TABLE IF NOT EXISTS customer_saved_cart_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        saved_cart_id INTEGER NOT NULL REFERENCES customer_saved_carts(id) ON DELETE CASCADE,
        product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
        product_name TEXT NOT NULL CHECK (length(product_name) BETWEEN 1 AND 200),
        product_sku TEXT NOT NULL DEFAULT '',
        image_url TEXT NOT NULL DEFAULT '',
        unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor BETWEEN 0 AND 9007199254740991),
        quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 999),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_saved_cart_items_cart ON customer_saved_cart_items(saved_cart_id, id);
      CREATE TRIGGER IF NOT EXISTS trg_saved_cart_item_snapshot_immutable BEFORE UPDATE ON customer_saved_cart_items
      BEGIN SELECT RAISE(ABORT, 'Saved cart item snapshots are immutable'); END;

      CREATE TABLE IF NOT EXISTS customer_product_alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        alert_type TEXT NOT NULL CHECK (alert_type IN ('back_in_stock','price_below')),
        target_price_minor INTEGER CHECK (target_price_minor IS NULL OR target_price_minor BETWEEN 1 AND 9007199254740991),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','triggered','cancelled')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        triggered_at TEXT,
        CHECK ((alert_type='price_below' AND target_price_minor IS NOT NULL) OR (alert_type='back_in_stock' AND target_price_minor IS NULL))
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_product_alert_active_unique
        ON customer_product_alerts(user_id, product_id, alert_type, COALESCE(target_price_minor,0)) WHERE status='active';
      CREATE INDEX IF NOT EXISTS idx_product_alert_product_active ON customer_product_alerts(product_id, status, alert_type);
      CREATE INDEX IF NOT EXISTS idx_product_alert_user_date ON customer_product_alerts(user_id, created_at DESC, id DESC);
      CREATE TRIGGER IF NOT EXISTS trg_product_alerts_policy BEFORE INSERT ON customer_product_alerts
      WHEN COALESCE((SELECT value FROM settings WHERE key='product_alerts_enabled'),'true') != 'true'
        OR (SELECT COUNT(*) FROM customer_product_alerts WHERE user_id=NEW.user_id AND status='active') >= CAST(COALESCE((SELECT value FROM settings WHERE key='product_alerts_per_customer'),'30') AS INTEGER)
      BEGIN SELECT RAISE(ABORT, 'Product alerts are disabled or the customer alert limit was reached'); END;
      CREATE TRIGGER IF NOT EXISTS trg_product_alert_identity_immutable BEFORE UPDATE ON customer_product_alerts
      WHEN NEW.user_id IS NOT OLD.user_id OR NEW.product_id IS NOT OLD.product_id
        OR NEW.alert_type IS NOT OLD.alert_type OR NEW.target_price_minor IS NOT OLD.target_price_minor
        OR NEW.created_at IS NOT OLD.created_at
      BEGIN SELECT RAISE(ABORT, 'Product alert subscription identity is immutable'); END;
      CREATE TRIGGER IF NOT EXISTS trg_product_alert_status_transition BEFORE UPDATE OF status ON customer_product_alerts
      WHEN NEW.status != OLD.status AND NOT (
        (OLD.status='active' AND NEW.status IN ('triggered','cancelled'))
      ) BEGIN SELECT RAISE(ABORT, 'Invalid product alert status transition'); END;

      CREATE TABLE IF NOT EXISTS customer_notification_preferences (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        order_updates_email INTEGER NOT NULL DEFAULT 1 CHECK (order_updates_email IN (0,1)),
        order_updates_sms INTEGER NOT NULL DEFAULT 1 CHECK (order_updates_sms IN (0,1)),
        product_alerts_email INTEGER NOT NULL DEFAULT 1 CHECK (product_alerts_email IN (0,1)),
        product_alerts_sms INTEGER NOT NULL DEFAULT 0 CHECK (product_alerts_sms IN (0,1)),
        support_updates_email INTEGER NOT NULL DEFAULT 1 CHECK (support_updates_email IN (0,1)),
        support_updates_sms INTEGER NOT NULL DEFAULT 0 CHECK (support_updates_sms IN (0,1)),
        promotional_email INTEGER NOT NULL DEFAULT 0 CHECK (promotional_email IN (0,1)),
        promotional_sms INTEGER NOT NULL DEFAULT 0 CHECK (promotional_sms IN (0,1)),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS marketplace_abuse_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reporter_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        target_type TEXT NOT NULL CHECK (target_type IN ('product','shop','review','question')),
        target_id INTEGER NOT NULL CHECK (target_id > 0),
        reason_code TEXT NOT NULL CHECK (reason_code IN ('misleading','counterfeit','spam','harassment','unsafe','privacy','other')),
        details TEXT NOT NULL DEFAULT '' CHECK (length(details) <= 2000),
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','resolved','rejected')),
        admin_note TEXT NOT NULL DEFAULT '',
        reviewed_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(reporter_user_id, target_type, target_id)
      );
      CREATE INDEX IF NOT EXISTS idx_marketplace_reports_status_date ON marketplace_abuse_reports(status, created_at DESC, id DESC);
      CREATE TRIGGER IF NOT EXISTS trg_marketplace_report_policy BEFORE INSERT ON marketplace_abuse_reports
      WHEN COALESCE((SELECT value FROM settings WHERE key='abuse_reports_enabled'),'true') != 'true'
        OR (SELECT COUNT(*) FROM marketplace_abuse_reports WHERE reporter_user_id=NEW.reporter_user_id AND created_at >= datetime('now','start of day')) >= CAST(COALESCE((SELECT value FROM settings WHERE key='abuse_reports_per_customer_daily'),'10') AS INTEGER)
      BEGIN SELECT RAISE(ABORT, 'Marketplace abuse reporting is disabled or the daily customer limit was reached'); END;
      CREATE TRIGGER IF NOT EXISTS trg_marketplace_report_identity_immutable BEFORE UPDATE ON marketplace_abuse_reports
      WHEN NEW.reporter_user_id IS NOT OLD.reporter_user_id OR NEW.target_type IS NOT OLD.target_type
        OR NEW.target_id IS NOT OLD.target_id OR NEW.reason_code IS NOT OLD.reason_code
        OR NEW.details IS NOT OLD.details OR NEW.created_at IS NOT OLD.created_at
      BEGIN SELECT RAISE(ABORT, 'Marketplace report evidence is immutable'); END;
      CREATE TRIGGER IF NOT EXISTS trg_marketplace_report_status_transition BEFORE UPDATE OF status ON marketplace_abuse_reports
      WHEN NEW.status != OLD.status AND NOT (
        (OLD.status='open' AND NEW.status IN ('reviewing','resolved','rejected')) OR
        (OLD.status='reviewing' AND NEW.status IN ('open','resolved','rejected'))
      ) BEGIN SELECT RAISE(ABORT, 'Invalid marketplace report transition'); END;
      CREATE TRIGGER IF NOT EXISTS trg_marketplace_report_no_delete BEFORE DELETE ON marketplace_abuse_reports
      BEGIN SELECT RAISE(ABORT, 'Marketplace reports cannot be deleted'); END;

      -- Queue customer-alert evaluation after every material catalogue change.
      CREATE TRIGGER IF NOT EXISTS trg_product_alert_scan_after_update
      AFTER UPDATE OF price, discount_price, stock_quantity, is_active ON products
      WHEN OLD.price IS NOT NEW.price OR OLD.discount_price IS NOT NEW.discount_price
        OR OLD.stock_quantity IS NOT NEW.stock_quantity OR OLD.is_active IS NOT NEW.is_active
      BEGIN
        INSERT INTO background_jobs (queue_name, job_type, payload_json, status, priority, run_after, attempts, max_attempts, idempotency_key)
        VALUES ('notifications','marketplace.product_alert_scan','{"productId":' || NEW.id || '}','queued',0,datetime('now'),0,6,
          'product-alert-scan:' || NEW.id || ':' || strftime('%Y%m%d%H%M%f','now'));
      END;

      INSERT OR IGNORE INTO settings (key,value) VALUES
        ('questions_enabled','true'),
        ('product_alerts_enabled','true'),
        ('wishlists_enabled','true'),
        ('saved_carts_enabled','true'),
        ('abuse_reports_enabled','true'),
        ('saved_carts_per_customer','10'),
        ('wishlist_items_per_customer','200'),
        ('product_alerts_per_customer','30'),
        ('questions_per_customer_daily','5'),
        ('abuse_reports_per_customer_daily','10');
    `,
  };
