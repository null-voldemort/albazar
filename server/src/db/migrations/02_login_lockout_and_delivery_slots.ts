import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 2,
    name: 'login_lockout_and_delivery_slots',
    sql: `
      ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN locked_until TEXT;

      ALTER TABLE orders ADD COLUMN delivery_time_slot TEXT NOT NULL DEFAULT '';

      CREATE TABLE IF NOT EXISTS delivery_time_slots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        label TEXT NOT NULL,
        start_time TEXT NOT NULL DEFAULT '',
        end_time TEXT NOT NULL DEFAULT '',
        is_active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `,
  };
