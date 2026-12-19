import type {Request, Response} from 'express';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {saveOptimizedImage} from '../middleware/upload.ts';
import {parsePositiveIntId} from '../utils/crypto.ts';
import {getSettingMap} from '../utils/orderCalc.ts';
import {getOrderStatusEffect} from '../utils/orderTransitions.ts';
import {postOrderDeliveryJournal, postOrderReturnJournal} from '../services/finance.ts';
import {releaseCouponRedemptionForOrder, restoreCouponRedemptionForOrder} from '../services/couponRedemptions.ts';

function slugify(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function isSafeImageUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('/uploads/') || url.startsWith('/src/assets/') || url === '/logo.png') {
    return true;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const safeImageUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(isSafeImageUrl, {message: 'Invalid or unsafe image URL.'});

// --- IMAGE UPLOAD ---
export async function uploadSellerImages(req: Request, res: Response): Promise<void> {
  const files = (req.files as Express.Multer.File[]) || [];
  if (files.length === 0) {
    throw new HttpError('Please select at least one image file.', 400);
  }
  const urls: string[] = [];
  for (const f of files) {
    const url = await saveOptimizedImage(f.buffer);
    urls.push(url);
  }
  res.json({urls});
}

// --- DASHBOARD ---
export function getSellerDashboard(req: Request, res: Response): void {
  const shop = req.sellerShop!;

  const stats = db
    .prepare(
      `SELECT
         COUNT(*) as totalOrders,
         COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) as pendingOrders,
         COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'returned') THEN total_amount ELSE 0 END), 0) as grossSales,
         COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'returned') THEN platform_commission ELSE 0 END), 0) as totalCommission,
         COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'returned') THEN seller_net_amount ELSE 0 END), 0) as netEarnings
       FROM orders
       WHERE shop_id = ?`
    )
    .get(shop.id) as any;

  const catalogStats = {
    products: (
      db.prepare('SELECT COUNT(*) as c FROM products WHERE shop_id = ?').get(shop.id) as {
        c: number;
      }
    ).c,
    categories: (
      db.prepare('SELECT COUNT(*) as c FROM categories WHERE shop_id = ?').get(shop.id) as {
        c: number;
      }
    ).c,
    locations: (
      db
        .prepare('SELECT COUNT(*) as c FROM shop_service_locations WHERE shop_id = ? AND is_active = 1')
        .get(shop.id) as {c: number}
    ).c,
    lowStock: (
      db
        .prepare(
          'SELECT COUNT(*) as c FROM products WHERE shop_id = ? AND is_active = 1 AND stock_quantity <= low_stock_threshold'
        )
        .get(shop.id) as {c: number}
    ).c,
  };

  const topProducts = db
    .prepare(
      `SELECT p.id, p.name, p.sku, p.price, p.discount_price, p.unit, p.stock_quantity, p.sales_count,
              c.name as category_name,
              (SELECT image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) as image_url
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.shop_id = ?
       ORDER BY p.sales_count DESC, p.id DESC
       LIMIT 6`
    )
    .all(shop.id);

  const recentOrders = db
    .prepare(
      `SELECT id, order_number, customer_name, delivery_zone_name, status,
              subtotal, service_fee, delivery_charge, platform_commission,
              seller_net_amount, total_amount, created_at
       FROM orders
       WHERE shop_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 8`
    )
    .all(shop.id);

  res.json({
    shop,
    summary: stats,
    catalogStats,
    topProducts,
    recentOrders,
  });
}

// --- SHOP PROFILE & FEE SETTINGS ---
export function getSellerShop(req: Request, res: Response): void {
  const shop = db
    .prepare('SELECT * FROM shops WHERE id = ?')
    .get(req.sellerShop!.id);
  res.json({shop});
}

const shopUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  tagline: z.string().trim().max(180).default(''),
  description: z.string().trim().max(3000).default(''),
  logo_url: safeImageUrlSchema.default(''),
  banner_url: safeImageUrlSchema.default(''),
  country: z.string().trim().min(2).max(80),
  city: z.string().trim().min(2).max(80),
  address: z.string().trim().max(300).default(''),
  support_email: z.string().trim().email().optional().or(z.literal('')),
  support_phone: z.string().trim().max(30).default(''),
  currency_code: z.string().trim().min(3).max(6).default('BDT'),
  currency_symbol: z.string().trim().min(1).max(6).default('৳'),
  handling_fee: z.number().min(0).max(50000).default(0),
  handling_fee_label: z.string().trim().max(80).default('Packaging & Service Fee'),
  min_order_amount: z.number().min(0).max(500000).default(0),
  free_delivery_min: z.number().min(0).nullable().optional(),
  service_scope: z.enum(['local', 'national', 'regional', 'global']).default('regional'),
  status: z.enum(['active', 'paused']).default('active'),
});

export function updateSellerShop(req: Request, res: Response): void {
  const shop = req.sellerShop!;
  // Note: commission_rate, is_official, is_verified, and suspended status are strictly excluded so sellers cannot alter them.
  const parsed = shopUpdateSchema.parse(req.body);

  db.prepare(
    `UPDATE shops
     SET name = ?, tagline = ?, description = ?, logo_url = ?, banner_url = ?,
         country = ?, city = ?, address = ?, support_email = ?, support_phone = ?,
         currency_code = ?, currency_symbol = ?, handling_fee = ?, handling_fee_label = ?,
         min_order_amount = ?, free_delivery_min = ?, service_scope = ?, status = ?,
         updated_at = datetime('now')
     WHERE id = ? AND seller_id = ?`
  ).run(
    parsed.name,
    parsed.tagline,
    parsed.description,
    parsed.logo_url,
    parsed.banner_url,
    parsed.country,
    parsed.city,
    parsed.address,
    parsed.support_email || '',
    parsed.support_phone,
    parsed.currency_code.toUpperCase(),
    parsed.currency_symbol,
    parsed.handling_fee,
    parsed.handling_fee_label || 'Packaging & Service Fee',
    parsed.min_order_amount,
    parsed.free_delivery_min ?? null,
    parsed.service_scope,
    parsed.status,
    shop.id,
    req.sellerUser!.id
  );

  const updated = db.prepare('SELECT * FROM shops WHERE id = ?').get(shop.id);
  res.json({shop: updated});
}

// --- SELLER CATEGORIES (TENANT-ISOLATED) ---
export function listSellerCategories(req: Request, res: Response): void {
  const shopId = req.sellerShop!.id;
  const items = db
    .prepare(
      `SELECT c.*, p.name as parent_name,
              (SELECT COUNT(*) FROM products pr WHERE pr.category_id = c.id AND pr.shop_id = ?) as product_count
       FROM categories c
       LEFT JOIN categories p ON p.id = c.parent_id
       WHERE c.shop_id = ?
       ORDER BY COALESCE(c.parent_id, 0) ASC, c.sort_order ASC, c.name ASC`
    )
    .all(shopId, shopId);
  res.json({items});
}

const sellerCategorySchema = z.object({
  parent_id: z.number().int().positive().nullable().default(null),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).default(''),
  image_url: safeImageUrlSchema.default(''),
  sort_order: z.number().int().min(0).default(0),
  is_active: z.boolean().default(true),
});

export function createSellerCategory(req: Request, res: Response): void {
  const shopId = req.sellerShop!.id;
  const parsed = sellerCategorySchema.parse(req.body);

  if (parsed.parent_id) {
    const parentCat = db
      .prepare('SELECT id FROM categories WHERE id = ? AND shop_id = ?')
      .get(parsed.parent_id, shopId);
    if (!parentCat) {
      throw new HttpError('Parent category does not belong to your shop.', 403);
    }
  }

  let baseSlug = slugify(`${req.sellerShop!.slug}-${parsed.name}`) || `cat-${Date.now()}`;
  let slug = baseSlug;
  let i = 1;
  while (db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug)) {
    slug = `${baseSlug}-${i++}`;
  }

  const ins = db
    .prepare(
      `INSERT INTO categories (shop_id, parent_id, name, slug, description, image_url, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      shopId,
      parsed.parent_id,
      parsed.name,
      slug,
      parsed.description,
      parsed.image_url,
      parsed.sort_order,
      parsed.is_active ? 1 : 0
    );

  res.status(201).json({id: Number(ins.lastInsertRowid)});
}

export function updateSellerCategory(req: Request, res: Response): void {
  const shopId = req.sellerShop!.id;
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid category ID.', 400);
  const parsed = sellerCategorySchema.parse(req.body);

  if (parsed.parent_id === id) {
    throw new HttpError('Category cannot be its own parent.', 400);
  }
  if (parsed.parent_id) {
    const parentCat = db
      .prepare('SELECT id FROM categories WHERE id = ? AND shop_id = ?')
      .get(parsed.parent_id, shopId);
    if (!parentCat) {
      throw new HttpError('Parent category does not belong to your shop.', 403);
    }
  }

  const upd = db
    .prepare(
      `UPDATE categories
       SET parent_id = ?, name = ?, description = ?, image_url = ?, sort_order = ?, is_active = ?
       WHERE id = ? AND shop_id = ?`
    )
    .run(
      parsed.parent_id,
      parsed.name,
      parsed.description,
      parsed.image_url,
      parsed.sort_order,
      parsed.is_active ? 1 : 0,
      id,
      shopId
    );
  if (upd.changes === 0) throw new HttpError('Category not found in your shop.', 404);
  res.json({ok: true});
}

export function deleteSellerCategory(req: Request, res: Response): void {
  const shopId = req.sellerShop!.id;
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid category ID.', 400);
  const del = db
    .prepare('DELETE FROM categories WHERE id = ? AND shop_id = ?')
    .run(id, shopId);
  if (del.changes === 0) throw new HttpError('Category not found in your shop.', 404);
  res.json({ok: true});
}

// --- SELLER PRODUCTS (TENANT-ISOLATED) ---
export function listSellerProducts(req: Request, res: Response): void {
  const shopId = req.sellerShop!.id;
  const search = String(req.query.search || '').trim();
  const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const offset = (page - 1) * limit;

  const where: string[] = ['p.shop_id = ?'];
  const params: unknown[] = [shopId];
  if (search) {
    const like = `%${search}%`;
    where.push('(p.name LIKE ? OR p.sku LIKE ?)');
    params.push(like, like);
  }
  if (categoryId) {
    where.push('p.category_id = ?');
    params.push(categoryId);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const total = (
    db.prepare(`SELECT COUNT(*) as c FROM products p ${whereSql}`).get(...params) as {
      c: number;
    }
  ).c;

  const products = db
    .prepare(
      `SELECT p.*, c.name as category_name
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       ${whereSql}
       ORDER BY p.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as any[];

  const imgStmt = db.prepare(
    'SELECT id, image_url, sort_order, is_primary FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC'
  );

  res.json({
    items: products.map((p) => ({
      ...p,
      images: imgStmt.all(p.id),
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
}

const sellerProductSchema = z.object({
  category_id: z.number().int().positive().nullable(),
  name: z.string().trim().min(2).max(160),
  sku: z.string().trim().min(2).max(60),
  description: z.string().trim().max(4000).default(''),
  price: z.number().min(0),
  discount_price: z.number().min(0).nullable().optional(),
  extra_fee: z.number().min(0).max(10000).default(0),
  unit: z.string().trim().min(1).max(40).default('piece'),
  stock_quantity: z.number().int().min(0),
  low_stock_threshold: z.number().int().min(0).default(10),
  is_active: z.boolean().default(true),
  images: z.array(safeImageUrlSchema.min(1)).default([]),
});

export function createSellerProduct(req: Request, res: Response): void {
  const shop = req.sellerShop!;
  const parsed = sellerProductSchema.parse(req.body);

  if (parsed.category_id) {
    const ownCat = db
      .prepare('SELECT id FROM categories WHERE id = ? AND shop_id = ?')
      .get(parsed.category_id, shop.id);
    if (!ownCat) {
      throw new HttpError('Selected category does not belong to your shop.', 403);
    }
  }

  let sku = parsed.sku.toUpperCase();
  const skuExists = db.prepare('SELECT id FROM products WHERE sku = ?').get(sku);
  if (skuExists) {
    sku = `S${shop.id}-${sku}`;
    if (db.prepare('SELECT id FROM products WHERE sku = ?').get(sku)) {
      throw new HttpError('Product SKU already exists. Please use a unique SKU.', 409);
    }
  }

  let baseSlug = slugify(`${shop.slug}-${parsed.name}`) || `product-${Date.now()}`;
  let slug = baseSlug;
  let counter = 1;
  while (db.prepare('SELECT id FROM products WHERE slug = ?').get(slug)) {
    slug = `${baseSlug}-${counter++}`;
  }

  const productId = db.transaction(() => {
    const ins = db
      .prepare(
        `INSERT INTO products (
          shop_id, category_id, name, slug, sku, description, price, discount_price,
          extra_fee, unit, stock_quantity, low_stock_threshold, is_featured, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        shop.id,
        parsed.category_id,
        parsed.name,
        slug,
        sku,
        parsed.description,
        parsed.price,
        parsed.discount_price ?? null,
        parsed.extra_fee,
        parsed.unit,
        parsed.stock_quantity,
        parsed.low_stock_threshold,
        parsed.is_active ? 1 : 0
      );
    const pid = Number(ins.lastInsertRowid);
    const insImg = db.prepare(
      'INSERT INTO product_images (product_id, image_url, sort_order, is_primary) VALUES (?, ?, ?, ?)'
    );
    parsed.images.forEach((url, idx) => {
      insImg.run(pid, url, idx, idx === 0 ? 1 : 0);
    });
    return pid;
  })();

  res.status(201).json({id: productId});
}

export function updateSellerProduct(req: Request, res: Response): void {
  const shop = req.sellerShop!;
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid product ID.', 400);
  const parsed = sellerProductSchema.parse(req.body);

  if (parsed.category_id) {
    const ownCat = db
      .prepare('SELECT id FROM categories WHERE id = ? AND shop_id = ?')
      .get(parsed.category_id, shop.id);
    if (!ownCat) {
      throw new HttpError('Selected category does not belong to your shop.', 403);
    }
  }

  const normalizedSku = parsed.sku.toUpperCase();
  const conflictingSku = db
    .prepare('SELECT id FROM products WHERE sku = ? AND id != ?')
    .get(normalizedSku, id);
  if (conflictingSku) {
    throw new HttpError('SKU is already in use by another product.', 409);
  }

  const tx = db.transaction(() => {
    const upd = db
      .prepare(
        `UPDATE products
         SET category_id = ?, name = ?, sku = ?, description = ?, price = ?,
             discount_price = ?, extra_fee = ?, unit = ?, stock_quantity = ?,
             low_stock_threshold = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ? AND shop_id = ?`
      )
      .run(
        parsed.category_id,
        parsed.name,
        normalizedSku,
        parsed.description,
        parsed.price,
        parsed.discount_price ?? null,
        parsed.extra_fee,
        parsed.unit,
        parsed.stock_quantity,
        parsed.low_stock_threshold,
        parsed.is_active ? 1 : 0,
        id,
        shop.id
      );
    if (upd.changes === 0) throw new HttpError('Product not found in your shop.', 404);

    db.prepare('DELETE FROM product_images WHERE product_id = ?').run(id);
    const insImg = db.prepare(
      'INSERT INTO product_images (product_id, image_url, sort_order, is_primary) VALUES (?, ?, ?, ?)'
    );
    parsed.images.forEach((url, idx) => {
      insImg.run(id, url, idx, idx === 0 ? 1 : 0);
    });
  });
  tx.immediate();

  res.json({ok: true});
}

export function deleteSellerProduct(req: Request, res: Response): void {
  const shopId = req.sellerShop!.id;
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid product ID.', 400);
  const del = db
    .prepare('DELETE FROM products WHERE id = ? AND shop_id = ?')
    .run(id, shopId);
  if (del.changes === 0) throw new HttpError('Product not found in your shop.', 404);
  res.json({ok: true});
}

// --- SELLER SERVICE LOCATIONS (COUNTRIES, REGIONS, DELIVERY FEES) ---
export function listSellerLocations(req: Request, res: Response): void {
  const items = db
    .prepare(
      'SELECT * FROM shop_service_locations WHERE shop_id = ? ORDER BY sort_order ASC, id ASC'
    )
    .all(req.sellerShop!.id);
  res.json({items});
}

const locationSchema = z.object({
  country: z.string().trim().min(2).max(80),
  region_city: z.string().trim().min(2).max(120),
  area_code: z.string().trim().max(30).default(''),
  shipping_fee: z.number().min(0),
  min_order_amount: z.number().min(0).default(0),
  free_shipping_min: z.number().min(0).nullable().optional(),
  estimated_delivery: z.string().trim().min(2).max(80).default('1-3 business days'),
  is_active: z.boolean().default(true),
  sort_order: z.number().int().min(0).default(0),
});

export function createSellerLocation(req: Request, res: Response): void {
  const shopId = req.sellerShop!.id;
  const parsed = locationSchema.parse(req.body);
  const ins = db
    .prepare(
      `INSERT INTO shop_service_locations (
        shop_id, country, region_city, area_code, shipping_fee, min_order_amount,
        free_shipping_min, estimated_delivery, is_active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      shopId,
      parsed.country,
      parsed.region_city,
      parsed.area_code,
      parsed.shipping_fee,
      parsed.min_order_amount,
      parsed.free_shipping_min ?? null,
      parsed.estimated_delivery,
      parsed.is_active ? 1 : 0,
      parsed.sort_order
    );
  res.status(201).json({id: Number(ins.lastInsertRowid)});
}

export function updateSellerLocation(req: Request, res: Response): void {
  const shopId = req.sellerShop!.id;
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid location ID.', 400);
  const parsed = locationSchema.parse(req.body);
  const upd = db
    .prepare(
      `UPDATE shop_service_locations
       SET country = ?, region_city = ?, area_code = ?, shipping_fee = ?,
           min_order_amount = ?, free_shipping_min = ?, estimated_delivery = ?,
           is_active = ?, sort_order = ?
       WHERE id = ? AND shop_id = ?`
    )
    .run(
      parsed.country,
      parsed.region_city,
      parsed.area_code,
      parsed.shipping_fee,
      parsed.min_order_amount,
      parsed.free_shipping_min ?? null,
      parsed.estimated_delivery,
      parsed.is_active ? 1 : 0,
      parsed.sort_order,
      id,
      shopId
    );
  if (upd.changes === 0) throw new HttpError('Service location not found in your shop.', 404);
  res.json({ok: true});
}

export function deleteSellerLocation(req: Request, res: Response): void {
  const shopId = req.sellerShop!.id;
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid location ID.', 400);
  const del = db
    .prepare('DELETE FROM shop_service_locations WHERE id = ? AND shop_id = ?')
    .run(id, shopId);
  if (del.changes === 0) throw new HttpError('Service location not found in your shop.', 404);
  res.json({ok: true});
}

// --- SELLER CUSTOM FEES ---
export function listSellerFees(req: Request, res: Response): void {
  const items = db
    .prepare('SELECT * FROM shop_fees WHERE shop_id = ? ORDER BY id ASC')
    .all(req.sellerShop!.id);
  res.json({items});
}

const shopFeeSchema = z.object({
  name: z.string().trim().min(2).max(100),
  fee_type: z.enum(['fixed', 'percentage']).default('fixed'),
  amount: z.number().min(0).max(50000),
  is_active: z.boolean().default(true),
});

export function createSellerFee(req: Request, res: Response): void {
  const parsed = shopFeeSchema.parse(req.body);
  if (parsed.fee_type === 'percentage' && parsed.amount > 100) {
    throw new HttpError('Percentage fee cannot exceed 100%.', 400);
  }
  const ins = db
    .prepare(
      'INSERT INTO shop_fees (shop_id, name, fee_type, amount, is_active) VALUES (?, ?, ?, ?, ?)'
    )
    .run(
      req.sellerShop!.id,
      parsed.name,
      parsed.fee_type,
      parsed.amount,
      parsed.is_active ? 1 : 0
    );
  res.status(201).json({id: Number(ins.lastInsertRowid)});
}

export function updateSellerFee(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid fee ID.', 400);
  const parsed = shopFeeSchema.parse(req.body);
  if (parsed.fee_type === 'percentage' && parsed.amount > 100) {
    throw new HttpError('Percentage fee cannot exceed 100%.', 400);
  }
  const upd = db
    .prepare(
      'UPDATE shop_fees SET name = ?, fee_type = ?, amount = ?, is_active = ? WHERE id = ? AND shop_id = ?'
    )
    .run(
      parsed.name,
      parsed.fee_type,
      parsed.amount,
      parsed.is_active ? 1 : 0,
      id,
      req.sellerShop!.id
    );
  if (upd.changes === 0) throw new HttpError('Shop fee not found.', 404);
  res.json({ok: true});
}

export function deleteSellerFee(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid fee ID.', 400);
  const del = db
    .prepare('DELETE FROM shop_fees WHERE id = ? AND shop_id = ?')
    .run(id, req.sellerShop!.id);
  if (del.changes === 0) throw new HttpError('Shop fee not found.', 404);
  res.json({ok: true});
}

// --- SELLER ORDERS (TENANT-ISOLATED) ---
export function listSellerOrders(req: Request, res: Response): void {
  const shopId = req.sellerShop!.id;
  const status = String(req.query.status || 'all').trim();
  const search = String(req.query.search || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15));
  const offset = (page - 1) * limit;

  const where: string[] = ['o.shop_id = ?'];
  const params: unknown[] = [shopId];

  if (status && status !== 'all') {
    where.push('o.status = ?');
    params.push(status);
  }
  if (search) {
    where.push('(o.order_number LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const total = (
    db.prepare(`SELECT COUNT(*) as c FROM orders o ${whereSql}`).get(...params) as {
      c: number;
    }
  ).c;

  const items = db
    .prepare(
      `SELECT o.*,
              (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) as item_count
       FROM orders o
       ${whereSql}
       ORDER BY o.created_at DESC, o.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);

  res.json({
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
}

export function getSellerOrderDetail(req: Request, res: Response): void {
  const shopId = req.sellerShop!.id;
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid order ID.', 400);

  const order = db
    .prepare('SELECT * FROM orders WHERE id = ? AND shop_id = ?')
    .get(id, shopId) as any;
  if (!order) throw new HttpError('Order not found in your shop.', 404);

  const items = db
    .prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC')
    .all(order.id);
  const history = db
    .prepare('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY id ASC')
    .all(order.id);

  res.json({order: {...order, items, history}});
}

const sellerOrderStatusSchema = z.object({
  status: z.enum([
    'pending',
    'confirmed',
    'packed',
    'out_for_delivery',
    'delivered',
    'cancelled',
    'returned',
  ]),
  note: z.string().trim().max(300).optional().default(''),
});

export function updateSellerOrderStatus(req: Request, res: Response): void {
  const shop = req.sellerShop!;
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid order ID.', 400);
  const parsed = sellerOrderStatusSchema.parse(req.body);
  const stockTrackingEnabled = getSettingMap().stock_tracking_enabled !== 'false';

  const tx = db.transaction(() => {
    const order = db
      .prepare('SELECT id, order_number, status, payment_method FROM orders WHERE id = ? AND shop_id = ?')
      .get(id, shop.id) as {id: number; order_number: string; status: string; payment_method: string} | undefined;
    if (!order) throw new HttpError('Order not found in your shop.', 404);

    const effect = getOrderStatusEffect(order.status as Parameters<typeof getOrderStatusEffect>[0], parsed.status);
    if (effect === 'reactivate' && order.payment_method === 'Bank Transfer') {
      throw new HttpError('A cancelled bank-transfer order cannot be reopened because its payment intent was cancelled. Place a new order instead.', 409);
    }
    if (parsed.status === 'delivered' && order.payment_method === 'Bank Transfer') {
      const verified = db.prepare("SELECT 1 FROM payment_intents WHERE order_id = ? AND status = 'paid'").get(id);
      if (!verified) throw new HttpError('A bank-transfer order cannot be delivered until its payment is verified.', 409);
    }
    if (effect === 'cancel' && order.payment_method === 'Bank Transfer') {
      const verified = db.prepare("SELECT 1 FROM payment_intents WHERE order_id = ? AND status = 'paid'").get(id);
      if (verified) throw new HttpError('This order has a verified payment. Process its refund before cancellation.', 409);
      db.prepare("UPDATE payment_intents SET status = 'cancelled', updated_at = datetime('now') WHERE order_id = ? AND status IN ('awaiting_reference','review_required','rejected')").run(id);
      db.prepare(`INSERT INTO payment_intent_events (payment_intent_id, event_type, actor_type, note)
        SELECT id, 'cancelled', 'system', 'Unpaid order cancelled by the seller.' FROM payment_intents WHERE order_id = ? AND status = 'cancelled'`).run(id);
    }

    if (effect === 'cancel') {
      const items = db
        .prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?')
        .all(id) as Array<{product_id: number | null; quantity: number}>;
      const restoreTracked = db.prepare('UPDATE products SET stock_quantity = stock_quantity + ?, sales_count = MAX(0, sales_count - ?) WHERE id = ? AND shop_id = ?');
      const restoreSales = db.prepare('UPDATE products SET sales_count = MAX(0, sales_count - ?) WHERE id = ? AND shop_id = ?');
      for (const item of items) {
        if (!item.product_id) continue;
        if (stockTrackingEnabled) restoreTracked.run(item.quantity, item.quantity, item.product_id, shop.id);
        else restoreSales.run(item.quantity, item.product_id, shop.id);
      }
    } else if (effect === 'reactivate') {
      const items = db
        .prepare('SELECT product_id, product_name, quantity FROM order_items WHERE order_id = ?')
        .all(id) as Array<{product_id: number | null; product_name: string; quantity: number}>;
      const deductTracked = db.prepare(
        'UPDATE products SET stock_quantity = stock_quantity - ?, sales_count = sales_count + ? WHERE id = ? AND shop_id = ? AND is_active = 1 AND stock_quantity >= ?'
      );
      const addSalesOnly = db.prepare('UPDATE products SET sales_count = sales_count + ? WHERE id = ? AND shop_id = ? AND is_active = 1');
      for (const item of items) {
        if (!item.product_id) continue;
        if (stockTrackingEnabled) {
          const r = deductTracked.run(item.quantity, item.quantity, item.product_id, shop.id, item.quantity);
          if (r.changes === 0) throw new HttpError(`Insufficient stock to reactivate "${item.product_name}".`, 409);
        } else {
          const r = addSalesOnly.run(item.quantity, item.product_id, shop.id);
          if (r.changes === 0) throw new HttpError(`Product "${item.product_name}" is unavailable.`, 409);
        }
      }
    }

    db.prepare(
      "UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ? AND shop_id = ?"
    ).run(parsed.status, id, shop.id);

    if (effect === 'cancel') releaseCouponRedemptionForOrder(id);
    else if (effect === 'reactivate') restoreCouponRedemptionForOrder(id);

    if (order.status !== parsed.status && parsed.status === 'delivered') {
      postOrderDeliveryJournal(id, {userId: req.sellerUser?.id, role: 'seller'});
    } else if (order.status !== parsed.status && parsed.status === 'returned') {
      postOrderReturnJournal(id, {userId: req.sellerUser?.id, role: 'seller'});
    }

    db.prepare(
      `INSERT INTO order_status_history (order_id, status, note, changed_by)
       VALUES (?, ?, ?, ?)`
    ).run(
      id,
      parsed.status,
      parsed.note || `Updated to ${parsed.status} by ${shop.name}`,
      `${shop.name} (Seller)`
    );
  });
  tx.immediate();

  res.json({ok: true});
}
