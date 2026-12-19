import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 14,
    name: 'homepage_offer_broadcast_popups',
    sql: `
      CREATE TABLE IF NOT EXISTS broadcast_offers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL CHECK (length(title) BETWEEN 2 AND 120),
        image_url TEXT NOT NULL CHECK (length(image_url) BETWEEN 1 AND 500),
        target_type TEXT NOT NULL CHECK (target_type IN ('shop','product','category','offers','custom')),
        shop_id INTEGER REFERENCES shops(id) ON DELETE SET NULL,
        product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
        category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
        custom_url TEXT NOT NULL DEFAULT '' CHECK (length(custom_url) <= 500),
        start_at TEXT,
        end_at TEXT,
        frequency TEXT NOT NULL DEFAULT 'every_load' CHECK (frequency IN ('every_load','once_per_session','once_per_day')),
        priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 100),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
        impressions INTEGER NOT NULL DEFAULT 0,
        clicks INTEGER NOT NULL DEFAULT 0,
        created_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_broadcast_offers_live ON broadcast_offers(is_active, priority DESC, id DESC);
    `,
  };
