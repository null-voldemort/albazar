import type {Request, Response} from 'express';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {saveOptimizedImage} from '../middleware/upload.ts';
import {
  createDatabaseBackup,
  listBackups,
  resolveBackupFilePath,
  inspectLiveDatabase,
  verifyDatabaseBackup,
} from '../services/backup.ts';
import {parseCsv, toCsv} from '../utils/csv.ts';
import {parsePositiveIntId} from '../utils/crypto.ts';
import {logAdminAction} from './adminAuthController.ts';
import {platformSettingsRepository} from '../repositories/index.ts';

function slugify(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// --- IMAGE UPLOAD ---
export async function uploadImages(req: Request, res: Response): Promise<void> {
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

// --- PRODUCTS ---
export function listAdminProducts(req: Request, res: Response): void {
  const search = String(req.query.search || '').trim();
  const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
  const shopId = req.query.shopId ? Number(req.query.shopId) : null;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: unknown[] = [];
  if (search) {
    const like = `%${search}%`;
    where.push('(p.name LIKE ? OR p.sku LIKE ? OR sh.name LIKE ?)');
    params.push(like, like, like);
  }
  if (categoryId) {
    where.push('p.category_id = ?');
    params.push(categoryId);
  }
  if (shopId) {
    where.push('p.shop_id = ?');
    params.push(shopId);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (
    db
      .prepare(`SELECT COUNT(*) as c FROM products p LEFT JOIN shops sh ON sh.id = p.shop_id ${whereSql}`)
      .get(...params) as {c: number}
  ).c;

  const products = db
    .prepare(
      `SELECT p.*, c.name as category_name, sh.name as shop_name, sh.is_official as shop_is_official
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN shops sh ON sh.id = p.shop_id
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

function getDefaultOfficialShopId(): number {
  const official = db
    .prepare('SELECT id FROM shops WHERE is_official = 1 ORDER BY id ASC LIMIT 1')
    .get() as {id: number} | undefined;
  return official?.id ?? 1;
}

const productSchema = z.object({
  shop_id: z.number().int().positive().nullable().optional(),
  category_id: z.number().int().positive().nullable(),
  name: z.string().trim().min(2).max(160),
  sku: z.string().trim().min(2).max(60),
  description: z.string().trim().max(4000).default(''),
  price: z.number().min(0),
  discount_price: z.number().min(0).nullable().optional(),
  extra_fee: z.number().min(0).default(0),
  unit: z.string().trim().min(1).max(40).default('piece'),
  stock_quantity: z.number().int().min(0),
  low_stock_threshold: z.number().int().min(0).default(10),
  is_featured: z.boolean().default(false),
  is_active: z.boolean().default(true),
  images: z.array(z.string().trim().min(1)).default([]),
});

export function createAdminProduct(req: Request, res: Response): void {
  const parsed = productSchema.parse(req.body);
  const shopId = parsed.shop_id ?? getDefaultOfficialShopId();
  let baseSlug = slugify(parsed.name) || `product-${Date.now()}`;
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
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        shopId,
        parsed.category_id,
        parsed.name,
        slug,
        parsed.sku.toUpperCase(),
        parsed.description,
        parsed.price,
        parsed.discount_price ?? null,
        parsed.extra_fee ?? 0,
        parsed.unit,
        parsed.stock_quantity,
        parsed.low_stock_threshold,
        parsed.is_featured ? 1 : 0,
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

  logAdminAction(
    req.adminUser,
    'CREATE_PRODUCT',
    'product',
    productId,
    `Created product "${parsed.name}" (${parsed.sku})`
  );
  res.status(201).json({id: productId});
}

export function updateAdminProduct(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid product ID.', 400);
  const parsed = productSchema.parse(req.body);

  db.transaction(() => {
    const current = db.prepare('SELECT shop_id FROM products WHERE id = ?').get(id) as
      | {shop_id: number | null}
      | undefined;
    if (!current) throw new HttpError('Product not found.', 404);
    const targetShopId = parsed.shop_id ?? current.shop_id ?? getDefaultOfficialShopId();

    const upd = db
      .prepare(
        `UPDATE products
         SET shop_id = ?, category_id = ?, name = ?, sku = ?, description = ?, price = ?,
             discount_price = ?, extra_fee = ?, unit = ?, stock_quantity = ?, low_stock_threshold = ?,
             is_featured = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(
        targetShopId,
        parsed.category_id,
        parsed.name,
        parsed.sku.toUpperCase(),
        parsed.description,
        parsed.price,
        parsed.discount_price ?? null,
        parsed.extra_fee ?? 0,
        parsed.unit,
        parsed.stock_quantity,
        parsed.low_stock_threshold,
        parsed.is_featured ? 1 : 0,
        parsed.is_active ? 1 : 0,
        id
      );
    if (upd.changes === 0) throw new HttpError('Product not found.', 404);

    db.prepare('DELETE FROM product_images WHERE product_id = ?').run(id);
    const insImg = db.prepare(
      'INSERT INTO product_images (product_id, image_url, sort_order, is_primary) VALUES (?, ?, ?, ?)'
    );
    parsed.images.forEach((url, idx) => {
      insImg.run(id, url, idx, idx === 0 ? 1 : 0);
    });
  })();

  logAdminAction(
    req.adminUser,
    'UPDATE_PRODUCT',
    'product',
    id,
    `Updated product "${parsed.name}"`
  );
  res.json({ok: true});
}

export function deleteAdminProduct(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid product ID.', 400);
  const resDel = db.prepare('DELETE FROM products WHERE id = ?').run(id);
  if (resDel.changes === 0) throw new HttpError('Product not found.', 404);
  logAdminAction(req.adminUser, 'DELETE_PRODUCT', 'product', id, `Deleted product #${id}`);
  res.json({ok: true});
}

const bulkActionSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1),
  action: z.enum(['activate', 'deactivate', 'delete', 'feature', 'unfeature']),
});

export function bulkProductAction(req: Request, res: Response): void {
  const parsed = bulkActionSchema.parse(req.body);
  const placeholders = parsed.ids.map(() => '?').join(',');

  if (parsed.action === 'activate') {
    db.prepare(`UPDATE products SET is_active = 1 WHERE id IN (${placeholders})`).run(...parsed.ids);
  } else if (parsed.action === 'deactivate') {
    db.prepare(`UPDATE products SET is_active = 0 WHERE id IN (${placeholders})`).run(...parsed.ids);
  } else if (parsed.action === 'feature') {
    db.prepare(`UPDATE products SET is_featured = 1 WHERE id IN (${placeholders})`).run(...parsed.ids);
  } else if (parsed.action === 'unfeature') {
    db.prepare(`UPDATE products SET is_featured = 0 WHERE id IN (${placeholders})`).run(...parsed.ids);
  } else if (parsed.action === 'delete') {
    db.prepare(`DELETE FROM products WHERE id IN (${placeholders})`).run(...parsed.ids);
  }

  logAdminAction(
    req.adminUser,
    `BULK_PRODUCT_${parsed.action.toUpperCase()}`,
    'product',
    parsed.ids.join(','),
    `Applied ${parsed.action} to ${parsed.ids.length} products`
  );
  res.json({ok: true});
}

export function exportProductsCsv(_req: Request, res: Response): void {
  const rows = db
    .prepare(
      `SELECT p.sku, p.name, c.slug as category_slug, p.price, p.discount_price,
              p.unit, p.stock_quantity, p.low_stock_threshold, p.is_featured, p.is_active, p.description
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       ORDER BY p.id ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const headers = [
    'sku',
    'name',
    'category_slug',
    'price',
    'discount_price',
    'unit',
    'stock_quantity',
    'low_stock_threshold',
    'is_featured',
    'is_active',
    'description',
  ];
  const csv = toCsv(headers, rows);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="al-bazar-products.csv"');
  res.send(csv);
}

export function importProductsCsv(req: Request, res: Response): void {
  const {csvText} = z.object({csvText: z.string().min(5).max(500_000)}).parse(req.body);
  const rows = parseCsv(csvText);
  if (rows.length === 0) {
    throw new HttpError('CSV has no data rows.', 400);
  }

  let imported = 0;
  let updated = 0;

  db.transaction(() => {
    for (const r of rows) {
      const sku = (r.sku || '').trim().toUpperCase();
      const name = (r.name || '').trim();
      const price = Number(r.price);
      if (!sku || !name || !Number.isFinite(price) || price < 0) continue;

      const discountPrice =
        r.discount_price && Number.isFinite(Number(r.discount_price))
          ? Number(r.discount_price)
          : null;
      const unit = (r.unit || 'piece').trim();
      const stock = Math.max(0, Math.floor(Number(r.stock_quantity) || 0));
      const low = Math.max(0, Math.floor(Number(r.low_stock_threshold) || 10));
      const isFeatured = r.is_featured === '1' || r.is_featured === 'true' ? 1 : 0;
      const isActive = r.is_active === '0' || r.is_active === 'false' ? 0 : 1;
      const desc = r.description || '';

      let categoryId: number | null = null;
      if (r.category_slug) {
        const cat = db
          .prepare('SELECT id FROM categories WHERE slug = ?')
          .get(r.category_slug.trim()) as {id: number} | undefined;
        categoryId = cat?.id ?? null;
      }

      const existing = db
        .prepare('SELECT id FROM products WHERE sku = ?')
        .get(sku) as {id: number} | undefined;

      if (existing) {
        db.prepare(
          `UPDATE products
           SET category_id = COALESCE(?, category_id), name = ?, price = ?, discount_price = ?,
               unit = ?, stock_quantity = ?, low_stock_threshold = ?, is_featured = ?,
               is_active = ?, description = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          categoryId,
          name,
          price,
          discountPrice,
          unit,
          stock,
          low,
          isFeatured,
          isActive,
          desc,
          existing.id
        );
        updated++;
      } else {
        let baseSlug = slugify(name) || `item-${sku.toLowerCase()}`;
        let slug = baseSlug;
        let idx = 1;
        while (db.prepare('SELECT id FROM products WHERE slug = ?').get(slug)) {
          slug = `${baseSlug}-${idx++}`;
        }
        db.prepare(
          `INSERT INTO products (
            category_id, name, slug, sku, description, price, discount_price, unit,
            stock_quantity, low_stock_threshold, is_featured, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          categoryId,
          name,
          slug,
          sku,
          desc,
          price,
          discountPrice,
          unit,
          stock,
          low,
          isFeatured,
          isActive
        );
        imported++;
      }
    }
  })();

  logAdminAction(
    req.adminUser,
    'IMPORT_PRODUCTS_CSV',
    'product',
    'csv',
    `Imported ${imported}, updated ${updated} products`
  );
  res.json({imported, updated});
}

// --- CATEGORIES ---
export function listAdminCategories(req: Request, res: Response): void {
  const shopId = req.query.shopId ? Number(req.query.shopId) : null;
  const whereSql = shopId ? 'WHERE c.shop_id = ?' : '';
  const params = shopId ? [shopId] : [];
  const items = db
    .prepare(
      `SELECT c.*, p.name as parent_name, sh.name as shop_name, sh.is_official as shop_is_official,
              (SELECT COUNT(*) FROM products pr WHERE pr.category_id = c.id) as product_count
       FROM categories c
       LEFT JOIN categories p ON p.id = c.parent_id
       LEFT JOIN shops sh ON sh.id = c.shop_id
       ${whereSql}
       ORDER BY sh.is_official DESC, COALESCE(c.parent_id, 0) ASC, c.sort_order ASC, c.name ASC`
    )
    .all(...params);
  res.json({items});
}

const categorySchema = z.object({
  shop_id: z.number().int().positive().nullable().optional(),
  parent_id: z.number().int().positive().nullable().default(null),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).default(''),
  image_url: z.string().trim().max(500).default(''),
  sort_order: z.number().int().min(0).default(0),
  is_active: z.boolean().default(true),
});

export function createCategory(req: Request, res: Response): void {
  const parsed = categorySchema.parse(req.body);
  const shopId = parsed.shop_id ?? getDefaultOfficialShopId();
  let baseSlug = slugify(parsed.name) || `cat-${Date.now()}`;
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
  const newId = Number(ins.lastInsertRowid);
  logAdminAction(req.adminUser, 'CREATE_CATEGORY', 'category', newId, parsed.name);
  res.status(201).json({id: newId});
}

export function updateCategory(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid category ID.', 400);
  const parsed = categorySchema.parse(req.body);
  if (parsed.parent_id === id) {
    throw new HttpError('Category cannot be its own parent.', 400);
  }
  const existing = db.prepare('SELECT shop_id FROM categories WHERE id = ?').get(id) as
    | {shop_id: number | null}
    | undefined;
  if (!existing) throw new HttpError('Category not found.', 404);
  const targetShopId = parsed.shop_id ?? existing.shop_id ?? getDefaultOfficialShopId();

  const upd = db
    .prepare(
      `UPDATE categories
       SET shop_id = ?, parent_id = ?, name = ?, description = ?, image_url = ?, sort_order = ?, is_active = ?
       WHERE id = ?`
    )
    .run(
      targetShopId,
      parsed.parent_id,
      parsed.name,
      parsed.description,
      parsed.image_url,
      parsed.sort_order,
      parsed.is_active ? 1 : 0,
      id
    );
  if (upd.changes === 0) throw new HttpError('Category not found.', 404);
  logAdminAction(req.adminUser, 'UPDATE_CATEGORY', 'category', id, parsed.name);
  res.json({ok: true});
}

export function deleteCategory(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid category ID.', 400);
  const del = db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  if (del.changes === 0) throw new HttpError('Category not found.', 404);
  logAdminAction(req.adminUser, 'DELETE_CATEGORY', 'category', id, `Deleted #${id}`);
  res.json({ok: true});
}

// --- DELIVERY ZONES ---
export function listAdminZones(_req: Request, res: Response): void {
  const items = db
    .prepare('SELECT * FROM delivery_zones ORDER BY sort_order ASC, id ASC')
    .all();
  res.json({items});
}

const zoneSchema = z.object({
  name: z.string().trim().min(2).max(120),
  area_code: z.string().trim().max(30).default(''),
  delivery_charge: z.number().min(0),
  min_order_amount: z.number().min(0).default(0),
  free_delivery_min: z.number().min(0).nullable().optional(),
  is_active: z.boolean().default(true),
  sort_order: z.number().int().min(0).default(0),
});

export function createZone(req: Request, res: Response): void {
  const parsed = zoneSchema.parse(req.body);
  const ins = db
    .prepare(
      `INSERT INTO delivery_zones (name, area_code, delivery_charge, min_order_amount, free_delivery_min, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      parsed.name,
      parsed.area_code,
      parsed.delivery_charge,
      parsed.min_order_amount,
      parsed.free_delivery_min ?? null,
      parsed.is_active ? 1 : 0,
      parsed.sort_order
    );
  const newId = Number(ins.lastInsertRowid);
  logAdminAction(req.adminUser, 'CREATE_DELIVERY_ZONE', 'delivery_zone', newId, parsed.name);
  res.status(201).json({id: newId});
}

export function updateZone(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid zone ID.', 400);
  const parsed = zoneSchema.parse(req.body);
  const upd = db
    .prepare(
      `UPDATE delivery_zones
       SET name = ?, area_code = ?, delivery_charge = ?, min_order_amount = ?,
           free_delivery_min = ?, is_active = ?, sort_order = ?
       WHERE id = ?`
    )
    .run(
      parsed.name,
      parsed.area_code,
      parsed.delivery_charge,
      parsed.min_order_amount,
      parsed.free_delivery_min ?? null,
      parsed.is_active ? 1 : 0,
      parsed.sort_order,
      id
    );
  if (upd.changes === 0) throw new HttpError('Delivery zone not found.', 404);
  logAdminAction(req.adminUser, 'UPDATE_DELIVERY_ZONE', 'delivery_zone', id, parsed.name);
  res.json({ok: true});
}

export function deleteZone(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid zone ID.', 400);
  const del = db.prepare('DELETE FROM delivery_zones WHERE id = ?').run(id);
  if (del.changes === 0) throw new HttpError('Delivery zone not found.', 404);
  logAdminAction(req.adminUser, 'DELETE_DELIVERY_ZONE', 'delivery_zone', id, `Deleted #${id}`);
  res.json({ok: true});
}

// --- DELIVERY TIME SLOTS ---
export function listAdminTimeSlots(_req: Request, res: Response): void {
  const items = db
    .prepare('SELECT * FROM delivery_time_slots ORDER BY sort_order ASC, id ASC')
    .all();
  res.json({items});
}

const slotSchema = z.object({
  label: z.string().trim().min(2).max(120),
  start_time: z.string().trim().max(20).default(''),
  end_time: z.string().trim().max(20).default(''),
  is_active: z.boolean().default(true),
  sort_order: z.number().int().min(0).default(0),
});

export function createTimeSlot(req: Request, res: Response): void {
  const parsed = slotSchema.parse(req.body);
  const ins = db
    .prepare(
      `INSERT INTO delivery_time_slots (label, start_time, end_time, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(
      parsed.label,
      parsed.start_time,
      parsed.end_time,
      parsed.is_active ? 1 : 0,
      parsed.sort_order
    );
  const newId = Number(ins.lastInsertRowid);
  logAdminAction(req.adminUser, 'CREATE_TIME_SLOT', 'delivery_time_slot', newId, parsed.label);
  res.status(201).json({id: newId});
}

export function updateTimeSlot(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid slot ID.', 400);
  const parsed = slotSchema.parse(req.body);
  const upd = db
    .prepare(
      `UPDATE delivery_time_slots
       SET label = ?, start_time = ?, end_time = ?, is_active = ?, sort_order = ?
       WHERE id = ?`
    )
    .run(
      parsed.label,
      parsed.start_time,
      parsed.end_time,
      parsed.is_active ? 1 : 0,
      parsed.sort_order,
      id
    );
  if (upd.changes === 0) throw new HttpError('Time slot not found.', 404);
  logAdminAction(req.adminUser, 'UPDATE_TIME_SLOT', 'delivery_time_slot', id, parsed.label);
  res.json({ok: true});
}

export function deleteTimeSlot(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid slot ID.', 400);
  const del = db.prepare('DELETE FROM delivery_time_slots WHERE id = ?').run(id);
  if (del.changes === 0) throw new HttpError('Time slot not found.', 404);
  logAdminAction(req.adminUser, 'DELETE_TIME_SLOT', 'delivery_time_slot', id, `Deleted #${id}`);
  res.json({ok: true});
}

// --- BANNERS ---
export function listAdminBanners(_req: Request, res: Response): void {
  const items = db
    .prepare('SELECT * FROM banners ORDER BY section ASC, sort_order ASC, id ASC')
    .all();
  res.json({items});
}

const bannerSchema = z.object({
  title: z.string().trim().min(2).max(160),
  subtitle: z.string().trim().max(400).default(''),
  cta_text: z.string().trim().max(60).default('Shop Now'),
  cta_link: z.string().trim().max(200).default('/shop'),
  image_url: z.string().trim().max(500).default(''),
  section: z.enum(['hero', 'featured', 'announcement']).default('hero'),
  sort_order: z.number().int().min(0).default(0),
  is_active: z.boolean().default(true),
});

export function createBanner(req: Request, res: Response): void {
  const parsed = bannerSchema.parse(req.body);
  const ins = db
    .prepare(
      `INSERT INTO banners (title, subtitle, cta_text, cta_link, image_url, section, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      parsed.title,
      parsed.subtitle,
      parsed.cta_text,
      parsed.cta_link,
      parsed.image_url,
      parsed.section,
      parsed.sort_order,
      parsed.is_active ? 1 : 0
    );
  const newId = Number(ins.lastInsertRowid);
  logAdminAction(req.adminUser, 'CREATE_BANNER', 'banner', newId, parsed.title);
  res.status(201).json({id: newId});
}

export function updateBanner(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid banner ID.', 400);
  const parsed = bannerSchema.parse(req.body);
  const upd = db
    .prepare(
      `UPDATE banners
       SET title = ?, subtitle = ?, cta_text = ?, cta_link = ?, image_url = ?,
           section = ?, sort_order = ?, is_active = ?
       WHERE id = ?`
    )
    .run(
      parsed.title,
      parsed.subtitle,
      parsed.cta_text,
      parsed.cta_link,
      parsed.image_url,
      parsed.section,
      parsed.sort_order,
      parsed.is_active ? 1 : 0,
      id
    );
  if (upd.changes === 0) throw new HttpError('Banner not found.', 404);
  logAdminAction(req.adminUser, 'UPDATE_BANNER', 'banner', id, parsed.title);
  res.json({ok: true});
}

export function deleteBanner(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid banner ID.', 400);
  const del = db.prepare('DELETE FROM banners WHERE id = ?').run(id);
  if (del.changes === 0) throw new HttpError('Banner not found.', 404);
  logAdminAction(req.adminUser, 'DELETE_BANNER', 'banner', id, `Deleted #${id}`);
  res.json({ok: true});
}

// --- COUPONS ---
export function listAdminCoupons(_req: Request, res: Response): void {
  const items = db.prepare('SELECT * FROM coupons ORDER BY id DESC').all();
  res.json({items});
}

const couponSchema = z.object({
  code: z.string().trim().min(2).max(40),
  discount_type: z.enum(['percentage', 'fixed']),
  discount_value: z.number().positive(),
  min_order_amount: z.number().min(0).default(0),
  max_discount: z.number().min(0).nullable().optional(),
  usage_limit: z.number().int().positive().nullable().optional(),
  expires_at: z.string().trim().nullable().optional(),
  is_active: z.boolean().default(true),
});

export function createCoupon(req: Request, res: Response): void {
  const parsed = couponSchema.parse(req.body);
  const code = parsed.code.toUpperCase();
  const ins = db
    .prepare(
      `INSERT INTO coupons (code, discount_type, discount_value, min_order_amount, max_discount, usage_limit, expires_at, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      code,
      parsed.discount_type,
      parsed.discount_value,
      parsed.min_order_amount,
      parsed.max_discount ?? null,
      parsed.usage_limit ?? null,
      parsed.expires_at || null,
      parsed.is_active ? 1 : 0
    );
  const newId = Number(ins.lastInsertRowid);
  logAdminAction(req.adminUser, 'CREATE_COUPON', 'coupon', newId, code);
  res.status(201).json({id: newId});
}

export function updateCoupon(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid coupon ID.', 400);
  const parsed = couponSchema.parse(req.body);
  const code = parsed.code.toUpperCase();
  const existing = db.prepare('SELECT code, used_count FROM coupons WHERE id = ?')
    .get(id) as {code: string; used_count: number} | undefined;
  if (!existing) throw new HttpError('Coupon not found.', 404);
  if (existing.code.toUpperCase() !== code) {
    const linkedOrders = db.prepare(
      'SELECT 1 FROM orders WHERE UPPER(coupon_code) = UPPER(?) LIMIT 1'
    ).get(existing.code);
    if (existing.used_count > 0 || linkedOrders) {
      throw new HttpError('A coupon code cannot be changed after it has been used. Create a new coupon instead.', 409);
    }
  }
  db
    .prepare(
      `UPDATE coupons
       SET code = ?, discount_type = ?, discount_value = ?, min_order_amount = ?,
           max_discount = ?, usage_limit = ?, expires_at = ?, is_active = ?
       WHERE id = ?`
    )
    .run(
      code,
      parsed.discount_type,
      parsed.discount_value,
      parsed.min_order_amount,
      parsed.max_discount ?? null,
      parsed.usage_limit ?? null,
      parsed.expires_at || null,
      parsed.is_active ? 1 : 0,
      id
    );
  logAdminAction(req.adminUser, 'UPDATE_COUPON', 'coupon', id, code);
  res.json({ok: true});
}

export function deleteCoupon(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid coupon ID.', 400);
  const existing = db.prepare('SELECT code, used_count FROM coupons WHERE id = ?')
    .get(id) as {code: string; used_count: number} | undefined;
  if (!existing) throw new HttpError('Coupon not found.', 404);
  const linkedOrders = db.prepare(
    'SELECT 1 FROM orders WHERE UPPER(coupon_code) = UPPER(?) LIMIT 1'
  ).get(existing.code);
  if (existing.used_count > 0 || linkedOrders) {
    throw new HttpError('A coupon with order history cannot be deleted. Deactivate it instead.', 409);
  }
  db.prepare('DELETE FROM coupons WHERE id = ?').run(id);
  logAdminAction(req.adminUser, 'DELETE_COUPON', 'coupon', id, `Deleted #${id}`);
  res.json({ok: true});
}

// --- SETTINGS ---
export async function getAdminSettings(req: Request, res: Response): Promise<void> {
  const rows = await platformSettingsRepository.listAll();
  const settings: Record<string, string> = {};
  for (const row of rows) {
    if (ADMIN_SETTING_KEYS.has(row.key) && (!OWNER_ONLY_SETTING_KEYS.has(row.key) || req.adminUser?.role === 'admin')) {
      settings[row.key] = row.value;
    }
  }
  res.json({settings});
}

const ADMIN_SETTING_KEYS = new Set([
  'store_name', 'store_tagline', 'logo_url', 'favicon_url', 'contact_phone',
  'contact_email', 'contact_address', 'currency_symbol', 'currency_code',
  'currency_position', 'currency_show_decimals', 'tax_rate',
  'free_delivery_global_min', 'delivery_slots_enabled', 'opening_hours',
  'accepting_orders', 'closed_message', 'footer_text', 'seo_title',
  'seo_description', 'order_prefix', 'low_stock_threshold',
  'seller_registration_enabled', 'default_seller_commission_rate',
  'default_seller_handling_fee', 'default_seller_handling_fee_label',
  'default_seller_min_order_amount', 'default_seller_service_scope',
  'announcement_text', 'announcement_enabled', 'theme_config',
  'terms_content', 'privacy_content', 'cod_enabled', 'guest_checkout_enabled',
  'stock_tracking_enabled', 'order_minimum_subtotal', 'order_maximum_total',
  'max_distinct_items_per_order', 'max_quantity_per_item',
  'platform_maintenance_enabled', 'platform_maintenance_message', 'customer_registration_enabled', 'automatic_backups_enabled', 'backup_interval_hours', 'backup_retention_count',
  'refunds_enabled', 'refund_window_days', 'refund_max_requests_per_order', 'shipment_tracking_enabled',
  'reviews_enabled', 'review_auto_publish', 'support_enabled', 'support_max_open_tickets',
  'disputes_enabled', 'dispute_window_days', 'risk_monitoring_enabled',
  'risk_orders_per_hour_threshold', 'risk_order_total_threshold_minor', 'risk_refund_requests_24h_threshold',
  'questions_enabled', 'product_alerts_enabled', 'wishlists_enabled', 'saved_carts_enabled',
  'abuse_reports_enabled', 'saved_carts_per_customer', 'wishlist_items_per_customer',
  'product_alerts_per_customer', 'questions_per_customer_daily', 'abuse_reports_per_customer_daily',
  'bank_transfer_enabled', 'bank_transfer_instructions', 'payment_webhooks_enabled',
  'shipment_webhooks_enabled', 'notifications_enabled', 'email_notifications_enabled', 'sms_notifications_enabled',
]);

const OWNER_ONLY_SETTING_KEYS = new Set([
  'platform_maintenance_enabled', 'platform_maintenance_message',
  'customer_registration_enabled', 'seller_registration_enabled',
  'automatic_backups_enabled', 'backup_interval_hours', 'backup_retention_count',
  'refunds_enabled', 'refund_window_days', 'refund_max_requests_per_order',
  'shipment_tracking_enabled', 'reviews_enabled', 'review_auto_publish',
  'support_enabled', 'support_max_open_tickets', 'disputes_enabled',
  'dispute_window_days', 'risk_monitoring_enabled', 'risk_orders_per_hour_threshold',
  'risk_order_total_threshold_minor', 'risk_refund_requests_24h_threshold',
  'questions_enabled', 'product_alerts_enabled', 'wishlists_enabled',
  'saved_carts_enabled', 'abuse_reports_enabled', 'saved_carts_per_customer',
  'wishlist_items_per_customer', 'product_alerts_per_customer',
  'questions_per_customer_daily', 'abuse_reports_per_customer_daily',
  'bank_transfer_enabled', 'bank_transfer_instructions', 'payment_webhooks_enabled',
  'shipment_webhooks_enabled', 'notifications_enabled', 'email_notifications_enabled',
  'sms_notifications_enabled',
]);

const BOOLEAN_SETTING_KEYS = new Set([
  'currency_show_decimals', 'delivery_slots_enabled', 'accepting_orders', 'platform_maintenance_enabled', 'customer_registration_enabled',
  'seller_registration_enabled', 'announcement_enabled', 'cod_enabled',
  'guest_checkout_enabled', 'stock_tracking_enabled', 'automatic_backups_enabled',
  'refunds_enabled', 'shipment_tracking_enabled', 'reviews_enabled', 'review_auto_publish',
  'support_enabled', 'disputes_enabled', 'risk_monitoring_enabled', 'questions_enabled', 'product_alerts_enabled', 'wishlists_enabled', 'saved_carts_enabled', 'abuse_reports_enabled', 'bank_transfer_enabled',
  'payment_webhooks_enabled', 'shipment_webhooks_enabled', 'notifications_enabled',
  'email_notifications_enabled', 'sms_notifications_enabled',
]);

const NUMERIC_SETTING_RULES: Record<string, {min: number; max: number; integer?: boolean}> = {
  tax_rate: {min: 0, max: 100},
  free_delivery_global_min: {min: 0, max: 10000000},
  low_stock_threshold: {min: 0, max: 1000000, integer: true},
  default_seller_commission_rate: {min: 0, max: 100},
  default_seller_handling_fee: {min: 0, max: 500000},
  default_seller_min_order_amount: {min: 0, max: 5000000},
  order_minimum_subtotal: {min: 0, max: 5000000},
  order_maximum_total: {min: 1, max: 10000000},
  max_distinct_items_per_order: {min: 1, max: 100, integer: true},
  max_quantity_per_item: {min: 1, max: 999, integer: true},
  backup_interval_hours: {min: 1, max: 168, integer: true},
  backup_retention_count: {min: 1, max: 90, integer: true},
  refund_window_days: {min: 1, max: 365, integer: true},
  refund_max_requests_per_order: {min: 1, max: 20, integer: true},
  support_max_open_tickets: {min: 1, max: 30, integer: true},
  dispute_window_days: {min: 1, max: 180, integer: true},
  risk_orders_per_hour_threshold: {min: 2, max: 100, integer: true},
  risk_order_total_threshold_minor: {min: 1, max: Number.MAX_SAFE_INTEGER, integer: true},
  risk_refund_requests_24h_threshold: {min: 2, max: 100, integer: true},
  saved_carts_per_customer: {min: 1, max: 50, integer: true},
  wishlist_items_per_customer: {min: 1, max: 1000, integer: true},
  product_alerts_per_customer: {min: 1, max: 200, integer: true},
  questions_per_customer_daily: {min: 1, max: 50, integer: true},
  abuse_reports_per_customer_daily: {min: 1, max: 100, integer: true},
};

const MAX_SETTING_LENGTHS: Record<string, number> = {
  store_name: 120, store_tagline: 240, logo_url: 500, favicon_url: 500,
  contact_phone: 40, contact_email: 254, contact_address: 500,
  currency_symbol: 8, currency_code: 3, currency_position: 8,
  opening_hours: 300, closed_message: 500, platform_maintenance_message: 500, footer_text: 2000,
  seo_title: 180, seo_description: 500, order_prefix: 8,
  default_seller_handling_fee_label: 80, default_seller_service_scope: 16,
  announcement_text: 500, theme_config: 10000, terms_content: 15000,
  privacy_content: 15000,
};

export async function updateAdminSettings(req: Request, res: Response): Promise<void> {
  const body = z
    .record(z.string().regex(/^[a-z][a-z0-9_]{0,63}$/), z.string().max(15000))
    .refine((value) => Object.keys(value).length > 0, 'At least one setting is required.')
    .refine((value) => Object.keys(value).length <= 100, 'A maximum of 100 settings can be updated per request.')
    .parse(req.body);

  const unknownKeys = Object.keys(body).filter((key) => !ADMIN_SETTING_KEYS.has(key));
  if (unknownKeys.length) {
    throw new HttpError(`Unsupported setting key(s): ${unknownKeys.join(', ')}.`, 400);
  }
  if (Object.keys(body).some((key) => OWNER_ONLY_SETTING_KEYS.has(key)) && req.adminUser?.role !== 'admin') {
    throw new HttpError('Only the primary administrator can change platform availability, registration, financial integrations, notifications, backup, refund, shipment, review, support, dispute and risk policies.', 403);
  }

  for (const [key, value] of Object.entries(body)) {
    if (BOOLEAN_SETTING_KEYS.has(key) && !['true', 'false'].includes(value)) {
      throw new HttpError(`${key} must be true or false.`, 400);
    }
    const rule = NUMERIC_SETTING_RULES[key];
    if (rule) {
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < rule.min || parsed > rule.max || (rule.integer && !Number.isInteger(parsed))) {
        throw new HttpError(`Invalid value for ${key}.`, 400);
      }
    }
    const maxLength = MAX_SETTING_LENGTHS[key];
    if (maxLength && value.length > maxLength) {
      throw new HttpError(`${key} must be ${maxLength} characters or fewer.`, 400);
    }
  }

  if (body.currency_code !== undefined && !/^[A-Z]{3}$/.test(body.currency_code)) {
    throw new HttpError('currency_code must be a three-letter uppercase code.', 400);
  }
  if (body.currency_position !== undefined && !['before', 'after'].includes(body.currency_position)) {
    throw new HttpError('currency_position must be before or after.', 400);
  }
  if (body.default_seller_service_scope !== undefined && !['local', 'national', 'regional', 'global'].includes(body.default_seller_service_scope)) {
    throw new HttpError('Invalid default_seller_service_scope.', 400);
  }
  if (body.order_prefix !== undefined && !/^[A-Z0-9]{1,8}$/.test(body.order_prefix)) {
    throw new HttpError('order_prefix must contain 1–8 letters or numbers.', 400);
  }
  if (body.theme_config !== undefined) {
    try {
      const value = JSON.parse(body.theme_config);
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid');
    } catch {
      throw new HttpError('theme_config must contain a valid JSON object.', 400);
    }
  }
  if (body.order_minimum_subtotal !== undefined && body.order_maximum_total !== undefined && Number(body.order_minimum_subtotal) > Number(body.order_maximum_total)) {
    throw new HttpError('Minimum order subtotal cannot exceed maximum order total.', 400);
  }

  const changedKeys = await platformSettingsRepository.updateMany(body, {
    id: req.adminUser?.id ?? null,
    name: req.adminUser?.name ?? 'System',
  });
  res.json({ok: true, changedKeys});
}

// --- SQLITE BACKUPS ---
export function listAdminBackups(_req: Request, res: Response): void {
  res.json({items: listBackups()});
}

export async function createAdminBackupNow(
  req: Request,
  res: Response
): Promise<void> {
  const entry = await createDatabaseBackup();
  logAdminAction(
    req.adminUser,
    'CREATE_BACKUP',
    'backup',
    entry.filename,
    `Created database backup (${entry.filename})`
  );
  res.status(201).json({backup: entry});
}

export function downloadAdminBackup(req: Request, res: Response): void {
  const filename = String(req.params.filename || '').trim();
  const safePath = resolveBackupFilePath(filename);
  if (!safePath) {
    throw new HttpError('Backup file not found.', 404);
  }
  res.download(safePath, filename);
}

// --- ACTIVITY LOGS ---
export function listAdminLogs(req: Request, res: Response): void {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const offset = (page - 1) * limit;

  const total = (
    db.prepare('SELECT COUNT(*) as c FROM admin_logs').get() as {c: number}
  ).c;
  const items = db
    .prepare(
      'SELECT * FROM admin_logs ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?'
    )
    .all(limit, offset);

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


export function getAdminDatabaseHealth(_req: Request, res: Response): void {
  const health = inspectLiveDatabase();
  res.json({health});
}

export function verifyAdminBackup(req: Request, res: Response): void {
  const filename = String(req.params.filename || '').trim();
  const result = verifyDatabaseBackup(filename);
  if (!result) throw new HttpError('Backup file not found.', 404);
  logAdminAction(
    req.adminUser,
    result.valid ? 'VERIFY_BACKUP_SUCCESS' : 'VERIFY_BACKUP_FAILED',
    'backup',
    filename,
    `Backup verification ${result.valid ? 'passed' : 'failed'}; foreign key violations: ${result.foreignKeyViolations}; evidence files checked: ${result.evidenceFiles}; evidence snapshot valid: ${result.evidenceSnapshotValid}; evidence issues: ${result.evidenceProblems.length}.`
  );
  res.json({verification: result});
}
