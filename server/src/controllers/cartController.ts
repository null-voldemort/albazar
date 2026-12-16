import type {Request, Response} from 'express';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {getSettingMap} from '../utils/orderCalc.ts';

function fetchCustomerCart(userId: number) {
  const settings = getSettingMap();
  const stockTracking = settings.stock_tracking_enabled !== 'false';
  const maxOrderQuantity = Math.max(1, Math.min(999, Number(settings.max_quantity_per_item) || 99));
  const rows = db
    .prepare(
      `SELECT ci.product_id, ci.quantity,
              p.shop_id, p.name, p.slug, p.price, p.discount_price, COALESCE(p.extra_fee, 0) as extra_fee,
              p.unit, p.stock_quantity, p.is_active,
              sh.name as shop_name, sh.slug as shop_slug,
              (SELECT image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) as image_url
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       JOIN shops sh ON sh.id = p.shop_id
       LEFT JOIN sellers sel ON sel.id = sh.seller_id
       WHERE ci.user_id = ? AND p.is_active = 1 AND sh.status = 'active'
         AND (sh.is_official = 1 OR (sel.status = 'approved' AND sel.is_blocked = 0))
       ORDER BY ci.id ASC`
    )
    .all(userId) as any[];

  return rows.map((r) => ({
    productId: r.product_id,
    shopId: r.shop_id,
    shopName: r.shop_name || 'Al Bazar Official',
    shopSlug: r.shop_slug || 'al-bazar-official',
    name: r.name,
    slug: r.slug,
    price: r.price,
    discountPrice: r.discount_price,
    extraFee: r.extra_fee || 0,
    unit: r.unit,
    stockQuantity: r.stock_quantity,
    imageUrl: r.image_url || '',
    quantity: Math.min(r.quantity, stockTracking ? Math.max(1, r.stock_quantity) : maxOrderQuantity),
  }));
}

export function getCart(req: Request, res: Response): void {
  const items = fetchCustomerCart(req.customerUser!.id);
  res.json({items});
}

const syncSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        quantity: z.number().int().min(1).max(999),
      })
    )
    .max(100),
});

export function syncCart(req: Request, res: Response): void {
  const parsed = syncSchema.parse(req.body);
  const userId = req.customerUser!.id;
  const settings = getSettingMap();
  const stockTracking = settings.stock_tracking_enabled !== 'false';
  const maxOrderQuantity = Math.max(1, Math.min(999, Number(settings.max_quantity_per_item) || 99));

  const tx = db.transaction(() => {
    for (const item of parsed.items) {
      const prod = db
        .prepare(
          'SELECT id, stock_quantity, is_active FROM products WHERE id = ?'
        )
        .get(item.productId) as
        | {id: number; stock_quantity: number; is_active: number}
        | undefined;
      if (!prod || prod.is_active !== 1 || (stockTracking && prod.stock_quantity <= 0)) continue;

      const existing = db
        .prepare(
          'SELECT quantity FROM cart_items WHERE user_id = ? AND product_id = ?'
        )
        .get(userId, item.productId) as {quantity: number} | undefined;

      const requestedQty = Math.min(maxOrderQuantity, (existing?.quantity || 0) + item.quantity);
      const mergedQty = stockTracking ? Math.min(prod.stock_quantity, requestedQty) : requestedQty;
      if (mergedQty <= 0) continue;

      db.prepare(
        `INSERT INTO cart_items (user_id, product_id, quantity, updated_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(user_id, product_id) DO UPDATE SET
           quantity = excluded.quantity,
           updated_at = datetime('now')`
      ).run(userId, item.productId, mergedQty);
    }
  });
  tx();

  res.json({items: fetchCustomerCart(userId)});
}

const setItemSchema = z.object({
  productId: z.number().int().positive(),
  quantity: z.number().int().min(0).max(999),
});

export function setCartItem(req: Request, res: Response): void {
  const parsed = setItemSchema.parse(req.body);
  const userId = req.customerUser!.id;
  const settings = getSettingMap();
  const stockTracking = settings.stock_tracking_enabled !== 'false';
  const maxOrderQuantity = Math.max(1, Math.min(999, Number(settings.max_quantity_per_item) || 99));

  if (parsed.quantity === 0) {
    db.prepare(
      'DELETE FROM cart_items WHERE user_id = ? AND product_id = ?'
    ).run(userId, parsed.productId);
    res.json({items: fetchCustomerCart(userId)});
    return;
  }

  const prod = db
    .prepare(
      'SELECT id, name, stock_quantity, is_active FROM products WHERE id = ?'
    )
    .get(parsed.productId) as
    | {id: number; name: string; stock_quantity: number; is_active: number}
    | undefined;

  if (!prod || prod.is_active !== 1) {
    throw new HttpError('Product is no longer available.', 404);
  }
  if (stockTracking && prod.stock_quantity <= 0) {
    throw new HttpError(`"${prod.name}" is currently out of stock.`, 400);
  }
  const permittedQuantity = stockTracking ? Math.min(prod.stock_quantity, maxOrderQuantity) : maxOrderQuantity;
  if (parsed.quantity > permittedQuantity) {
    throw new HttpError(`Maximum permitted quantity is ${permittedQuantity} for \"${prod.name}\".`, 400);
  }

  db.prepare(
    `INSERT INTO cart_items (user_id, product_id, quantity, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, product_id) DO UPDATE SET
       quantity = excluded.quantity,
       updated_at = datetime('now')`
  ).run(userId, parsed.productId, parsed.quantity);

  res.json({items: fetchCustomerCart(userId)});
}

export function removeCartItem(req: Request, res: Response): void {
  const productId = Number(req.params.productId);
  if (!Number.isInteger(productId) || productId <= 0) {
    throw new HttpError('Invalid product ID.', 400);
  }
  db.prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?').run(
    req.customerUser!.id,
    productId
  );
  res.json({items: fetchCustomerCart(req.customerUser!.id)});
}

export function clearCart(req: Request, res: Response): void {
  db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(
    req.customerUser!.id
  );
  res.json({items: []});
}
