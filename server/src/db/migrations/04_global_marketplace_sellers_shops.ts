import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 4,
    name: 'global_marketplace_sellers_shops',
    sql: `
      CREATE TABLE IF NOT EXISTS sellers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        phone TEXT NOT NULL,
        country TEXT NOT NULL DEFAULT 'Bangladesh',
        city TEXT NOT NULL DEFAULT '',
        business_type TEXT NOT NULL DEFAULT 'Retail & Grocery',
        notes TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
        rejection_reason TEXT NOT NULL DEFAULT '',
        is_blocked INTEGER NOT NULL DEFAULT 0,
        token_version INTEGER NOT NULL DEFAULT 1,
        failed_login_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        last_active_at TEXT,
        login_count INTEGER NOT NULL DEFAULT 0,
        reviewed_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS shops (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seller_id INTEGER REFERENCES sellers(id) ON DELETE SET NULL,
        owner_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        is_official INTEGER NOT NULL DEFAULT 0,
        is_verified INTEGER NOT NULL DEFAULT 0,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        tagline TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        logo_url TEXT NOT NULL DEFAULT '',
        banner_url TEXT NOT NULL DEFAULT '',
        country TEXT NOT NULL DEFAULT 'Bangladesh',
        city TEXT NOT NULL DEFAULT 'Dhaka',
        address TEXT NOT NULL DEFAULT '',
        support_email TEXT NOT NULL DEFAULT '',
        support_phone TEXT NOT NULL DEFAULT '',
        currency_code TEXT NOT NULL DEFAULT 'BDT',
        currency_symbol TEXT NOT NULL DEFAULT '৳',
        commission_rate REAL NOT NULL DEFAULT 5 CHECK (commission_rate >= 0 AND commission_rate <= 100),
        handling_fee REAL NOT NULL DEFAULT 0 CHECK (handling_fee >= 0),
        handling_fee_label TEXT NOT NULL DEFAULT 'Packaging & Service Fee',
        min_order_amount REAL NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
        free_delivery_min REAL CHECK (free_delivery_min IS NULL OR free_delivery_min >= 0),
        service_scope TEXT NOT NULL DEFAULT 'regional' CHECK (service_scope IN ('local', 'national', 'regional', 'global')),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'paused', 'suspended')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS shop_service_locations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        country TEXT NOT NULL DEFAULT 'Bangladesh',
        region_city TEXT NOT NULL,
        area_code TEXT NOT NULL DEFAULT '',
        shipping_fee REAL NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
        min_order_amount REAL NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
        free_shipping_min REAL CHECK (free_shipping_min IS NULL OR free_shipping_min >= 0),
        estimated_delivery TEXT NOT NULL DEFAULT '1-3 business days',
        is_active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS shop_fees (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        fee_type TEXT NOT NULL DEFAULT 'fixed' CHECK (fee_type IN ('fixed', 'percentage')),
        amount REAL NOT NULL DEFAULT 0 CHECK (amount >= 0),
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      ALTER TABLE categories ADD COLUMN shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE;
      ALTER TABLE products ADD COLUMN shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE;
      ALTER TABLE products ADD COLUMN extra_fee REAL NOT NULL DEFAULT 0;

      ALTER TABLE orders ADD COLUMN batch_number TEXT NOT NULL DEFAULT '';
      ALTER TABLE orders ADD COLUMN shop_id INTEGER REFERENCES shops(id) ON DELETE SET NULL;
      ALTER TABLE orders ADD COLUMN shop_name TEXT NOT NULL DEFAULT 'Al Bazar Official';
      ALTER TABLE orders ADD COLUMN service_location_id INTEGER REFERENCES shop_service_locations(id) ON DELETE SET NULL;
      ALTER TABLE orders ADD COLUMN service_fee REAL NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN platform_commission REAL NOT NULL DEFAULT 0;
      ALTER TABLE orders ADD COLUMN seller_net_amount REAL NOT NULL DEFAULT 0;

      ALTER TABLE order_items ADD COLUMN shop_id INTEGER;
      ALTER TABLE order_items ADD COLUMN item_extra_fee REAL NOT NULL DEFAULT 0;

      CREATE INDEX IF NOT EXISTS idx_sellers_status ON sellers(status);
      CREATE INDEX IF NOT EXISTS idx_sellers_email ON sellers(email);
      CREATE INDEX IF NOT EXISTS idx_shops_slug ON shops(slug);
      CREATE INDEX IF NOT EXISTS idx_shops_status ON shops(status);
      CREATE INDEX IF NOT EXISTS idx_shops_seller ON shops(seller_id);
      CREATE INDEX IF NOT EXISTS idx_shops_official ON shops(is_official);
      CREATE INDEX IF NOT EXISTS idx_shop_locations_shop ON shop_service_locations(shop_id, is_active);
      CREATE INDEX IF NOT EXISTS idx_shop_fees_shop ON shop_fees(shop_id, is_active);
      CREATE INDEX IF NOT EXISTS idx_categories_shop ON categories(shop_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id, is_active);
      CREATE INDEX IF NOT EXISTS idx_orders_shop ON orders(shop_id, status);
      CREATE INDEX IF NOT EXISTS idx_orders_batch ON orders(batch_number);
    `,
  };
