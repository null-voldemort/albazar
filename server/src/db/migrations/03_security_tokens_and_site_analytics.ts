import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 3,
    name: 'security_tokens_and_site_analytics',
    sql: `
      ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE users ADD COLUMN last_active_at TEXT;
      ALTER TABLE users ADD COLUMN login_count INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE IF NOT EXISTS site_visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        visit_date TEXT NOT NULL,
        visitor_hash TEXT NOT NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        hit_count INTEGER NOT NULL DEFAULT 1,
        first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(visit_date, visitor_hash)
      );

      CREATE INDEX IF NOT EXISTS idx_site_visits_date ON site_visits(visit_date);
      CREATE INDEX IF NOT EXISTS idx_site_visits_user ON site_visits(user_id);
      CREATE INDEX IF NOT EXISTS idx_users_last_active ON users(last_active_at);
    `,
  };
