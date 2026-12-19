import type {Request, Response} from 'express';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {parsePositiveIntId} from '../utils/crypto.ts';
import {logAdminAction} from './adminAuthController.ts';

// ---------------------------------------------------------------------------
// Offer broadcasts: full-screen poster popups shown to storefront visitors.
// Admins create them on behalf of any store (free for now; a fee/billing layer
// can be added later using shop_id + the impressions/clicks counters).
// ---------------------------------------------------------------------------

const TARGET_TYPES = ['shop', 'product', 'category', 'offers', 'custom'] as const;
const FREQUENCIES = ['every_load', 'once_per_session', 'once_per_day'] as const;

/** Accept same-site paths ("/shop/x") or absolute https URLs; reject everything else. */
export function normalizeCustomUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.length > 500 || /[\u0000-\u001f\u007f\\\s]/.test(value)) return null;
  if (value.startsWith('/')) return value.startsWith('//') ? null : value;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Accept uploaded images ("/uploads/...") or absolute https image URLs. */
function isValidImageUrl(value: string): boolean {
  if (value.startsWith('/uploads/')) return !value.includes('..') && !/[\u0000-\u001f\\\s]/.test(value);
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** ISO string from the admin form -> SQLite "YYYY-MM-DD HH:MM:SS" in UTC. */
function toSqlUtc(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new HttpError('Invalid start or end date.', 400);
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

const optionalId = z.number().int().positive().nullable().optional();

const broadcastSchema = z
  .object({
    title: z.string().trim().min(2, 'Title must be at least 2 characters.').max(120),
    image_url: z.string().trim().min(1, 'Please upload a poster image.').max(500),
    target_type: z.enum(TARGET_TYPES),
    shop_id: optionalId,
    product_id: optionalId,
    category_id: optionalId,
    custom_url: z.string().trim().max(500).default(''),
    start_at: z.string().trim().nullable().optional(),
    end_at: z.string().trim().nullable().optional(),
    frequency: z.enum(FREQUENCIES).default('every_load'),
    priority: z.number().int().min(0).max(100).default(0),
    is_active: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (!isValidImageUrl(v.image_url)) {
      ctx.addIssue({code: 'custom', path: ['image_url'], message: 'Poster image must be an uploaded image or an https URL.'});
    }
    if (v.target_type === 'shop' && !v.shop_id) {
      ctx.addIssue({code: 'custom', path: ['shop_id'], message: 'Please choose a store.'});
    }
    if (v.target_type === 'product' && !v.product_id) {
      ctx.addIssue({code: 'custom', path: ['product_id'], message: 'Please choose a product.'});
    }
    if (v.target_type === 'category' && !v.category_id) {
      ctx.addIssue({code: 'custom', path: ['category_id'], message: 'Please choose a category.'});
    }
    if (v.target_type === 'custom' && !normalizeCustomUrl(v.custom_url)) {
      ctx.addIssue({
        code: 'custom',
        path: ['custom_url'],
        message: 'Link must start with "/" (a page on this site) or be a full https:// address.',
      });
    }
    if (v.start_at && v.end_at && new Date(v.end_at).getTime() <= new Date(v.start_at).getTime()) {
      ctx.addIssue({code: 'custom', path: ['end_at'], message: 'End time must be after the start time.'});
    }
  });

type BroadcastRow = {
  id: number;
  title: string;
  image_url: string;
  target_type: (typeof TARGET_TYPES)[number];
  shop_id: number | null;
  product_id: number | null;
  category_id: number | null;
  custom_url: string;
  start_at: string | null;
  end_at: string | null;
  frequency: (typeof FREQUENCIES)[number];
  priority: number;
  is_active: number;
  impressions: number;
  clicks: number;
  created_at: string;
  updated_at: string;
  shop_name: string | null;
  shop_slug: string | null;
  shop_status: string | null;
  product_name: string | null;
  product_slug: string | null;
  product_active: number | null;
  category_name: string | null;
  category_slug: string | null;
};

const SELECT_BROADCASTS = `
  SELECT b.*, s.name AS shop_name, s.slug AS shop_slug, s.status AS shop_status,
         p.name AS product_name, p.slug AS product_slug, p.is_active AS product_active,
         c.name AS category_name, c.slug AS category_slug
  FROM broadcast_offers b
  LEFT JOIN shops s ON s.id = b.shop_id
  LEFT JOIN products p ON p.id = b.product_id
  LEFT JOIN categories c ON c.id = b.category_id`;

/** Resolve the click-through destination, or null when the target no longer exists / is not live. */
function resolveLink(row: BroadcastRow): string | null {
  switch (row.target_type) {
    case 'shop':
      return row.shop_slug && row.shop_status === 'active' ? `/shop/${encodeURIComponent(row.shop_slug)}` : null;
    case 'product':
      return row.product_slug && row.product_active ? `/product/${encodeURIComponent(row.product_slug)}` : null;
    case 'category':
      return row.category_slug ? `/shop?category=${encodeURIComponent(row.category_slug)}` : null;
    case 'offers':
      return '/shop?offers=true';
    case 'custom':
      return normalizeCustomUrl(row.custom_url);
    default:
      return null;
  }
}

function broadcastStatus(row: BroadcastRow, nowSql: string): 'live' | 'scheduled' | 'expired' | 'paused' {
  if (!row.is_active) return 'paused';
  if (row.start_at && row.start_at > nowSql) return 'scheduled';
  if (row.end_at && row.end_at <= nowSql) return 'expired';
  return 'live';
}

function nowSqlUtc(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

/** Validate that referenced records exist and derive the owning shop where possible. */
function resolveTargets(parsed: z.infer<typeof broadcastSchema>): {
  shopId: number | null;
  productId: number | null;
  categoryId: number | null;
  customUrl: string;
} {
  let shopId = parsed.shop_id ?? null;
  let productId: number | null = null;
  let categoryId: number | null = null;
  let customUrl = '';

  if (shopId && !db.prepare('SELECT 1 FROM shops WHERE id = ?').get(shopId)) {
    throw new HttpError('The selected store no longer exists.', 400);
  }
  if (parsed.target_type === 'product') {
    const product = db.prepare('SELECT id, shop_id FROM products WHERE id = ?').get(parsed.product_id) as
      | {id: number; shop_id: number | null}
      | undefined;
    if (!product) throw new HttpError('The selected product no longer exists.', 400);
    productId = product.id;
    shopId = product.shop_id ?? shopId;
  } else if (parsed.target_type === 'category') {
    if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(parsed.category_id)) {
      throw new HttpError('The selected category no longer exists.', 400);
    }
    categoryId = parsed.category_id ?? null;
  } else if (parsed.target_type === 'custom') {
    customUrl = normalizeCustomUrl(parsed.custom_url) ?? '';
  }
  return {shopId, productId, categoryId, customUrl};
}

// ----------------------------- Admin ---------------------------------------

export function listAdminBroadcasts(_req: Request, res: Response): void {
  const rows = db.prepare(`${SELECT_BROADCASTS} ORDER BY b.is_active DESC, b.priority DESC, b.id DESC`).all() as BroadcastRow[];
  const now = nowSqlUtc();
  const items = rows.map((row) => ({
    ...row,
    status: broadcastStatus(row, now),
    link: resolveLink(row),
    ctr: row.impressions > 0 ? Math.round((row.clicks / row.impressions) * 1000) / 10 : 0,
  }));
  res.json({items});
}

export function searchBroadcastTargets(req: Request, res: Response): void {
  const type = String(req.query.type || '');
  const q = String(req.query.q || '').trim().slice(0, 80);
  const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  let items: unknown[] = [];
  if (type === 'shop') {
    items = db
      .prepare(`SELECT id, name AS label, slug FROM shops WHERE status = 'active' AND name LIKE ? ESCAPE '\\' ORDER BY is_official DESC, name ASC LIMIT 30`)
      .all(like);
  } else if (type === 'product') {
    items = db
      .prepare(
        `SELECT p.id, p.name AS label, p.slug, s.name AS shop_name
         FROM products p LEFT JOIN shops s ON s.id = p.shop_id
         WHERE p.is_active = 1 AND (p.name LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\')
         ORDER BY p.name ASC LIMIT 30`
      )
      .all(like, like);
  } else if (type === 'category') {
    items = db
      .prepare(`SELECT id, name AS label, slug FROM categories WHERE name LIKE ? ESCAPE '\\' ORDER BY name ASC LIMIT 50`)
      .all(like);
  } else {
    throw new HttpError('Unknown target type.', 400);
  }
  res.json({items});
}

export function createBroadcast(req: Request, res: Response): void {
  const parsed = broadcastSchema.parse(req.body);
  const t = resolveTargets(parsed);
  const ins = db
    .prepare(
      `INSERT INTO broadcast_offers
        (title, image_url, target_type, shop_id, product_id, category_id, custom_url,
         start_at, end_at, frequency, priority, is_active, created_by_admin_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      parsed.title,
      parsed.image_url,
      parsed.target_type,
      t.shopId,
      t.productId,
      t.categoryId,
      t.customUrl,
      toSqlUtc(parsed.start_at),
      toSqlUtc(parsed.end_at),
      parsed.frequency,
      parsed.priority,
      parsed.is_active ? 1 : 0,
      req.adminUser?.id ?? null
    );
  const id = Number(ins.lastInsertRowid);
  logAdminAction(req.adminUser, 'CREATE_BROADCAST', 'broadcast_offer', id, parsed.title);
  res.status(201).json({id});
}

export function updateBroadcast(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid broadcast ID.', 400);
  const parsed = broadcastSchema.parse(req.body);
  const t = resolveTargets(parsed);
  const upd = db
    .prepare(
      `UPDATE broadcast_offers
       SET title = ?, image_url = ?, target_type = ?, shop_id = ?, product_id = ?, category_id = ?,
           custom_url = ?, start_at = ?, end_at = ?, frequency = ?, priority = ?, is_active = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    )
    .run(
      parsed.title,
      parsed.image_url,
      parsed.target_type,
      t.shopId,
      t.productId,
      t.categoryId,
      t.customUrl,
      toSqlUtc(parsed.start_at),
      toSqlUtc(parsed.end_at),
      parsed.frequency,
      parsed.priority,
      parsed.is_active ? 1 : 0,
      id
    );
  if (upd.changes === 0) throw new HttpError('Broadcast not found.', 404);
  logAdminAction(req.adminUser, 'UPDATE_BROADCAST', 'broadcast_offer', id, parsed.title);
  res.json({ok: true});
}

export function setBroadcastActive(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid broadcast ID.', 400);
  const body = z.object({is_active: z.boolean()}).parse(req.body);
  const upd = db
    .prepare(`UPDATE broadcast_offers SET is_active = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(body.is_active ? 1 : 0, id);
  if (upd.changes === 0) throw new HttpError('Broadcast not found.', 404);
  logAdminAction(req.adminUser, body.is_active ? 'RESUME_BROADCAST' : 'PAUSE_BROADCAST', 'broadcast_offer', id, `#${id}`);
  res.json({ok: true});
}

export function deleteBroadcast(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid broadcast ID.', 400);
  const del = db.prepare('DELETE FROM broadcast_offers WHERE id = ?').run(id);
  if (del.changes === 0) throw new HttpError('Broadcast not found.', 404);
  logAdminAction(req.adminUser, 'DELETE_BROADCAST', 'broadcast_offer', id, `Deleted #${id}`);
  res.json({ok: true});
}

// ----------------------------- Storefront ----------------------------------

const MAX_PUBLIC_BROADCASTS = 5;

export function listActiveBroadcasts(_req: Request, res: Response): void {
  const rows = db
    .prepare(
      `${SELECT_BROADCASTS}
       WHERE b.is_active = 1
         AND (b.start_at IS NULL OR b.start_at <= datetime('now'))
         AND (b.end_at IS NULL OR b.end_at > datetime('now'))
       ORDER BY b.priority DESC, b.id DESC
       LIMIT 20`
    )
    .all() as BroadcastRow[];

  const items = rows
    .map((row) => ({row, link: resolveLink(row)}))
    .filter((entry): entry is {row: BroadcastRow; link: string} => entry.link !== null)
    .slice(0, MAX_PUBLIC_BROADCASTS)
    .map(({row, link}) => ({
      id: row.id,
      title: row.title,
      image_url: row.image_url,
      frequency: row.frequency,
      link,
      external: /^https:\/\//i.test(link),
    }));

  res.setHeader('Cache-Control', 'no-store');
  res.json({items});
}

function recordBroadcastEvent(column: 'impressions' | 'clicks') {
  const stmt = `UPDATE broadcast_offers SET ${column} = ${column} + 1 WHERE id = ? AND is_active = 1`;
  return (req: Request, res: Response): void => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) throw new HttpError('Invalid broadcast ID.', 400);
    db.prepare(stmt).run(id);
    res.status(204).end();
  };
}

export const recordBroadcastView = recordBroadcastEvent('impressions');
export const recordBroadcastClick = recordBroadcastEvent('clicks');
