import type {Request, Response} from 'express';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {parsePositiveIntId} from '../utils/crypto.ts';
import {logAdminAction} from './adminAuthController.ts';
import {identityRepository} from '../repositories/index.ts';

function slugify(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// --- SELLER APPROVALS & ACCOUNTS ---
const sellerFilterSchema = z.object({
  status: z.enum(['all', 'pending', 'approved', 'rejected', 'suspended']).default('all'),
  search: z.string().trim().optional(),
});

export async function listAdminSellers(req: Request, res: Response): Promise<void> {
  const query = sellerFilterSchema.parse(req.query);
  const result = await identityRepository.listAdminSellers(query);
  res.json(result);
}

const reviewSellerSchema = z.object({
  action: z.enum(['approve', 'reject', 'suspend', 'unsuspend']),
  reason: z.string().trim().max(500).optional().default(''),
  commission_rate: z.number().min(0).max(100).optional(),
  is_verified: z.boolean().optional(),
});

export async function reviewSellerApplication(req: Request, res: Response): Promise<void> {
  const sellerId = parsePositiveIntId(req.params.id);
  if (!sellerId) throw new HttpError('Invalid seller ID.', 400);
  const parsed = reviewSellerSchema.parse(req.body);
  const admin = req.adminUser!;
  const result = await identityRepository.reviewSellerAccount({
    id: sellerId,
    action: parsed.action,
    reason: parsed.reason,
    commissionRate: parsed.commission_rate,
    isVerified: parsed.is_verified,
    actor: {id: admin.id, name: admin.name},
    now: new Date().toISOString(),
  });
  if (!result.ok) throw new HttpError('Seller account not found.', 404);
  res.json({ok: true, revokedSessions: result.revokedSessions || 0});
}

// --- SHOPS DIRECTORY & PLATFORM OFFICIAL SHOPS ---
export function listAdminShops(_req: Request, res: Response): void {
  const items = db
    .prepare(
      `SELECT sh.*,
              sel.full_name as seller_name, sel.email as seller_email, sel.status as seller_status,
              (SELECT COUNT(*) FROM categories c WHERE c.shop_id = sh.id) as category_count,
              (SELECT COUNT(*) FROM products p WHERE p.shop_id = sh.id) as product_count,
              (SELECT COUNT(*) FROM shop_service_locations l WHERE l.shop_id = sh.id AND l.is_active = 1) as location_count,
              (SELECT COUNT(*) FROM orders o WHERE o.shop_id = sh.id) as order_count,
              COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE o.shop_id = sh.id AND o.status NOT IN ('cancelled','returned')), 0) as gross_revenue,
              COALESCE((SELECT SUM(o.platform_commission) FROM orders o WHERE o.shop_id = sh.id AND o.status NOT IN ('cancelled','returned')), 0) as commission_earned
       FROM shops sh
       LEFT JOIN sellers sel ON sel.id = sh.seller_id
       ORDER BY sh.is_official DESC, sh.id ASC`
    )
    .all();

  res.json({items});
}

const createOfficialShopSchema = z.object({
  name: z.string().trim().min(2, 'Shop name is required.').max(120),
  tagline: z.string().trim().max(180).default(''),
  description: z.string().trim().max(3000).default(''),
  logo_url: z.string().trim().max(500).default('/logo.png'),
  banner_url: z.string().trim().max(500).default(''),
  country: z.string().trim().min(2).max(80).default('Bangladesh'),
  city: z.string().trim().min(2).max(80).default('Dhaka'),
  address: z.string().trim().max(300).default(''),
  support_email: z.string().trim().max(120).default(''),
  support_phone: z.string().trim().max(30).default(''),
  currency_code: z.string().trim().min(3).max(6).default('BDT'),
  currency_symbol: z.string().trim().min(1).max(6).default('৳'),
  handling_fee: z.number().min(0).max(50000).default(0),
  handling_fee_label: z.string().trim().max(80).default('Packaging & Service Fee'),
  min_order_amount: z.number().min(0).default(0),
  free_delivery_min: z.number().min(0).nullable().optional(),
  service_scope: z.enum(['local', 'national', 'regional', 'global']).default('global'),
  seed_default_locations: z.boolean().default(true),
});

export function createOfficialShop(req: Request, res: Response): void {
  const parsed = createOfficialShopSchema.parse(req.body);
  const admin = req.adminUser!;

  let baseSlug = slugify(parsed.name) || `official-shop-${Date.now()}`;
  let slug = baseSlug;
  let i = 1;
  while (db.prepare('SELECT id FROM shops WHERE slug = ?').get(slug)) {
    slug = `${baseSlug}-${i++}`;
  }

  const newShopId = db.transaction(() => {
    const ins = db
      .prepare(
        `INSERT INTO shops (
          seller_id, owner_admin_id, is_official, is_verified, name, slug, tagline, description,
          logo_url, banner_url, country, city, address, support_email, support_phone,
          currency_code, currency_symbol, commission_rate, handling_fee, handling_fee_label,
          min_order_amount, free_delivery_min, service_scope, status
        ) VALUES (NULL, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'active')`
      )
      .run(
        admin.id,
        parsed.name,
        slug,
        parsed.tagline,
        parsed.description,
        parsed.logo_url || '/logo.png',
        parsed.banner_url,
        parsed.country,
        parsed.city,
        parsed.address,
        parsed.support_email,
        parsed.support_phone,
        parsed.currency_code.toUpperCase(),
        parsed.currency_symbol,
        parsed.handling_fee,
        parsed.handling_fee_label || 'Packaging & Service Fee',
        parsed.min_order_amount,
        parsed.free_delivery_min ?? null,
        parsed.service_scope
      );

    const shopId = Number(ins.lastInsertRowid);

    if (parsed.seed_default_locations) {
      const zones = db
        .prepare('SELECT name, area_code, delivery_charge, min_order_amount, free_delivery_min, sort_order FROM delivery_zones WHERE is_active = 1')
        .all() as any[];
      const insLoc = db.prepare(
        `INSERT INTO shop_service_locations (
          shop_id, country, region_city, area_code, shipping_fee, min_order_amount,
          free_shipping_min, estimated_delivery, is_active, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '1-3 business days', 1, ?)`
      );
      if (zones.length > 0) {
        for (const z of zones) {
          insLoc.run(
            shopId,
            parsed.country,
            z.name,
            z.area_code || '',
            z.delivery_charge,
            z.min_order_amount,
            z.free_delivery_min ?? null,
            z.sort_order ?? 0
          );
        }
      } else {
        insLoc.run(shopId, parsed.country, `${parsed.city} Standard`, 'STD', 80, 0, null, 1);
      }
    }

    return shopId;
  })();

  logAdminAction(
    admin,
    'CREATE_OFFICIAL_SHOP',
    'shop',
    newShopId,
    `Opened Official Platform Shop "${parsed.name}" (${slug})`
  );

  res.status(201).json({id: newShopId, slug});
}

const updateAdminShopSchema = z.object({
  is_verified: z.boolean().optional(),
  commission_rate: z.number().min(0).max(100).optional(),
  status: z.enum(['pending', 'active', 'paused', 'suspended']).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  tagline: z.string().trim().max(180).optional(),
  description: z.string().trim().max(3000).optional(),
  country: z.string().trim().min(2).max(80).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  handling_fee: z.number().min(0).optional(),
  min_order_amount: z.number().min(0).optional(),
  free_delivery_min: z.number().min(0).nullable().optional(),
  service_scope: z.enum(['local', 'national', 'regional', 'global']).optional(),
});

export function updateAdminShop(req: Request, res: Response): void {
  const shopId = parsePositiveIntId(req.params.id);
  if (!shopId) throw new HttpError('Invalid shop ID.', 400);
  const parsed = updateAdminShopSchema.parse(req.body);

  const existing = db.prepare('SELECT * FROM shops WHERE id = ?').get(shopId) as any;
  if (!existing) throw new HttpError('Shop not found.', 404);

  db.prepare(
    `UPDATE shops
     SET is_verified = ?, commission_rate = ?, status = ?, name = ?, tagline = ?,
         description = ?, country = ?, city = ?, handling_fee = ?, min_order_amount = ?,
         free_delivery_min = ?, service_scope = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    parsed.is_verified !== undefined ? (parsed.is_verified ? 1 : 0) : existing.is_verified,
    parsed.commission_rate ?? existing.commission_rate,
    parsed.status ?? existing.status,
    parsed.name ?? existing.name,
    parsed.tagline ?? existing.tagline,
    parsed.description ?? existing.description,
    parsed.country ?? existing.country,
    parsed.city ?? existing.city,
    parsed.handling_fee ?? existing.handling_fee,
    parsed.min_order_amount ?? existing.min_order_amount,
    parsed.free_delivery_min !== undefined ? parsed.free_delivery_min : existing.free_delivery_min,
    parsed.service_scope ?? existing.service_scope,
    shopId
  );

  logAdminAction(
    req.adminUser,
    'UPDATE_SHOP',
    'shop',
    shopId,
    `Updated shop "${parsed.name ?? existing.name}" (status=${parsed.status ?? existing.status}, commission=${parsed.commission_rate ?? existing.commission_rate}%)`
  );
  res.json({ok: true});
}

// --- ADMIN SHOP SERVICE LOCATIONS (for Official Shops or oversight) ---
export function listAdminShopLocations(req: Request, res: Response): void {
  const shopId = parsePositiveIntId(req.params.id);
  if (!shopId) throw new HttpError('Invalid shop ID.', 400);
  const items = db
    .prepare(
      'SELECT * FROM shop_service_locations WHERE shop_id = ? ORDER BY sort_order ASC, id ASC'
    )
    .all(shopId);
  res.json({items});
}

const adminShopLocSchema = z.object({
  country: z.string().trim().min(2).max(80),
  region_city: z.string().trim().min(2).max(120),
  area_code: z.string().trim().max(30).default(''),
  shipping_fee: z.number().min(0),
  min_order_amount: z.number().min(0).default(0),
  free_shipping_min: z.number().min(0).nullable().optional(),
  estimated_delivery: z.string().trim().min(2).max(80).default('1-3 business days'),
  is_active: z.boolean().default(true),
});

export function addAdminShopLocation(req: Request, res: Response): void {
  const shopId = parsePositiveIntId(req.params.id);
  if (!shopId) throw new HttpError('Invalid shop ID.', 400);
  const shop = db.prepare('SELECT id, name FROM shops WHERE id = ?').get(shopId) as any;
  if (!shop) throw new HttpError('Shop not found.', 404);

  const parsed = adminShopLocSchema.parse(req.body);
  const ins = db
    .prepare(
      `INSERT INTO shop_service_locations (
        shop_id, country, region_city, area_code, shipping_fee, min_order_amount,
        free_shipping_min, estimated_delivery, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
      parsed.is_active ? 1 : 0
    );
  logAdminAction(
    req.adminUser,
    'ADD_SHOP_LOCATION',
    'shop_location',
    Number(ins.lastInsertRowid),
    `${shop.name}: ${parsed.country} · ${parsed.region_city}`
  );
  res.status(201).json({id: Number(ins.lastInsertRowid)});
}

export function deleteAdminShopLocation(req: Request, res: Response): void {
  const shopId = parsePositiveIntId(req.params.id);
  const locId = parsePositiveIntId(req.params.locId);
  if (!shopId || !locId) throw new HttpError('Invalid IDs.', 400);
  const del = db
    .prepare('DELETE FROM shop_service_locations WHERE id = ? AND shop_id = ?')
    .run(locId, shopId);
  if (del.changes === 0) throw new HttpError('Location not found.', 404);
  res.json({ok: true});
}
