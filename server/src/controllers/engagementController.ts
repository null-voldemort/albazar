import type {Request, Response} from 'express';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {parsePositiveIntId} from '../utils/crypto.ts';
import {toMinorUnits} from '../utils/orderCalc.ts';
import {logAdminAction} from './adminAuthController.ts';
import {enqueueJob} from '../services/jobs.ts';

function setting(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key) as {value: string} | undefined;
  return row?.value ?? fallback;
}

function page(req: Request) {
  const p = Number(req.query.page ?? 1);
  const l = Number(req.query.limit ?? 25);
  if (!Number.isSafeInteger(p) || p < 1 || p > 100000 || !Number.isSafeInteger(l) || l < 1 || l > 100) {
    throw new HttpError('Invalid pagination values.', 400);
  }
  return {page: p, limit: l, offset: (p - 1) * l};
}

function targetExists(type: string, id: number): boolean {
  const queries: Record<string, string> = {
    product: 'SELECT 1 FROM products WHERE id=? AND is_active=1',
    shop: "SELECT 1 FROM shops WHERE id=? AND status='active'",
    review: "SELECT 1 FROM product_reviews WHERE id=? AND status='published'",
    question: "SELECT 1 FROM product_questions WHERE id=? AND status='published'",
  };
  return Boolean(queries[type] && db.prepare(queries[type]).get(id));
}

// Public product questions. Only moderator-published content is visible.
export function listPublicProductQuestions(req: Request, res: Response): void {
  if (setting('questions_enabled', 'true') !== 'true') { res.json({items: []}); return; }
  const slug = String(req.params.slug || '').trim();
  const product = db.prepare('SELECT id FROM products WHERE slug=? AND is_active=1').get(slug) as {id: number} | undefined;
  if (!product) throw new HttpError('Product not found.', 404);
  const rows = db.prepare(
    `SELECT q.id, q.question_text, q.answer_text, q.created_at, q.answered_at,
       CASE WHEN trim(u.name)='' THEN 'Customer' ELSE substr(trim(u.name),1,1) || '***' END AS customer_name
     FROM product_questions q JOIN users u ON u.id=q.user_id
     WHERE q.product_id=? AND q.status='published'
     ORDER BY q.created_at DESC, q.id DESC LIMIT 30`
  ).all(product.id);
  res.json({items: rows});
}

const askSchema = z.object({question: z.string().trim().min(10).max(1500)});
export function createProductQuestion(req: Request, res: Response): void {
  if (setting('questions_enabled', 'true') !== 'true') throw new HttpError('Product questions are currently disabled.', 503);
  const productId = parsePositiveIntId(req.params.productId);
  if (!productId) throw new HttpError('Invalid product ID.', 400);
  const parsed = askSchema.parse(req.body);
  const product = db.prepare(
    `SELECT p.id, p.shop_id, sh.seller_id FROM products p
     JOIN shops sh ON sh.id=p.shop_id WHERE p.id=? AND p.is_active=1 AND sh.status='active'`
  ).get(productId) as {id: number; shop_id: number; seller_id: number | null} | undefined;
  if (!product) throw new HttpError('Product is unavailable.', 404);
  const userId = req.customerUser!.id;
  const dailyLimit = Math.max(1,Math.min(50,Number(setting('questions_per_customer_daily','5'))||5));
  let questionId = 0;
  try {
    const tx = db.transaction(() => {
      const count = (db.prepare("SELECT COUNT(*) AS c FROM product_questions WHERE user_id=? AND created_at>=datetime('now','start of day')").get(userId) as {c:number}).c;
      if (count >= dailyLimit) throw new HttpError('You have reached the daily product-question limit.',429);
      const result = db.prepare(`INSERT INTO product_questions(product_id,shop_id,seller_id,user_id,question_text) VALUES(?,?,?,?,?)`)
        .run(product.id, product.shop_id, product.seller_id, userId, parsed.question);
      questionId = Number(result.lastInsertRowid);
    });
    tx.immediate();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (String(error).includes('daily customer limit')) throw new HttpError('You have reached the daily product-question limit.',429);
    throw error;
  }
  res.status(201).json({id: questionId, status: 'pending'});
}

export function listCustomerQuestions(req: Request, res: Response): void {
  const items = db.prepare(
    `SELECT q.id,q.question_text,q.status,q.answer_text,q.created_at,q.answered_at,p.name AS product_name,p.slug AS product_slug
     FROM product_questions q JOIN products p ON p.id=q.product_id
     WHERE q.user_id=? ORDER BY q.created_at DESC,q.id DESC LIMIT 100`
  ).all(req.customerUser!.id);
  res.json({items});
}

export function listSellerQuestions(_req: Request, res: Response): void {
  const shop = _req.sellerShop!;
  const items = db.prepare(
    `SELECT q.id,q.product_id,q.question_text,q.created_at,p.name AS product_name,u.name AS customer_name
     FROM product_questions q JOIN products p ON p.id=q.product_id JOIN users u ON u.id=q.user_id
     WHERE q.seller_id=? AND q.shop_id=? AND q.status='published' AND q.answer_text=''
     ORDER BY q.created_at ASC,q.id ASC LIMIT 100`
  ).all(shop.seller_id, shop.id);
  res.json({items});
}

const answerSchema = z.object({answer: z.string().trim().min(10).max(2000)});
export function answerSellerQuestion(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid question ID.', 400);
  const parsed = answerSchema.parse(req.body);
  const shop = req.sellerShop!;
  const result = db.prepare(
    `UPDATE product_questions SET answer_text=?,answered_by_seller_id=?,answered_at=datetime('now'),updated_at=datetime('now')
     WHERE id=? AND seller_id=? AND shop_id=? AND status='published' AND answer_text=''`
  ).run(parsed.answer, shop.seller_id, id, shop.seller_id, shop.id);
  if (!result.changes) throw new HttpError('Question is unavailable, already answered, or belongs to another shop.', 409);
  res.json({ok: true, id});
}

const adminQuestionStatus = z.object({status: z.enum(['published','rejected','hidden']), admin_note: z.string().trim().max(1000).optional().default('')});
export function listAdminProductQuestions(req: Request, res: Response): void {
  const q = page(req);
  const status = String(req.query.status || 'pending');
  if (!['all','pending','published','rejected','hidden'].includes(status)) throw new HttpError('Invalid status filter.', 400);
  const where = status === 'all' ? '' : 'WHERE q.status=?';
  const params = status === 'all' ? [] : [status];
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM product_questions q ${where}`).get(...params) as {c: number}).c;
  const items = db.prepare(
    `SELECT q.id,q.question_text,q.answer_text,q.status,q.created_at,p.name AS product_name,p.slug AS product_slug,
       sh.name AS shop_name,u.name AS customer_name,u.email AS customer_email
     FROM product_questions q JOIN products p ON p.id=q.product_id LEFT JOIN shops sh ON sh.id=q.shop_id JOIN users u ON u.id=q.user_id
     ${where} ORDER BY CASE q.status WHEN 'pending' THEN 0 ELSE 1 END,q.created_at ASC,q.id ASC LIMIT ? OFFSET ?`
  ).all(...params, q.limit, q.offset);
  res.json({items, pagination: {page: q.page, limit: q.limit, total, totalPages: Math.max(1, Math.ceil(total / q.limit))}});
}

export function moderateProductQuestion(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid question ID.', 400);
  const parsed = adminQuestionStatus.parse(req.body);
  const tx = db.transaction(() => {
    const current = db.prepare('SELECT status FROM product_questions WHERE id=?').get(id) as {status: string} | undefined;
    if (!current) throw new HttpError('Question not found.', 404);
    const allowed: Record<string, string[]> = {pending: ['published', 'rejected'], published: ['hidden'], hidden: ['published'], rejected: []};
    if (current.status !== parsed.status && !(allowed[current.status] || []).includes(parsed.status)) {
      throw new HttpError(`Question cannot move from ${current.status} to ${parsed.status}.`, 409);
    }
    const upd = db.prepare(
      `UPDATE product_questions SET status=?,moderated_by_admin_id=?,moderated_at=datetime('now'),updated_at=datetime('now') WHERE id=?`
    ).run(parsed.status, req.adminUser!.id, id);
    if (!upd.changes) throw new HttpError('Question moderation did not change the record.', 409);
    logAdminAction(req.adminUser, 'PRODUCT_QUESTION_MODERATED', 'product_question', id, `${current.status} -> ${parsed.status}; ${parsed.admin_note}`);
  });
  tx.immediate();
  res.json({ok: true, id, status: parsed.status});
}

const reportSchema = z.object({
  target_type: z.enum(['product','shop','review','question']),
  target_id: z.number().int().positive(),
  reason_code: z.enum(['misleading','counterfeit','spam','harassment','unsafe','privacy','other']),
  details: z.string().trim().max(2000).optional().default(''),
});
export function createMarketplaceReport(req: Request, res: Response): void {
  if (setting('abuse_reports_enabled', 'true') !== 'true') throw new HttpError('Reporting is currently disabled.', 503);
  const parsed = reportSchema.parse(req.body);
  if (!targetExists(parsed.target_type, parsed.target_id)) throw new HttpError('The reported content is unavailable.', 404);
  const userId = req.customerUser!.id;
  const dailyLimit = Math.max(1,Math.min(100,Number(setting('abuse_reports_per_customer_daily','10'))||10));
  try {
    const tx = db.transaction(() => {
      const count = (db.prepare("SELECT COUNT(*) AS c FROM marketplace_abuse_reports WHERE reporter_user_id=? AND created_at>=datetime('now','start of day')").get(userId) as {c:number}).c;
      if (count >= dailyLimit) throw new HttpError('You have reached the daily marketplace-report limit.',429);
      const result = db.prepare(`INSERT INTO marketplace_abuse_reports(reporter_user_id,target_type,target_id,reason_code,details) VALUES(?,?,?,?,?)`)
        .run(userId, parsed.target_type, parsed.target_id, parsed.reason_code, parsed.details);
      return Number(result.lastInsertRowid);
    });
    const id = tx.immediate();
    res.status(201).json({id, status: 'open'});
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (String(error).includes('UNIQUE')) throw new HttpError('You have already reported this item.', 409);
    if (String(error).includes('daily customer limit')) throw new HttpError('You have reached the daily marketplace-report limit.',429);
    throw error;
  }
}

export function listAdminMarketplaceReports(req: Request, res: Response): void {
  const q = page(req);
  const status = String(req.query.status || 'open');
  if (!['all','open','reviewing','resolved','rejected'].includes(status)) throw new HttpError('Invalid status filter.', 400);
  const where = status === 'all' ? '' : 'WHERE r.status=?';
  const params = status === 'all' ? [] : [status];
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM marketplace_abuse_reports r ${where}`).get(...params) as {c: number}).c;
  const items = db.prepare(
    `SELECT r.id,r.target_type,r.target_id,r.reason_code,r.details,r.status,r.admin_note,r.created_at,
       u.name AS reporter_name,u.email AS reporter_email
     FROM marketplace_abuse_reports r JOIN users u ON u.id=r.reporter_user_id
     ${where} ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'reviewing' THEN 1 ELSE 2 END,r.created_at ASC,r.id ASC LIMIT ? OFFSET ?`
  ).all(...params,q.limit,q.offset);
  res.json({items,pagination:{page:q.page,limit:q.limit,total,totalPages:Math.max(1,Math.ceil(total/q.limit))}});
}

const reportReviewSchema = z.object({status:z.enum(['reviewing','resolved','rejected','open']),admin_note:z.string().trim().max(2000).optional().default('')});
export function reviewMarketplaceReport(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid report ID.',400);
  const parsed = reportReviewSchema.parse(req.body);
  const tx = db.transaction(() => {
    const current = db.prepare('SELECT status FROM marketplace_abuse_reports WHERE id=?').get(id) as {status:string}|undefined;
    if (!current) throw new HttpError('Report not found.',404);
    const allowed: Record<string, string[]> = {open: ['reviewing', 'resolved', 'rejected'], reviewing: ['open', 'resolved', 'rejected'], resolved: [], rejected: []};
    if (current.status !== parsed.status && !(allowed[current.status] || []).includes(parsed.status)) {
      throw new HttpError(`Report cannot move from ${current.status} to ${parsed.status}.`, 409);
    }
    const upd = db.prepare(`UPDATE marketplace_abuse_reports SET status=?,admin_note=?,reviewed_by_admin_id=?,reviewed_at=datetime('now') WHERE id=?`)
      .run(parsed.status,parsed.admin_note,req.adminUser!.id,id);
    if (!upd.changes) throw new HttpError('Report review failed.',409);
    logAdminAction(req.adminUser,'MARKETPLACE_REPORT_REVIEWED','marketplace_report',id,`${current.status} -> ${parsed.status}`);
  });
  tx.immediate();
  res.json({ok:true,id,status:parsed.status});
}

export function listCustomerWishlist(req: Request, res: Response): void {
  const items = db.prepare(
    `SELECT w.id,w.product_id,w.created_at,p.name,p.slug,p.price,p.discount_price,p.stock_quantity,
       p.unit,sh.name AS shop_name,
       (SELECT image_url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.is_primary DESC,pi.sort_order ASC LIMIT 1) AS image_url
     FROM customer_wishlist_items w JOIN products p ON p.id=w.product_id LEFT JOIN shops sh ON sh.id=p.shop_id
     WHERE w.user_id=? AND p.is_active=1 ORDER BY w.created_at DESC,w.id DESC LIMIT 200`
  ).all(req.customerUser!.id);
  res.json({items});
}

export function addCustomerWishlistItem(req: Request, res: Response): void {
  if (setting('wishlists_enabled','true') !== 'true') throw new HttpError('Wishlists are currently disabled.',503);
  const productId = parsePositiveIntId(req.params.productId);
  if (!productId) throw new HttpError('Invalid product ID.',400);
  const product = db.prepare('SELECT id FROM products WHERE id=? AND is_active=1').get(productId);
  if (!product) throw new HttpError('Product is unavailable.',404);
  const userId = req.customerUser!.id;
  const maxItems = Math.max(1,Math.min(1000,Number(setting('wishlist_items_per_customer','200'))||200));
  try {
    const tx = db.transaction(() => {
      const exists = db.prepare('SELECT 1 FROM customer_wishlist_items WHERE user_id=? AND product_id=?').get(userId,productId);
      if (exists) return;
      const count = (db.prepare('SELECT COUNT(*) AS c FROM customer_wishlist_items WHERE user_id=?').get(userId) as {c:number}).c;
      if (count >= maxItems) throw new HttpError(`Your wishlist can contain up to ${maxItems} products.`,409);
      db.prepare('INSERT INTO customer_wishlist_items(user_id,product_id) VALUES(?,?)').run(userId,productId);
    });
    tx.immediate();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (String(error).includes('customer item limit')) throw new HttpError(`Your wishlist can contain up to ${maxItems} products.`,409);
    throw error;
  }
  res.status(201).json({ok:true,product_id:productId});
}

export function removeCustomerWishlistItem(req: Request, res: Response): void {
  const productId = parsePositiveIntId(req.params.productId);
  if (!productId) throw new HttpError('Invalid product ID.',400);
  db.prepare('DELETE FROM customer_wishlist_items WHERE user_id=? AND product_id=?').run(req.customerUser!.id,productId);
  res.json({ok:true});
}

const saveCartSchema = z.object({title:z.string().trim().min(2).max(100).optional()});
export function listCustomerSavedCarts(req: Request, res: Response): void {
  const userId = req.customerUser!.id;
  const carts = db.prepare('SELECT id,title,item_count,created_at,updated_at FROM customer_saved_carts WHERE user_id=? ORDER BY created_at DESC,id DESC').all(userId) as Array<any>;
  const itemsStmt = db.prepare('SELECT product_id,product_name,product_sku,image_url,unit_price_minor,quantity FROM customer_saved_cart_items WHERE saved_cart_id=? ORDER BY id');
  res.json({items:carts.map((cart) => ({...cart,items:itemsStmt.all(cart.id)}))});
}

export function createCustomerSavedCart(req: Request, res: Response): void {
  if (setting('saved_carts_enabled','true') !== 'true') throw new HttpError('Saved carts are currently disabled.',503);
  const parsed = saveCartSchema.parse(req.body || {});
  const userId = req.customerUser!.id;
  const maxCarts = Math.max(1,Math.min(50,Number(setting('saved_carts_per_customer','10')) || 10));
  const rows = db.prepare(
    `SELECT ci.product_id,ci.quantity,p.name,p.sku,p.price,p.discount_price,
      (SELECT image_url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.is_primary DESC,pi.sort_order ASC LIMIT 1) AS image_url
     FROM cart_items ci JOIN products p ON p.id=ci.product_id WHERE ci.user_id=? AND p.is_active=1 ORDER BY ci.id LIMIT 100`
  ).all(userId) as Array<{product_id:number;quantity:number;name:string;sku:string;price:number;discount_price:number|null;image_url:string|null}>;
  if (!rows.length) throw new HttpError('Your cart is empty.',409);
  const title = parsed.title || `Saved cart ${new Date().toLocaleDateString('en-GB')}`;
  const tx = db.transaction(() => {
    const count = (db.prepare('SELECT COUNT(*) AS c FROM customer_saved_carts WHERE user_id=?').get(userId) as {c:number}).c;
    if (count >= maxCarts) throw new HttpError(`You can keep up to ${maxCarts} saved carts.`,409);
    const inserted = db.prepare('INSERT INTO customer_saved_carts(user_id,title,item_count) VALUES(?,?,?)').run(userId,title,rows.length);
    const id = Number(inserted.lastInsertRowid);
    const insertItem = db.prepare(`INSERT INTO customer_saved_cart_items(saved_cart_id,product_id,product_name,product_sku,image_url,unit_price_minor,quantity) VALUES(?,?,?,?,?,?,?)`);
    for (const row of rows) insertItem.run(id,row.product_id,row.name,row.sku,row.image_url || '',toMinorUnits(row.discount_price !== null && row.discount_price < row.price ? row.discount_price : row.price),Math.max(1,Math.min(999,row.quantity)));
    return id;
  });
  let id = 0;
  try { id = tx.immediate() as number; } catch (error) { if (error instanceof HttpError) throw error; if (String(error).includes('customer cart limit')) throw new HttpError(`You can keep up to ${maxCarts} saved carts.`,409); throw error; }
  res.status(201).json({id,title,item_count:rows.length});
}

export function restoreCustomerSavedCart(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid saved cart ID.',400);
  const userId = req.customerUser!.id;
  const cart = db.prepare('SELECT id FROM customer_saved_carts WHERE id=? AND user_id=?').get(id,userId);
  if (!cart) throw new HttpError('Saved cart not found.',404);
  const items = db.prepare('SELECT product_id,quantity,product_name FROM customer_saved_cart_items WHERE saved_cart_id=?').all(id) as Array<{product_id:number|null;quantity:number;product_name:string}>;
  const stockTracking = setting('stock_tracking_enabled','true') !== 'false';
  const maxItem = Math.max(1,Math.min(999,Number(setting('max_quantity_per_item','99')) || 99));
  const skipped: string[] = [];
  let addedCount = 0;
  const tx = db.transaction(() => {
    const getProduct = db.prepare('SELECT id,stock_quantity,is_active FROM products WHERE id=?');
    const upsert = db.prepare(`INSERT INTO cart_items(user_id,product_id,quantity) VALUES(?,?,?)
      ON CONFLICT(user_id,product_id) DO UPDATE SET quantity=MIN(cart_items.quantity+excluded.quantity,?)`);
    for (const item of items) {
      if (!item.product_id) { skipped.push(item.product_name); continue; }
      const product = getProduct.get(item.product_id) as {id:number;stock_quantity:number;is_active:number}|undefined;
      if (!product || !product.is_active || (stockTracking && product.stock_quantity <= 0)) { skipped.push(item.product_name); continue; }
      const allowed = stockTracking ? Math.min(item.quantity,maxItem,product.stock_quantity) : Math.min(item.quantity,maxItem);
      if (allowed <= 0) { skipped.push(item.product_name); continue; }
      upsert.run(userId,product.id,allowed,maxItem);
      addedCount += 1;
    }
  });
  tx.immediate();
  res.json({addedCount,skipped});
}

export function deleteCustomerSavedCart(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid saved cart ID.',400);
  db.prepare('DELETE FROM customer_saved_carts WHERE id=? AND user_id=?').run(id,req.customerUser!.id);
  res.json({ok:true});
}

const alertSchema = z.object({alert_type:z.enum(['back_in_stock','price_below']),target_price:z.number().positive().optional()});
export function listCustomerProductAlerts(req: Request, res: Response): void {
  const items = db.prepare(
    `SELECT a.id,a.product_id,a.alert_type,a.target_price_minor,a.status,a.created_at,a.triggered_at,p.name AS product_name,p.slug AS product_slug
     FROM customer_product_alerts a LEFT JOIN products p ON p.id=a.product_id
     WHERE a.user_id=? ORDER BY a.created_at DESC,a.id DESC LIMIT 100`
  ).all(req.customerUser!.id);
  res.json({items});
}

export function createCustomerProductAlert(req: Request, res: Response): void {
  if (setting('product_alerts_enabled','true') !== 'true') throw new HttpError('Product alerts are currently disabled.',503);
  const productId = parsePositiveIntId(req.params.productId);
  if (!productId) throw new HttpError('Invalid product ID.',400);
  const parsed = alertSchema.parse(req.body);
  const product = db.prepare('SELECT id,name,price,discount_price,stock_quantity,is_active FROM products WHERE id=?').get(productId) as {id:number;name:string;price:number;discount_price:number|null;stock_quantity:number;is_active:number}|undefined;
  if (!product || product.is_active !== 1) throw new HttpError('Product is unavailable.',404);
  if (parsed.alert_type === 'back_in_stock') {
    if (setting('stock_tracking_enabled','true') === 'false') throw new HttpError('Stock alerts require stock tracking to be enabled.',409);
    if (product.stock_quantity > 0) throw new HttpError('This product is already in stock.',409);
  }
  let targetMinor: number | null = null;
  if (parsed.alert_type === 'price_below') {
    if (parsed.target_price === undefined) throw new HttpError('A target price is required.',400);
    targetMinor = toMinorUnits(parsed.target_price);
    const current = toMinorUnits(product.discount_price !== null && product.discount_price < product.price ? product.discount_price : product.price);
    if (targetMinor >= current) throw new HttpError('Target price must be lower than the current selling price.',400);
  }
  const userId = req.customerUser!.id;
  const maxAlerts = Math.max(1,Math.min(200,Number(setting('product_alerts_per_customer','30'))||30));
  try {
    const tx = db.transaction(() => {
      const duplicate = db.prepare("SELECT id FROM customer_product_alerts WHERE user_id=? AND product_id=? AND alert_type=? AND COALESCE(target_price_minor,0)=COALESCE(?,0) AND status='active'").get(userId,productId,parsed.alert_type,targetMinor);
      if (duplicate) throw new HttpError('An active alert of this type already exists for this product.',409);
      const count = (db.prepare("SELECT COUNT(*) AS c FROM customer_product_alerts WHERE user_id=? AND status='active'").get(userId) as {c:number}).c;
      if (count >= maxAlerts) throw new HttpError(`You can keep up to ${maxAlerts} active product alerts.`,409);
      const result = db.prepare('INSERT INTO customer_product_alerts(user_id,product_id,alert_type,target_price_minor) VALUES(?,?,?,?)')
        .run(userId,productId,parsed.alert_type,targetMinor);
      return Number(result.lastInsertRowid);
    });
    const id = tx.immediate();
    res.status(201).json({id,status:'active'});
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (String(error).includes('UNIQUE')) throw new HttpError('An active alert of this type already exists for this product.',409);
    if (String(error).includes('customer alert limit')) throw new HttpError(`You can keep up to ${maxAlerts} active product alerts.`,409);
    throw error;
  }
}

export function cancelCustomerProductAlert(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid alert ID.',400);
  db.prepare("UPDATE customer_product_alerts SET status='cancelled' WHERE id=? AND user_id=? AND status='active'").run(id,req.customerUser!.id);
  res.json({ok:true});
}

const preferenceKeys = ['order_updates_email','order_updates_sms','product_alerts_email','product_alerts_sms','support_updates_email','support_updates_sms','promotional_email','promotional_sms'] as const;
const preferenceSchema = z.object({
  order_updates_email:z.boolean().optional(),order_updates_sms:z.boolean().optional(),
  product_alerts_email:z.boolean().optional(),product_alerts_sms:z.boolean().optional(),
  support_updates_email:z.boolean().optional(),support_updates_sms:z.boolean().optional(),
  promotional_email:z.boolean().optional(),promotional_sms:z.boolean().optional(),
}).strict().refine((v)=>Object.values(v).some((x)=>x!==undefined),'At least one preference is required.');
export function getCustomerNotificationPreferences(req: Request, res: Response): void {
  const userId = req.customerUser!.id;
  db.prepare('INSERT OR IGNORE INTO customer_notification_preferences(user_id) VALUES(?)').run(userId);
  const preferences = db.prepare(`SELECT ${preferenceKeys.join(',')},updated_at FROM customer_notification_preferences WHERE user_id=?`).get(userId);
  res.json({preferences});
}
export function updateCustomerNotificationPreferences(req: Request, res: Response): void {
  const parsed = preferenceSchema.parse(req.body);
  const userId = req.customerUser!.id;
  db.prepare('INSERT OR IGNORE INTO customer_notification_preferences(user_id) VALUES(?)').run(userId);
  const current = db.prepare(`SELECT ${preferenceKeys.join(',')} FROM customer_notification_preferences WHERE user_id=?`).get(userId) as Record<string,number>;
  const next: Record<string,number> = {...current};
  for (const key of preferenceKeys) if (parsed[key] !== undefined) next[key] = parsed[key] ? 1 : 0;
  db.prepare(`UPDATE customer_notification_preferences SET ${preferenceKeys.map((key)=>`${key}=@${key}`).join(',')},updated_at=datetime('now') WHERE user_id=@userId`).run({...next,userId});
  if ((parsed.product_alerts_email === true || parsed.product_alerts_sms === true) && (next.product_alerts_email === 1 || next.product_alerts_sms === 1)) {
    const products = db.prepare("SELECT DISTINCT product_id FROM customer_product_alerts WHERE user_id=? AND status='active' LIMIT 200").all(userId) as Array<{product_id:number}>;
    for (const row of products) {
      try { enqueueJob('marketplace.product_alert_scan',{productId:row.product_id},{queueName:'notifications',priority:1,maxAttempts:6,idempotencyKey:`preference-alert-refresh:${userId}:${row.product_id}:${Math.floor(Date.now()/60000)}`}); } catch { /* Existing preferences remain saved; the next catalogue update retries evaluation. */ }
    }
  }
  const preferences = db.prepare(`SELECT ${preferenceKeys.join(',')},updated_at FROM customer_notification_preferences WHERE user_id=?`).get(userId);
  res.json({preferences});
}
