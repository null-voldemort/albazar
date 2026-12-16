import type {Migration} from './types.ts';

export const migration: Migration = {
  id: 15,
  name: 'notification_preference_delivery_and_suppression',
  sql: `
    DROP TRIGGER IF EXISTS trg_notification_identity_immutable;
    DROP TRIGGER IF EXISTS trg_notification_terminal_status;
    DROP TRIGGER IF EXISTS trg_notification_no_delete;
    DROP INDEX IF EXISTS idx_notification_outbox_status_date;

    ALTER TABLE notification_outbox RENAME TO notification_outbox_before_preferences;

    CREATE TABLE notification_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel TEXT NOT NULL CHECK (channel IN ('email','sms')),
      recipient TEXT NOT NULL CHECK (length(recipient) BETWEEN 3 AND 254),
      subject TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 5000),
      template_code TEXT NOT NULL DEFAULT 'generic',
      status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','not_configured','suppressed')),
      idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 12 AND 180),
      attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 12),
      provider_reference TEXT NOT NULL DEFAULT '',
      last_error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      sent_at TEXT,
      preference_user_id INTEGER,
      preference_purpose TEXT CHECK (preference_purpose IN ('order_updates','product_alerts','support_updates','promotional')),
      CHECK ((preference_user_id IS NULL AND preference_purpose IS NULL) OR
             (preference_user_id IS NOT NULL AND preference_purpose IS NOT NULL))
    );

    INSERT INTO notification_outbox (
      id, channel, recipient, subject, message, template_code, status, idempotency_key,
      attempts, provider_reference, last_error, created_at, updated_at, sent_at
    )
    SELECT id, channel, recipient, subject, message, template_code, status, idempotency_key,
      attempts, provider_reference, last_error, created_at, updated_at, sent_at
    FROM notification_outbox_before_preferences;

    DROP TABLE notification_outbox_before_preferences;

    -- Old pending rows cannot be checked safely because the former schema did not
    -- retain the customer identity/preference category. Suppress rather than risk
    -- sending after an opt-out; a new event can enqueue a fresh preference-aware row.
    UPDATE notification_outbox
      SET status = 'suppressed',
          last_error = 'Suppressed during migration because no customer-preference snapshot was available.',
          updated_at = datetime('now')
      WHERE status IN ('queued','sending','failed');

    CREATE INDEX idx_notification_outbox_status_date ON notification_outbox(status, created_at, id);

    CREATE TRIGGER trg_notification_identity_immutable BEFORE UPDATE ON notification_outbox
    WHEN NEW.channel IS NOT OLD.channel OR NEW.recipient IS NOT OLD.recipient OR NEW.subject IS NOT OLD.subject
      OR NEW.message IS NOT OLD.message OR NEW.template_code IS NOT OLD.template_code
      OR NEW.idempotency_key IS NOT OLD.idempotency_key OR NEW.created_at IS NOT OLD.created_at
      OR NEW.preference_user_id IS NOT OLD.preference_user_id OR NEW.preference_purpose IS NOT OLD.preference_purpose BEGIN
      SELECT RAISE(ABORT, 'Notification content, identity and preference snapshot are immutable');
    END;

    CREATE TRIGGER trg_notification_terminal_status BEFORE UPDATE OF status ON notification_outbox
    WHEN OLD.status IN ('sent','not_configured','suppressed') AND NEW.status != OLD.status BEGIN
      SELECT RAISE(ABORT, 'Delivered, suppressed or unconfigured notifications are terminal');
    END;

    CREATE TRIGGER trg_notification_no_delete BEFORE DELETE ON notification_outbox BEGIN
      SELECT RAISE(ABORT, 'Notification outbox records cannot be deleted');
    END;
  `,
};
