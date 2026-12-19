import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 6,
    name: 'checkout_controls_and_idempotency',
    sql: `
      CREATE TABLE IF NOT EXISTS idempotency_keys (
        scope TEXT NOT NULL,
        request_key TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        response_json TEXT NOT NULL,
        http_status INTEGER NOT NULL DEFAULT 201,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT NOT NULL,
        PRIMARY KEY (scope, request_key)
      );
      CREATE INDEX IF NOT EXISTS idx_idempotency_expiry ON idempotency_keys(expires_at);
      CREATE INDEX IF NOT EXISTS idx_orders_created_id ON orders(created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_order_items_shop_order ON order_items(shop_id, order_id);
      CREATE INDEX IF NOT EXISTS idx_products_shop_active_stock ON products(shop_id, is_active, stock_quantity);
    `,
  };
