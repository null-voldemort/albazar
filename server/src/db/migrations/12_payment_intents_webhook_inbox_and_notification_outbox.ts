import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 12,
    name: 'payment_intents_webhook_inbox_and_notification_outbox',
    sql: `
      ALTER TABLE order_shipments ADD COLUMN provider_code TEXT NOT NULL DEFAULT 'manual';
      ALTER TABLE order_shipments ADD COLUMN provider_reference TEXT NOT NULL DEFAULT '';

      INSERT OR IGNORE INTO financial_accounts (code, name, account_type) VALUES
        ('1030', 'External payment clearing', 'asset'),
        ('1040', 'Verified bank funds', 'asset'),
        ('2020', 'Customer advances', 'liability');

      CREATE TABLE IF NOT EXISTS payment_intents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        intent_number TEXT NOT NULL UNIQUE,
        order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        method_code TEXT NOT NULL CHECK (method_code IN ('bank_transfer')),
        provider_code TEXT NOT NULL DEFAULT 'manual' CHECK (length(provider_code) BETWEEN 2 AND 40),
        amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
        currency_code TEXT NOT NULL DEFAULT 'BDT' CHECK (length(currency_code) = 3),
        status TEXT NOT NULL DEFAULT 'awaiting_reference' CHECK (status IN ('awaiting_reference','review_required','paid','rejected','cancelled')),
        customer_reference TEXT NOT NULL DEFAULT '',
        customer_note TEXT NOT NULL DEFAULT '',
        provider_reference TEXT NOT NULL DEFAULT '',
        admin_note TEXT NOT NULL DEFAULT '',
        submitted_at TEXT,
        reviewed_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TEXT,
        paid_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_payment_intents_status_date ON payment_intents(status, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_payment_intents_user_date ON payment_intents(user_id, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_payment_intents_reference ON payment_intents(provider_code, customer_reference) WHERE customer_reference != '';
      CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_intents_unique_customer_reference
        ON payment_intents(customer_reference COLLATE NOCASE) WHERE customer_reference != '';

      CREATE TABLE IF NOT EXISTS payment_intent_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        payment_intent_id INTEGER NOT NULL REFERENCES payment_intents(id) ON DELETE RESTRICT,
        event_type TEXT NOT NULL CHECK (event_type IN ('created','reference_submitted','verified','rejected','cancelled')),
        actor_type TEXT NOT NULL CHECK (actor_type IN ('customer','admin','system','webhook')),
        actor_user_id INTEGER,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_payment_intent_events_timeline ON payment_intent_events(payment_intent_id, created_at DESC, id DESC);
      CREATE TRIGGER IF NOT EXISTS trg_payment_intent_event_no_update BEFORE UPDATE ON payment_intent_events BEGIN
        SELECT RAISE(ABORT, 'Payment intent history is immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_payment_intent_event_no_delete BEFORE DELETE ON payment_intent_events BEGIN
        SELECT RAISE(ABORT, 'Payment intent history cannot be deleted');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_payment_intent_initial_status BEFORE INSERT ON payment_intents
      WHEN NEW.status != 'awaiting_reference' BEGIN
        SELECT RAISE(ABORT, 'New payment intents must start awaiting a payment reference');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_payment_intent_status_transition BEFORE UPDATE OF status ON payment_intents
      WHEN NEW.status != OLD.status AND NOT (
        (OLD.status = 'awaiting_reference' AND NEW.status IN ('review_required','cancelled')) OR
        (OLD.status = 'review_required' AND NEW.status IN ('paid','rejected','cancelled')) OR
        (OLD.status = 'rejected' AND NEW.status IN ('review_required','cancelled'))
      ) BEGIN
        SELECT RAISE(ABORT, 'Invalid payment intent status transition');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_payment_intent_paid_fields BEFORE UPDATE OF status ON payment_intents
      WHEN NEW.status = 'paid' AND (NEW.paid_at IS NULL OR NEW.reviewed_at IS NULL) BEGIN
        SELECT RAISE(ABORT, 'Verified payment requires an actor and verification timestamp');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_payment_intent_reference_update_policy
      BEFORE UPDATE OF customer_reference ON payment_intents
      WHEN NEW.customer_reference IS NOT OLD.customer_reference
        AND NOT (OLD.status IN ('awaiting_reference','rejected') AND NEW.status = 'review_required') BEGIN
        SELECT RAISE(ABORT, 'Customer payment reference can only be submitted while awaiting review');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_payment_intent_financial_fields_immutable
      BEFORE UPDATE OF order_id, user_id, method_code, provider_code, amount_minor, currency_code, intent_number ON payment_intents BEGIN
        SELECT RAISE(ABORT, 'Payment intent financial identity is immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_payment_intent_no_delete BEFORE DELETE ON payment_intents BEGIN
        SELECT RAISE(ABORT, 'Payment intents cannot be deleted');
      END;
      -- Backstop all status-changing code paths, including seller operations and future APIs.
      CREATE TRIGGER IF NOT EXISTS trg_bank_transfer_delivery_requires_payment
      BEFORE UPDATE OF status ON orders
      WHEN NEW.status = 'delivered' AND OLD.status != 'delivered' AND OLD.payment_method = 'Bank Transfer'
        AND NOT EXISTS (SELECT 1 FROM payment_intents p WHERE p.order_id = OLD.id AND p.status = 'paid') BEGIN
        SELECT RAISE(ABORT, 'Bank-transfer orders require verified payment before delivery');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_bank_transfer_cancel_requires_refund
      BEFORE UPDATE OF status ON orders
      WHEN NEW.status = 'cancelled' AND OLD.status != 'cancelled' AND OLD.payment_method = 'Bank Transfer'
        AND EXISTS (SELECT 1 FROM payment_intents p WHERE p.order_id = OLD.id AND p.status = 'paid') BEGIN
        SELECT RAISE(ABORT, 'Verified bank-transfer orders must be refunded before cancellation');
      END;

      CREATE TABLE IF NOT EXISTS integration_webhook_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel TEXT NOT NULL CHECK (channel IN ('payments','shipments')),
        provider_code TEXT NOT NULL CHECK (length(provider_code) BETWEEN 2 AND 40),
        external_event_id TEXT NOT NULL CHECK (length(external_event_id) BETWEEN 8 AND 160),
        event_type TEXT NOT NULL CHECK (length(event_type) BETWEEN 2 AND 100),
        payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256) = 64),
        signature_verified INTEGER NOT NULL CHECK (signature_verified = 1),
        outcome TEXT NOT NULL DEFAULT 'received' CHECK (outcome IN ('received','processed','ignored','rejected')),
        outcome_note TEXT NOT NULL DEFAULT '',
        received_at TEXT NOT NULL DEFAULT (datetime('now')),
        processed_at TEXT,
        UNIQUE(channel, provider_code, external_event_id)
      );
      CREATE INDEX IF NOT EXISTS idx_webhook_events_channel_date ON integration_webhook_events(channel, received_at DESC, id DESC);
      CREATE TRIGGER IF NOT EXISTS trg_webhook_event_identity_immutable BEFORE UPDATE ON integration_webhook_events
      WHEN NEW.channel IS NOT OLD.channel OR NEW.provider_code IS NOT OLD.provider_code
        OR NEW.external_event_id IS NOT OLD.external_event_id OR NEW.event_type IS NOT OLD.event_type
        OR NEW.payload_sha256 IS NOT OLD.payload_sha256 OR NEW.signature_verified IS NOT OLD.signature_verified
        OR NEW.received_at IS NOT OLD.received_at BEGIN
        SELECT RAISE(ABORT, 'Webhook event identity and signed payload hash are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_webhook_event_no_delete BEFORE DELETE ON integration_webhook_events BEGIN
        SELECT RAISE(ABORT, 'Verified webhook records cannot be deleted');
      END;

      CREATE TABLE IF NOT EXISTS notification_outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel TEXT NOT NULL CHECK (channel IN ('email','sms')),
        recipient TEXT NOT NULL CHECK (length(recipient) BETWEEN 3 AND 254),
        subject TEXT NOT NULL DEFAULT '',
        message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 5000),
        template_code TEXT NOT NULL DEFAULT 'generic',
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','not_configured')),
        idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 12 AND 180),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 12),
        provider_reference TEXT NOT NULL DEFAULT '',
        last_error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        sent_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_notification_outbox_status_date ON notification_outbox(status, created_at, id);
      CREATE TRIGGER IF NOT EXISTS trg_notification_identity_immutable BEFORE UPDATE ON notification_outbox
      WHEN NEW.channel IS NOT OLD.channel OR NEW.recipient IS NOT OLD.recipient OR NEW.subject IS NOT OLD.subject
        OR NEW.message IS NOT OLD.message OR NEW.template_code IS NOT OLD.template_code
        OR NEW.idempotency_key IS NOT OLD.idempotency_key OR NEW.created_at IS NOT OLD.created_at BEGIN
        SELECT RAISE(ABORT, 'Notification content and identity are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_notification_terminal_status BEFORE UPDATE OF status ON notification_outbox
      WHEN OLD.status IN ('sent','not_configured') AND NEW.status != OLD.status BEGIN
        SELECT RAISE(ABORT, 'Delivered or unconfigured notifications are terminal');
      END;
      CREATE TRIGGER IF NOT EXISTS trg_notification_no_delete BEFORE DELETE ON notification_outbox BEGIN
        SELECT RAISE(ABORT, 'Notification outbox records cannot be deleted');
      END;

      INSERT OR IGNORE INTO settings (key, value) VALUES
        ('bank_transfer_enabled','false'),
        ('bank_transfer_instructions',''),
        ('payment_webhooks_enabled','false'),
        ('shipment_webhooks_enabled','false'),
        ('notifications_enabled','false'),
        ('email_notifications_enabled','false'),
        ('sms_notifications_enabled','false');
    `,
  };
