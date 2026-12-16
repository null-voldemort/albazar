import type {Migration} from './types.ts';

export const migration: Migration = {
  id: 17,
  name: 'private_trust_evidence_uploads',
  sql: `
    CREATE TABLE IF NOT EXISTS trust_evidence_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_type TEXT NOT NULL CHECK (case_type IN ('support_ticket','order_dispute')),
      case_id INTEGER NOT NULL CHECK (case_id > 0),
      uploader_type TEXT NOT NULL CHECK (uploader_type IN ('customer','seller','admin')),
      uploader_id INTEGER NOT NULL CHECK (uploader_id > 0),
      object_key TEXT NOT NULL UNIQUE CHECK (length(object_key) = 36),
      original_filename TEXT NOT NULL CHECK (length(original_filename) BETWEEN 1 AND 180),
      content_type TEXT NOT NULL CHECK (content_type IN ('application/pdf','image/jpeg','image/png','image/webp')),
      size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
      sha256 TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^a-f0-9]*'),
      scan_engine TEXT NOT NULL DEFAULT 'clamav',
      status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','expired')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      expired_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_trust_evidence_case_status
      ON trust_evidence_files(case_type, case_id, status, created_at, id);
    CREATE INDEX IF NOT EXISTS idx_trust_evidence_expiry
      ON trust_evidence_files(status, expires_at);

    CREATE TRIGGER IF NOT EXISTS trg_trust_evidence_owner_before_insert
    BEFORE INSERT ON trust_evidence_files
    WHEN
      (NEW.case_type = 'support_ticket' AND (
        NOT EXISTS (SELECT 1 FROM support_tickets t WHERE t.id = NEW.case_id)
        OR (NEW.uploader_type = 'customer' AND (
          NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.uploader_id AND u.role = 'customer' AND u.is_blocked = 0)
          OR NOT EXISTS (
            SELECT 1 FROM support_tickets t WHERE t.id = NEW.case_id AND t.user_id = NEW.uploader_id AND t.status != 'closed'
          )
        ))
        OR (NEW.uploader_type = 'seller')
        OR (NEW.uploader_type = 'admin' AND NOT EXISTS (
          SELECT 1 FROM users u WHERE u.id = NEW.uploader_id AND u.role IN ('admin','staff') AND u.is_blocked = 0
        ))
      ))
      OR
      (NEW.case_type = 'order_dispute' AND (
        NOT EXISTS (SELECT 1 FROM order_disputes d WHERE d.id = NEW.case_id)
        OR (NEW.uploader_type = 'customer' AND (
          NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.uploader_id AND u.role = 'customer' AND u.is_blocked = 0)
          OR NOT EXISTS (
            SELECT 1 FROM order_disputes d WHERE d.id = NEW.case_id AND d.customer_user_id = NEW.uploader_id
              AND d.status NOT IN ('resolved_customer','resolved_seller','rejected','withdrawn')
          )
        ))
        OR (NEW.uploader_type = 'seller' AND (
          NOT EXISTS (SELECT 1 FROM sellers s WHERE s.id = NEW.uploader_id AND s.status = 'approved')
          OR NOT EXISTS (
            SELECT 1 FROM order_disputes d WHERE d.id = NEW.case_id AND d.seller_id = NEW.uploader_id
              AND d.status IN ('open','under_review','awaiting_seller')
          )
        ))
        OR (NEW.uploader_type = 'admin' AND NOT EXISTS (
          SELECT 1 FROM users u WHERE u.id = NEW.uploader_id AND u.role IN ('admin','staff') AND u.is_blocked = 0
        ))
      ))
    BEGIN
      SELECT RAISE(ABORT, 'Trust evidence uploader is not authorized for this case');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_trust_evidence_case_limit
    BEFORE INSERT ON trust_evidence_files
    WHEN (SELECT COUNT(*) FROM trust_evidence_files e
          WHERE e.case_type = NEW.case_type AND e.case_id = NEW.case_id AND e.status = 'available') >= 8
    BEGIN
      SELECT RAISE(ABORT, 'A case can contain at most eight evidence files');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_trust_evidence_immutable
    BEFORE UPDATE ON trust_evidence_files
    WHEN NEW.id IS NOT OLD.id
      OR NEW.case_type IS NOT OLD.case_type
      OR NEW.case_id IS NOT OLD.case_id
      OR NEW.uploader_type IS NOT OLD.uploader_type
      OR NEW.uploader_id IS NOT OLD.uploader_id
      OR NEW.object_key IS NOT OLD.object_key
      OR NEW.original_filename IS NOT OLD.original_filename
      OR NEW.content_type IS NOT OLD.content_type
      OR NEW.size_bytes IS NOT OLD.size_bytes
      OR NEW.sha256 IS NOT OLD.sha256
      OR NEW.scan_engine IS NOT OLD.scan_engine
      OR NEW.created_at IS NOT OLD.created_at
      OR NEW.expires_at IS NOT OLD.expires_at
      OR NOT (OLD.status = 'available' AND NEW.status = 'expired' AND NEW.expired_at IS NOT NULL)
    BEGIN
      SELECT RAISE(ABORT, 'Trust evidence metadata is immutable; only retention expiry is permitted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_trust_evidence_no_delete
    BEFORE DELETE ON trust_evidence_files BEGIN
      SELECT RAISE(ABORT, 'Trust evidence metadata is retained for audit; expire the file instead');
    END;
  `,
};
