import type {Migration} from './types.ts';

/** Enforce multi-factor authentication for every administrator and staff account. */
export const migration: Migration = {
  id: 24,
  name: 'admin_mfa',
  sql: `
    CREATE TABLE IF NOT EXISTS admin_mfa (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      secret_enc TEXT,
      pending_secret_enc TEXT,
      pending_expires_at TEXT,
      enabled_at TEXT,
      recovery_codes_hashes TEXT NOT NULL DEFAULT '[]',
      last_totp_counter INTEGER NOT NULL DEFAULT -1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (enabled_at IS NULL OR secret_enc IS NOT NULL)
    );

    CREATE INDEX IF NOT EXISTS idx_admin_mfa_enabled
      ON admin_mfa(enabled_at);
  `,
};
