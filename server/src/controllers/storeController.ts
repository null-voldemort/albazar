import crypto from 'crypto';
import type {Request, Response} from 'express';
import {z} from 'zod';
import {config} from '../config.ts';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {formatServerCurrency, getSettingMap, round2} from '../utils/orderCalc.ts';

const ACTIVE_SHOP_CONDITION = `
  sh.status = 'active'
  AND (sh.is_official = 1 OR (sel.status = 'approved' AND sel.is_blocked = 0))
`;

function recordSiteVisit(req: Request): void {
  try {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const ua = req.get('user-agent') || 'unknown';
    const visitDate = new Date().toISOString().slice(0, 10);
    const rawKey = req.customerUser
      ? `u:${req.customerUser.id}:${visitDate}`
      : `a:${ip}:${ua}:${visitDate}`;
    const visitorHash = crypto
      .createHmac('sha256', config.jwtSecret)
      .update(rawKey)
      .digest('hex')
      .slice(0, 32);

    db.prepare(
      `INSERT INTO site_visits (visit_date, visitor_hash, user_id, hit_count, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, 1, datetime('now'), datetime('now'))
       ON CONFLICT(visit_date, visitor_hash) DO UPDATE SET
         hit_count = site_visits.hit_count + 1,
         user_id = COALESCE(site_visits.user_id, excluded.user_id),
         last_seen_at = datetime('now')`
    ).run(visitDate, visitorHash, req.customerUser?.id ?? null);

    if (req.customerUser) {
      db.prepare("UPDATE users SET last_active_at = datetime('now') WHERE id = ?").run(
        req.customerUser.id
      );
    }
  } catch {
    // Non-blocking telemetry helper
  }
}

const PUBLIC_SETTING_KEYS = [
  'store_name',
  'store_tagline',
  'logo_url',
  'favicon_url',
  'contact_phone',
  'contact_email',
  'contact_address',
  'currency_symbol',
  'currency_code',
  'currency_position',
  'currency_show_decimals',
  'tax_rate',
  'free_delivery_global_min',
  'delivery_slots_enabled',
  'opening_hours',
  'accepting_orders',
  'closed_message',
  'platform_maintenance_enabled',
  'platform_maintenance_message',
  'customer_registration_enabled',
  'footer_text',
  'seo_title',
  'seo_description',
  'announcement_text',
  'announcement_enabled',
  'seller_registration_enabled',
  'cod_enabled',
  'bank_transfer_enabled',
  'bank_transfer_instructions',
  'guest_checkout_enabled',
  'stock_tracking_enabled',
  'refunds_enabled',
  'refund_window_days',
  'shipment_tracking_enabled',
  'reviews_enabled',
  'questions_enabled',
  'product_alerts_enabled',
  'wishlists_enabled',
  'saved_carts_enabled',
  'abuse_reports_enabled',
  'support_enabled',
  'disputes_enabled',
  'order_minimum_subtotal',
  'order_maximum_total',
  'max_distinct_items_per_order',
  'max_quantity_per_item',
  'theme_config',
  'terms_content',
  'privacy_content',
];

function attachProductImages(products: any[]): any[] {
  if (products.length === 0) return [];
  const ids = products.map((p) => p.id);
  const placeholders = ids.map(() => '?').join(',');
  const imgs = db
    .prepare(
      `SELECT id, product_id, image_url, sort_order, is_primary
       FROM product_images
       WHERE product_id IN (${placeholders})
       ORDER BY is_primary DESC, sort_order ASC, id ASC`
    )
    .all(...ids) as Array<{
    id: number;
    product_id: number;
    image_url: string;
    sort_order: number;
    is_primary: number;
  }>;

  const byProduct = new Map<number, typeof imgs>();
  for (const img of imgs) {
    const list = byProduct.get(img.product_id) || [];
    list.push(img);
    byProduct.set(img.product_id, list);
  }

  return products.map((p) => {
    const productImages = byProduct.get(p.id) || [];
    return {
      ...p,
      images: productImages,
      primary_image: productImages[0]?.image_url || '',
    };
  });
}

export function getBootstrap(req: Request, res: Response): void {
  recordSiteVisit(req);
  const allSettings = getSettingMap();
  const publicSettings: Record<string, string> = {};
  for (const key of PUBLIC_SETTING_KEYS) {
    publicSettings[key] = allSettings[key] ?? '';
  }

  const shops = db
    .prepare(
      `SELECT sh.id, sh.name, sh.slug, sh.tagline, sh.logo_url, sh.banner_url,
              sh.country, sh.city, sh.is_official, sh.is_verified,
              sh.currency_code, sh.currency_symbol, sh.handling_fee, sh.handling_fee_label,
              sh.min_order_amount, sh.free_delivery_min, sh.service_scope,
              (SELECT COUNT(*) FROM products p WHERE p.shop_id = sh.id AND p.is_active = 1) as product_count,
              (SELECT COUNT(*) FROM shop_service_locations l WHERE l.shop_id = sh.id AND l.is_active = 1) as location_count,
              (SELECT COUNT(*) FROM product_reviews r WHERE r.shop_id=sh.id AND r.status='published') AS review_count,
              (SELECT ROUND(AVG(r.rating),2) FROM product_reviews r WHERE r.shop_id=sh.id AND r.status='published') AS average_rating
       FROM shops sh
       LEFT JOIN sellers sel ON sel.id = sh.seller_id
       WHERE ${ACTIVE_SHOP_CONDITION}
       ORDER BY sh.is_official DESC, sh.is_verified DESC, sh.id ASC`
    )
    .all();

  const categories = db
    .prepare(
      `SELECT c.id, c.shop_id, c.parent_id, c.name, c.slug, c.description, c.image_url, c.sort_order,
              sh.name as shop_name, sh.slug as shop_slug
       FROM categories c
       JOIN shops sh ON sh.id = c.shop_id
       LEFT JOIN sellers sel ON sel.id = sh.seller_id
       WHERE c.is_active = 1 AND ${ACTIVE_SHOP_CONDITION}
       ORDER BY sh.is_official DESC, c.sort_order ASC, c.name ASC`
    )
    .all();

  const deliveryZones = db
    .prepare(
      `SELECT id, name, area_code, delivery_charge, min_order_amount, free_delivery_min
       FROM delivery_zones
       WHERE is_active = 1
       ORDER BY sort_order ASC, name ASC`
    )
    .all();

  const deliverySlots = db
    .prepare(
      `SELECT id, label, start_time, end_time
       FROM delivery_time_slots
       WHERE is_active = 1
       ORDER BY sort_order ASC, id ASC`
    )
    .all();

  const banners = db
    .prepare(
      `SELECT id, title, subtitle, cta_text, cta_link, image_url, section, sort_order
       FROM banners
       WHERE is_active = 1
       ORDER BY sort_order ASC, id ASC`
    )
    .all();

  res.json({
    settings: publicSettings,
    shops,
    categories,
    deliveryZones,
    deliverySlots,
    banners,
  });
}

// --- PUBLIC SHOPS DIRECTORY & SHOP STOREFRONT ---
const shopsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  country: z.string().trim().max(80).optional(),
  official: z.enum(['true', 'false']).optional(),
});

export function listShops(req: Request, res: Response): void {
  const q = shopsQuerySchema.parse(req.query);
  const where: string[] = [ACTIVE_SHOP_CONDITION];
  const params: unknown[] = [];

  if (q.search) {
    const like = `%${q.search}%`;
    where.push('(sh.name LIKE ? OR sh.tagline LIKE ? OR sh.city LIKE ? OR sh.country LIKE ?)');
    params.push(like, like, like, like);
  }
  if (q.country && q.country !== 'all') {
    where.push('LOWER(sh.country) = LOWER(?)');
    params.push(q.country);
  }
  if (q.official === 'true') {
    where.push('sh.is_official = 1');
  }

  const items = db
    .prepare(
      `SELECT sh.id, sh.name, sh.slug, sh.tagline, sh.description, sh.logo_url, sh.banner_url,
              sh.country, sh.city, sh.is_official, sh.is_verified,
              sh.currency_code, sh.currency_symbol, sh.handling_fee, sh.handling_fee_label,
              sh.min_order_amount, sh.free_delivery_min, sh.service_scope, sh.created_at,
              (SELECT COUNT(*) FROM products p WHERE p.shop_id = sh.id AND p.is_active = 1) as product_count,
              (SELECT COUNT(*) FROM categories c WHERE c.shop_id = sh.id AND c.is_active = 1) as category_count,
              (SELECT COUNT(*) FROM shop_service_locations l WHERE l.shop_id = sh.id AND l.is_active = 1) as location_count,
              (SELECT COUNT(*) FROM product_reviews r WHERE r.shop_id=sh.id AND r.status='published') AS review_count,
              (SELECT ROUND(AVG(r.rating),2) FROM product_reviews r WHERE r.shop_id=sh.id AND r.status='published') AS average_rating
       FROM shops sh
       LEFT JOIN sellers sel ON sel.id = sh.seller_id
       WHERE ${where.join(' AND ')}
       ORDER BY sh.is_official DESC, sh.is_verified DESC, product_count DESC, sh.id ASC`
    )
    .all(...params);

  res.json({items});
}

export function getShopBySlug(req: Request, res: Response): void {
  const slug = String(req.params.slug || '').trim();
  const shop = db
    .prepare(
      `SELECT sh.id, sh.name, sh.slug, sh.tagline, sh.description, sh.logo_url, sh.banner_url,
              sh.country, sh.city, sh.address, sh.support_email, sh.support_phone,
              sh.is_official, sh.is_verified, sh.currency_code, sh.currency_symbol,
              sh.handling_fee, sh.handling_fee_label, sh.min_order_amount, sh.free_delivery_min,
              sh.service_scope, sh.created_at,
              (SELECT COUNT(*) FROM product_reviews r WHERE r.shop_id=sh.id AND r.status='published') AS review_count,
              (SELECT ROUND(AVG(r.rating),2) FROM product_reviews r WHERE r.shop_id=sh.id AND r.status='published') AS average_rating
       FROM shops sh
       LEFT JOIN sellers sel ON sel.id = sh.seller_id
       WHERE sh.slug = ? AND ${ACTIVE_SHOP_CONDITION}`
    )
    .get(slug) as any;

  if (!shop) {
    throw new HttpError('Shop not found or currently inactive.', 404);
  }

  const categories = db
    .prepare(
      `SELECT id, shop_id, parent_id, name, slug, description, image_url, sort_order
       FROM categories
       WHERE shop_id = ? AND is_active = 1
       ORDER BY sort_order ASC, name ASC`
    )
    .all(shop.id);

  const locations = db
    .prepare(
      `SELECT id, shop_id, country, region_city, area_code, shipping_fee,
              min_order_amount, free_shipping_min, estimated_delivery
       FROM shop_service_locations
       WHERE shop_id = ? AND is_active = 1
       ORDER BY sort_order ASC, id ASC`
    )
    .all(shop.id);

  const fees = db
    .prepare(
      `SELECT id, name, fee_type, amount
       FROM shop_fees
       WHERE shop_id = ? AND is_active = 1
       ORDER BY id ASC`
    )
    .all(shop.id);

  const categoryFilter = String(req.query.category || '').trim();
  const search = String(req.query.search || '').trim();

  const where: string[] = ['p.shop_id = ?', 'p.is_active = 1'];
  const params: unknown[] = [shop.id];
  if (categoryFilter) {
    where.push('c.slug = ?');
    params.push(categoryFilter);
  }
  if (search) {
    const like = `%${search}%`;
    where.push('(p.name LIKE ? OR p.description LIKE ? OR p.sku LIKE ?)');
    params.push(like, like, like);
  }

  const productsRows = db
    .prepare(
      `SELECT p.*, c.name as category_name, c.slug as category_slug,
              sh.name as shop_name, sh.slug as shop_slug,
              sh.is_official as shop_is_official, sh.is_verified as shop_is_verified
       FROM products p
       JOIN shops sh ON sh.id = p.shop_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${where.join(' AND ')}
       ORDER BY p.is_featured DESC, p.sales_count DESC, p.id DESC`
    )
    .all(...params);

  res.json({
    shop,
    categories,
    locations,
    fees,
    products: attachProductImages(productsRows),
  });
}

export function getShopLocationsForCart(req: Request, res: Response): void {
  const raw = String(req.query.shopIds || '').trim();
  const ids = Array.from(
    new Set(
      raw
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  ).slice(0, 30);

  if (ids.length === 0) {
    res.json({shops: []});
    return;
  }

  const placeholders = ids.map(() => '?').join(',');
  const shops = db
    .prepare(
      `SELECT sh.id, sh.name, sh.slug, sh.is_official, sh.is_verified,
              sh.country, sh.city, sh.handling_fee, sh.handling_fee_label,
              sh.min_order_amount, sh.free_delivery_min, sh.service_scope
       FROM shops sh
       LEFT JOIN sellers sel ON sel.id = sh.seller_id
       WHERE sh.id IN (${placeholders}) AND ${ACTIVE_SHOP_CONDITION}`
    )
    .all(...ids) as any[];

  const locStmt = db.prepare(
    `SELECT id, shop_id, country, region_city, area_code, shipping_fee,
            min_order_amount, free_shipping_min, estimated_delivery
     FROM shop_service_locations
     WHERE shop_id = ? AND is_active = 1
     ORDER BY sort_order ASC, id ASC`
  );
  const feeStmt = db.prepare(
    'SELECT id, name, fee_type, amount FROM shop_fees WHERE shop_id = ? AND is_active = 1 ORDER BY id ASC'
  );

  res.json({
    shops: shops.map((s) => ({
      ...s,
      locations: locStmt.all(s.id),
      fees: feeStmt.all(s.id),
    })),
  });
}

// --- PRODUCTS LISTING & SEARCH ---
const listQuerySchema = z.object({
  category: z.string().trim().optional(),
  shop: z.string().trim().optional(),
  shopId: z.coerce.number().int().positive().optional(),
  search: z.string().trim().max(120).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  inStock: z.enum(['true', 'false']).optional(),
  featured: z.enum(['true', 'false']).optional(),
  offers: z.enum(['true', 'false']).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'popular']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(12),
});

export function listProducts(req: Request, res: Response): void {
  const q = listQuerySchema.parse(req.query);
  const where: string[] = ['p.is_active = 1', `(${ACTIVE_SHOP_CONDITION})`];
  const params: unknown[] = [];

  if (q.shop) {
    where.push('sh.slug = ?');
    params.push(q.shop);
  }
  if (q.shopId) {
    where.push('sh.id = ?');
    params.push(q.shopId);
  }

  if (q.category) {
    const cat = db
      .prepare('SELECT id FROM categories WHERE slug = ? AND is_active = 1')
      .get(q.category) as {id: number} | undefined;
    if (cat) {
      const subIds = (
        db
          .prepare('SELECT id FROM categories WHERE parent_id = ? AND is_active = 1')
          .all(cat.id) as Array<{id: number}>
      ).map((c) => c.id);
      const allIds = [cat.id, ...subIds];
      where.push(`p.category_id IN (${allIds.map(() => '?').join(',')})`);
      params.push(...allIds);
    } else {
      where.push('1 = 0');
    }
  }

  if (q.search) {
    const like = `%${q.search}%`;
    where.push('(p.name LIKE ? OR p.description LIKE ? OR p.sku LIKE ? OR sh.name LIKE ?)');
    params.push(like, like, like, like);
  }

  if (q.minPrice !== undefined) {
    where.push('COALESCE(p.discount_price, p.price) >= ?');
    params.push(q.minPrice);
  }
  if (q.maxPrice !== undefined) {
    where.push('COALESCE(p.discount_price, p.price) <= ?');
    params.push(q.maxPrice);
  }
  if (q.inStock === 'true') {
    where.push('p.stock_quantity > 0');
  }
  if (q.featured === 'true') {
    where.push('p.is_featured = 1');
  }
  if (q.offers === 'true') {
    where.push('p.discount_price IS NOT NULL AND p.discount_price < p.price');
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;

  let orderSql = 'ORDER BY p.created_at DESC, p.id DESC';
  if (q.sort === 'price_asc') {
    orderSql = 'ORDER BY COALESCE(p.discount_price, p.price) ASC';
  } else if (q.sort === 'price_desc') {
    orderSql = 'ORDER BY COALESCE(p.discount_price, p.price) DESC';
  } else if (q.sort === 'popular') {
    orderSql = 'ORDER BY p.sales_count DESC, p.id DESC';
  }

  const totalRow = db
    .prepare(
      `SELECT COUNT(*) as total
       FROM products p
       JOIN shops sh ON sh.id = p.shop_id
       LEFT JOIN sellers sel ON sel.id = sh.seller_id
       ${whereSql}`
    )
    .get(...params) as {total: number};

  const offset = (q.page - 1) * q.limit;
  const rows = db
    .prepare(
      `SELECT p.*, c.name as category_name, c.slug as category_slug,
              sh.name as shop_name, sh.slug as shop_slug,
              sh.is_official as shop_is_official, sh.is_verified as shop_is_verified
       FROM products p
       JOIN shops sh ON sh.id = p.shop_id
       LEFT JOIN sellers sel ON sel.id = sh.seller_id
       LEFT JOIN categories c ON c.id = p.category_id
       ${whereSql}
       ${orderSql}
       LIMIT ? OFFSET ?`
    )
    .all(...params, q.limit, offset);

  res.json({
    items: attachProductImages(rows),
    pagination: {
      page: q.page,
      limit: q.limit,
      total: totalRow.total,
      totalPages: Math.max(1, Math.ceil(totalRow.total / q.limit)),
    },
  });
}

export function searchSuggestions(req: Request, res: Response): void {
  const term = String(req.query.q || '').trim();
  if (term.length < 2) {
    res.json({suggestions: []});
    return;
  }
  const like = `%${term}%`;
  const rows = db
    .prepare(
      `SELECT p.id, p.shop_id, p.name, p.slug, p.price, p.discount_price, p.extra_fee, p.unit, p.stock_quantity,
              c.name as category_name,
              sh.name as shop_name, sh.slug as shop_slug
       FROM products p
       JOIN shops sh ON sh.id = p.shop_id
       LEFT JOIN sellers sel ON sel.id = sh.seller_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.is_active = 1 AND ${ACTIVE_SHOP_CONDITION}
         AND (p.name LIKE ? OR c.name LIKE ? OR sh.name LIKE ?)
       ORDER BY p.sales_count DESC
       LIMIT 8`
    )
    .all(like, like, like);

  res.json({suggestions: attachProductImages(rows)});
}

export function getProductDetail(req: Request, res: Response): void {
  const slug = String(req.params.slug || '').trim();
  const row = db
    .prepare(
      `SELECT p.*, c.name as category_name, c.slug as category_slug,
              sh.name as shop_name, sh.slug as shop_slug,
              sh.is_official as shop_is_official, sh.is_verified as shop_is_verified,
              sh.country as shop_country, sh.city as shop_city,
              sh.handling_fee as shop_handling_fee, sh.handling_fee_label as shop_handling_fee_label,
              (SELECT COUNT(*) FROM product_reviews r WHERE r.shop_id=sh.id AND r.status='published') AS shop_review_count,
              (SELECT ROUND(AVG(r.rating),2) FROM product_reviews r WHERE r.shop_id=sh.id AND r.status='published') AS shop_average_rating
       FROM products p
       JOIN shops sh ON sh.id = p.shop_id
       LEFT JOIN sellers sel ON sel.id = sh.seller_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.slug = ? AND p.is_active = 1 AND ${ACTIVE_SHOP_CONDITION}`
    )
    .get(slug) as any;

  if (!row) {
    throw new HttpError('Product not found.', 404);
  }

  const [product] = attachProductImages([row]);
  const shopLocations = db
    .prepare(
      `SELECT id, country, region_city, shipping_fee, min_order_amount, free_shipping_min, estimated_delivery
       FROM shop_service_locations
       WHERE shop_id = ? AND is_active = 1
       ORDER BY sort_order ASC, id ASC`
    )
    .all(row.shop_id);

  const reviewSummary = db.prepare(
    `SELECT COUNT(*) AS count, ROUND(AVG(rating), 2) AS average_rating
     FROM product_reviews WHERE product_id = ? AND status = 'published'`
  ).get(row.id) as {count: number; average_rating: number | null};
  const reviews = db.prepare(
    `SELECT r.id, r.rating, r.title, r.review_text, r.created_at,
            CASE WHEN trim(u.name) = '' THEN 'Verified customer' ELSE substr(trim(u.name), 1, 1) || '***' END AS customer_name, r.seller_response, r.seller_responded_at
     FROM product_reviews r JOIN users u ON u.id = r.user_id
     WHERE r.product_id = ? AND r.status = 'published'
     ORDER BY r.created_at DESC, r.id DESC LIMIT 10`
  ).all(row.id);

  const questions = db.prepare(
    `SELECT q.id,q.question_text,q.answer_text,q.created_at,q.answered_at,
      CASE WHEN trim(u.name)='' THEN 'Customer' ELSE substr(trim(u.name),1,1) || '***' END AS customer_name
     FROM product_questions q JOIN users u ON u.id=q.user_id
     WHERE q.product_id=? AND q.status='published'
     ORDER BY q.created_at DESC,q.id DESC LIMIT 20`
  ).all(row.id);

  // "More in <category>": only products from the SAME category as this product.
  // (Previously this also pulled in anything from the same shop, so a shop selling
  // electronics, groceries and fashion showed all of them under one category heading.)
  // A product with no category has nothing to be "related" to, so it gets no list.
  const relatedRows = row.category_id == null
    ? []
    : db
        .prepare(
          `SELECT p.*, c.name as category_name, c.slug as category_slug,
                  sh.name as shop_name, sh.slug as shop_slug,
                  sh.is_official as shop_is_official, sh.is_verified as shop_is_verified
           FROM products p
           JOIN shops sh ON sh.id = p.shop_id
           LEFT JOIN sellers sel ON sel.id = sh.seller_id
           LEFT JOIN categories c ON c.id = p.category_id
           WHERE p.is_active = 1 AND ${ACTIVE_SHOP_CONDITION} AND p.id != ? AND p.category_id = ?
           ORDER BY CASE WHEN p.shop_id = ? THEN 0 ELSE 1 END, p.sales_count DESC, p.id DESC
           LIMIT 4`
        )
        .all(row.id, row.category_id, row.shop_id);

  res.json({
    product,
    shopLocations,
    reviewSummary,
    reviews,
    questions,
    related: attachProductImages(relatedRows),
  });
}

const couponValidateSchema = z.object({
  code: z.string().trim().min(1, 'Please enter a coupon code.'),
  subtotal: z.number().min(0),
});

export function validateCoupon(req: Request, res: Response): void {
  const parsed = couponValidateSchema.parse(req.body);
  const code = parsed.code.toUpperCase();
  const coupon = db
    .prepare('SELECT * FROM coupons WHERE UPPER(code) = ?')
    .get(code) as any;

  if (!coupon || coupon.is_active !== 1) {
    throw new HttpError('Coupon code is invalid or inactive.', 400);
  }
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
    throw new HttpError('This coupon has expired.', 400);
  }
  if (coupon.usage_limit !== null && coupon.used_count >= coupon.usage_limit) {
    throw new HttpError('This coupon has reached its usage limit.', 400);
  }
  if (parsed.subtotal < coupon.min_order_amount) {
    const settings = getSettingMap();
    throw new HttpError(
      `Minimum order of ${formatServerCurrency(coupon.min_order_amount, settings)} required for ${coupon.code}.`,
      400
    );
  }

  let discount =
    coupon.discount_type === 'percentage'
      ? round2((parsed.subtotal * coupon.discount_value) / 100)
      : round2(coupon.discount_value);

  if (
    coupon.discount_type === 'percentage' &&
    coupon.max_discount !== null &&
    discount > coupon.max_discount
  ) {
    discount = round2(coupon.max_discount);
  }
  discount = Math.min(discount, parsed.subtotal);

  res.json({
    code: coupon.code,
    discountType: coupon.discount_type,
    discountValue: coupon.discount_value,
    discountAmount: discount,
  });
}
