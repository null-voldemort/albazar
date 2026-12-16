import type {Migration} from './types.ts';

/**
 * Persistent authentication sessions for customer, seller and admin identities.
 * Existing JWTs without a session id are intentionally no longer accepted after
 * this migration: users must sign in again to create a server-revocable session.
 */
export const migration: Migration = {
  id: 19,
  name: 'persistent_auth_sessions',
  sql: `
    CREATE TABLE IF NOT EXISTS auth_sessions (
      session_id TEXT PRIMARY KEY,
      account_type TEXT NOT NULL CHECK (account_type IN ('customer', 'admin', 'seller')),
      account_id INTEGER NOT NULL CHECK (account_id > 0),
      token_version INTEGER NOT NULL CHECK (token_version > 0),
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_reason TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_auth_sessions_account_active
      ON auth_sessions(account_type, account_id, revoked_at, expires_at);
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry
      ON auth_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_revoked
      ON auth_sessions(revoked_at);

    -- A block/unblock transition invalidates existing sessions. This prevents
    -- old cookies from becoming valid again when an account is later unblocked.
    CREATE TRIGGER IF NOT EXISTS trg_users_revoke_sessions_on_block_change
    AFTER UPDATE OF is_blocked ON users
    WHEN OLD.is_blocked <> NEW.is_blocked
    BEGIN
      UPDATE users
      SET token_version = COALESCE(NEW.token_version, 1) + 1
      WHERE id = NEW.id;
    END;

    -- Seller approval/suspension changes are security-sensitive identity state
    -- transitions. Requiring a fresh sign-in avoids stale seller portal sessions.
    CREATE TRIGGER IF NOT EXISTS trg_sellers_revoke_sessions_on_access_change
    AFTER UPDATE OF is_blocked, status ON sellers
    WHEN OLD.is_blocked <> NEW.is_blocked OR OLD.status <> NEW.status
    BEGIN
      UPDATE sellers
      SET token_version = COALESCE(NEW.token_version, 1) + 1
      WHERE id = NEW.id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_users_delete_auth_sessions
    AFTER DELETE ON users
    BEGIN
      DELETE FROM auth_sessions
      WHERE account_type IN ('customer', 'admin') AND account_id = OLD.id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sellers_delete_auth_sessions
    AFTER DELETE ON sellers
    BEGIN
      DELETE FROM auth_sessions
      WHERE account_type = 'seller' AND account_id = OLD.id;
    END;
  `,
};
