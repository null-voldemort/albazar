import type {Migration} from './types.ts';

/**
 * Security operations metadata for persistent sessions and owner-only security review.
 * IP addresses and user agents are retained only in the security audit window; do not
 * expose these records to moderators or public account endpoints.
 */
export const migration: Migration = {
  id: 20,
  name: 'security_sessions_and_events',
  sql: `
    ALTER TABLE auth_sessions ADD COLUMN ip_address TEXT NOT NULL DEFAULT '';
    ALTER TABLE auth_sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS security_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_type TEXT CHECK (account_type IS NULL OR account_type IN ('customer', 'admin', 'seller')),
      account_id INTEGER CHECK (account_id IS NULL OR account_id > 0),
      event_type TEXT NOT NULL CHECK (event_type IN (
        'login_success', 'login_failed', 'account_locked', 'account_blocked',
        'session_created', 'session_revoked', 'sessions_revoked',
        'password_changed', 'account_unlocked'
      )),
      masked_identifier TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '',
      actor_admin_id INTEGER,
      actor_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_security_events_created
      ON security_events(created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_security_events_type_created
      ON security_events(event_type, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_security_events_account_created
      ON security_events(account_type, account_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_auth_sessions_active_last_seen
      ON auth_sessions(revoked_at, expires_at, last_seen_at DESC);
  `,
};
