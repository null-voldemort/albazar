import type {Migration} from './types.ts';

/** Track one coupon use per checkout batch, not per shop order. */
export const migration: Migration = {
  id: 23,
  name: 'coupon_redemption_tracking',
  sql: `
    CREATE TABLE IF NOT EXISTS coupon_redemptions (
      redemption_key TEXT PRIMARY KEY CHECK (length(redemption_key) BETWEEN 1 AND 180),
      coupon_id INTEGER NOT NULL,
      coupon_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      released_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_coupon_status
      ON coupon_redemptions(coupon_id, status);

    -- Reconstruct existing checkouts. Multi-shop checkouts share one batch key;
    -- single-shop orders use their own order id. Previously cancelled orders
    -- are released once per complete checkout, not once per shop order.
    INSERT OR IGNORE INTO coupon_redemptions
      (redemption_key, coupon_id, coupon_code, status, released_at)
    SELECT
      CASE WHEN COALESCE(o.batch_number, '') <> ''
        THEN 'batch:' || o.batch_number
        ELSE 'order:' || CAST(o.id AS TEXT)
      END,
      c.id,
      c.code,
      CASE WHEN SUM(CASE WHEN o.status <> 'cancelled' THEN 1 ELSE 0 END) = 0
        THEN 'released' ELSE 'active' END,
      CASE WHEN SUM(CASE WHEN o.status <> 'cancelled' THEN 1 ELSE 0 END) = 0
        THEN datetime('now') ELSE NULL END
    FROM orders o
    JOIN coupons c ON UPPER(c.code) = UPPER(o.coupon_code)
    WHERE COALESCE(o.coupon_code, '') <> ''
    GROUP BY
      CASE WHEN COALESCE(o.batch_number, '') <> ''
        THEN 'batch:' || o.batch_number
        ELSE 'order:' || CAST(o.id AS TEXT)
      END,
      c.id,
      c.code;

    -- Correct historical over-counts from checkout batches that had already
    -- been fully cancelled before redemption tracking existed.
    UPDATE coupons
    SET used_count = MAX(0, used_count - (
      SELECT COUNT(*) FROM coupon_redemptions r
      WHERE r.coupon_id = coupons.id AND r.status = 'released'
    ));
  `,
};
