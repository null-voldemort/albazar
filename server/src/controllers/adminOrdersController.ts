import bcrypt from 'bcrypt';
import type {Request, Response} from 'express';
import {z} from 'zod';
import db from '../db/database.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {generateResetToken, parsePositiveIntId} from '../utils/crypto.ts';
import {getSettingMap, round2} from '../utils/orderCalc.ts';
import {normalizeBdPhone} from '../utils/phone.ts';
import {logAdminAction} from './adminAuthController.ts';
import {identityRepository} from '../repositories/index.ts';
import {getOrderStatusEffect} from '../utils/orderTransitions.ts';
import {postOrderDeliveryJournal, postOrderReturnJournal, postCodCollectionJournal} from '../services/finance.ts';
import {releaseCouponRedemptionForOrder, restoreCouponRedemptionForOrder} from '../services/couponRedemptions.ts';

function hasDashPerm(req: Request, perm: string): boolean {
  const admin = req.adminUser;
  if (!admin) return false;
  return (
    admin.role === 'admin' ||
    admin.permissions.includes('*') ||
    admin.permissions.includes(perm)
  );
}

export function getDashboard(req: Request, res: Response): void {
  const canSeeFinancials = hasDashPerm(req, 'dashboard') || hasDashPerm(req, 'orders');
  const canSeeProducts = hasDashPerm(req, 'dashboard') || hasDashPerm(req, 'products') || hasDashPerm(req, 'orders');
  const canSeeCustomers = hasDashPerm(req, 'dashboard') || hasDashPerm(req, 'customers');

  const todayStats = canSeeFinancials
    ? (db
        .prepare(
          `SELECT COUNT(*) as orders,
                  COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','returned') THEN total_amount ELSE 0 END), 0) as revenue
           FROM orders
           WHERE date(created_at) = date('now')`
        )
        .get() as {orders: number; revenue: number})
    : {orders: 0, revenue: 0};

  const weekStats = canSeeFinancials
    ? (db
        .prepare(
          `SELECT COUNT(*) as orders,
                  COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','returned') THEN total_amount ELSE 0 END), 0) as revenue
           FROM orders
           WHERE created_at >= datetime('now', '-7 days')`
        )
        .get() as {orders: number; revenue: number})
    : {orders: 0, revenue: 0};

  const monthStats = canSeeFinancials
    ? (db
        .prepare(
          `SELECT COUNT(*) as orders,
                  COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','returned') THEN total_amount ELSE 0 END), 0) as revenue
           FROM orders
           WHERE created_at >= datetime('now', '-30 days')`
        )
        .get() as {orders: number; revenue: number})
    : {orders: 0, revenue: 0};

  const pendingCount = canSeeFinancials
    ? (
        db
          .prepare("SELECT COUNT(*) as c FROM orders WHERE status = 'pending'")
          .get() as {c: number}
      ).c
    : 0;

  // Real site traffic from site_visits
  const visitorsTodayRow = db
    .prepare(
      `SELECT COUNT(DISTINCT visitor_hash) as visitors, COALESCE(SUM(hit_count), 0) as hits
       FROM site_visits
       WHERE visit_date = date('now')`
    )
    .get() as {visitors: number; hits: number};

  const visitorsWeek = (
    db
      .prepare(
        `SELECT COUNT(DISTINCT visitor_hash) as c
         FROM site_visits
         WHERE visit_date >= date('now', '-6 days')`
      )
      .get() as {c: number}
  ).c;

  const visitorsMonth = (
    db
      .prepare(
        `SELECT COUNT(DISTINCT visitor_hash) as c
         FROM site_visits
         WHERE visit_date >= date('now', '-29 days')`
      )
      .get() as {c: number}
  ).c;

  // Customer & Userbase overview
  const customerMetrics = canSeeCustomers
    ? (() => {
        const totalRegistered = (
          db
            .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'customer'")
            .get() as {c: number}
        ).c;
        const active30d = (
          db
            .prepare(
              `SELECT COUNT(*) as c
               FROM users
               WHERE role = 'customer'
                 AND is_blocked = 0
                 AND (last_active_at >= datetime('now', '-30 days') OR created_at >= datetime('now', '-30 days'))`
            )
            .get() as {c: number}
        ).c;
        const repeatBuyers = (
          db
            .prepare(
              `SELECT COUNT(*) as c FROM (
                 SELECT user_id
                 FROM orders
                 WHERE user_id IS NOT NULL AND status NOT IN ('cancelled', 'returned')
                 GROUP BY user_id
                 HAVING COUNT(*) >= 2
               )`
            )
            .get() as {c: number}
        ).c;
        const blockedCustomers = (
          db
            .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'customer' AND is_blocked = 1")
            .get() as {c: number}
        ).c;
        const orderSplit = db
          .prepare(
            `SELECT
               COALESCE(SUM(CASE WHEN is_guest = 1 THEN 1 ELSE 0 END), 0) as guestOrders30d,
               COALESCE(SUM(CASE WHEN is_guest = 0 THEN 1 ELSE 0 END), 0) as registeredOrders30d
             FROM orders
             WHERE created_at >= datetime('now', '-30 days')`
          )
          .get() as {guestOrders30d: number; registeredOrders30d: number};

        return {
          totalRegistered,
          active30d,
          repeatBuyers,
          blockedCustomers,
          guestOrders30d: orderSplit.guestOrders30d || 0,
          registeredOrders30d: orderSplit.registeredOrders30d || 0,
        };
      })()
    : null;

  const mostActiveCustomers = canSeeCustomers
    ? db
        .prepare(
          `SELECT u.id, u.name, u.email, u.phone, u.last_active_at,
                  COALESCE(u.login_count, 0) as login_count,
                  u.is_blocked,
                  COUNT(CASE WHEN o.status NOT IN ('cancelled', 'returned') THEN o.id END) as orders_count,
                  COALESCE(SUM(CASE WHEN o.status NOT IN ('cancelled', 'returned') THEN o.total_amount ELSE 0 END), 0) as total_spent,
                  MAX(o.created_at) as last_order_at
           FROM users u
           LEFT JOIN orders o ON o.user_id = u.id
           WHERE u.role = 'customer'
           GROUP BY u.id
           ORDER BY orders_count DESC, total_spent DESC, COALESCE(u.last_active_at, u.created_at) DESC
           LIMIT 8`
        )
        .all()
    : [];

  const lowStockProducts = canSeeProducts
    ? db
        .prepare(
          `SELECT id, name, sku, stock_quantity, low_stock_threshold, unit
           FROM products
           WHERE is_active = 1 AND stock_quantity <= low_stock_threshold
           ORDER BY stock_quantity ASC
           LIMIT 8`
        )
        .all()
    : [];

  // Most bought/sold active products
  const topSelling = canSeeProducts
    ? db
        .prepare(
          `SELECT p.id, p.name, p.sku, p.unit, p.price, p.discount_price, p.sales_count, p.stock_quantity,
                  c.name as category_name,
                  COALESCE((SELECT SUM(oi.line_total) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND o.status NOT IN ('cancelled','returned')), 0) as recorded_revenue,
                  (SELECT image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) as image_url
           FROM products p
           LEFT JOIN categories c ON c.id = p.category_id
           WHERE p.is_active = 1
           ORDER BY p.sales_count DESC, p.id ASC
           LIMIT 8`
        )
        .all()
    : [];

  // Least bought/sold active products (slowest movers / 0 sales)
  const leastSelling = canSeeProducts
    ? db
        .prepare(
          `SELECT p.id, p.name, p.sku, p.unit, p.price, p.discount_price, p.sales_count, p.stock_quantity,
                  c.name as category_name,
                  (SELECT image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) as image_url
           FROM products p
           LEFT JOIN categories c ON c.id = p.category_id
           WHERE p.is_active = 1
           ORDER BY p.sales_count ASC, p.stock_quantity DESC, p.id ASC
           LIMIT 8`
        )
        .all()
    : [];

  const categorySales = canSeeProducts
    ? db
        .prepare(
          `SELECT c.id, c.name,
                  COUNT(p.id) as product_count,
                  COALESCE(SUM(p.sales_count), 0) as total_sold
           FROM categories c
           LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
           WHERE c.is_active = 1
           GROUP BY c.id
           ORDER BY total_sold DESC, product_count DESC
           LIMIT 8`
        )
        .all()
    : [];

  // 14-day revenue + traffic series (always dense 14 days so charts render cleanly)
  const orderDays = canSeeFinancials
    ? (db
        .prepare(
          `SELECT date(created_at) as day,
                  COUNT(*) as orders,
                  COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','returned') THEN total_amount ELSE 0 END), 0) as revenue
           FROM orders
           WHERE date(created_at) >= date('now', '-13 days')
           GROUP BY date(created_at)
           ORDER BY day ASC`
        )
        .all() as Array<{day: string; orders: number; revenue: number}>)
    : [];

  const visitDays = db
    .prepare(
      `SELECT visit_date as day,
              COUNT(DISTINCT visitor_hash) as visitors,
              COALESCE(SUM(hit_count), 0) as hits
       FROM site_visits
       WHERE visit_date >= date('now', '-13 days')
       GROUP BY visit_date
       ORDER BY visit_date ASC`
    )
    .all() as Array<{day: string; visitors: number; hits: number}>;

  const orderMap = new Map(orderDays.map((d) => [d.day, d]));
  const visitMap = new Map(visitDays.map((d) => [d.day, d]));
  const dailyChart: Array<{
    day: string;
    orders: number;
    revenue: number;
    visitors: number;
    hits: number;
  }> = [];
  for (let i = 13; i >= 0; i--) {
    const dt = new Date(Date.now() - i * 86400_000);
    const day = dt.toISOString().slice(0, 10);
    const o = orderMap.get(day);
    const v = visitMap.get(day);
    dailyChart.push({
      day,
      orders: o?.orders ?? 0,
      revenue: o?.revenue ?? 0,
      visitors: v?.visitors ?? 0,
      hits: v?.hits ?? 0,
    });
  }

  const statusBreakdown = canSeeFinancials
    ? db
        .prepare(
          `SELECT status, COUNT(*) as count
           FROM orders
           GROUP BY status`
        )
        .all()
    : [];

  const recentOrders = canSeeFinancials
    ? db
        .prepare(
          `SELECT id, order_number, customer_name, customer_phone, is_guest,
                  status, total_amount, cash_collected, delivery_zone_name,
                  delivery_time_slot, created_at
           FROM orders
           ORDER BY created_at DESC, id DESC
           LIMIT 8`
        )
        .all()
    : [];

  const marketplaceStats = (() => {
    const pendingSellers = (
      db.prepare("SELECT COUNT(*) as c FROM sellers WHERE status = 'pending'").get() as {
        c: number;
      }
    ).c;
    const approvedSellers = (
      db.prepare("SELECT COUNT(*) as c FROM sellers WHERE status = 'approved'").get() as {
        c: number;
      }
    ).c;
    const activeShops = (
      db.prepare("SELECT COUNT(*) as c FROM shops WHERE status = 'active'").get() as {
        c: number;
      }
    ).c;
    const officialShops = (
      db.prepare('SELECT COUNT(*) as c FROM shops WHERE is_official = 1').get() as {
        c: number;
      }
    ).c;
    const commissionTotal = canSeeFinancials
      ? (
          db
            .prepare(
              "SELECT COALESCE(SUM(platform_commission), 0) as total FROM orders WHERE status NOT IN ('cancelled','returned')"
            )
            .get() as {total: number}
        ).total
      : 0;
    return {
      pendingSellers,
      approvedSellers,
      activeShops,
      officialShops,
      commissionTotal,
    };
  })();

  res.json({
    summary: {
      today: todayStats,
      week: weekStats,
      month: monthStats,
      pendingOrders: pendingCount,
      visitorsToday: visitorsTodayRow?.visitors ?? 0,
      pageHitsToday: visitorsTodayRow?.hits ?? 0,
      visitorsWeek,
      visitorsMonth,
    },
    marketplaceStats,
    customerMetrics,
    mostActiveCustomers,
    lowStockProducts,
    topSelling,
    leastSelling,
    categorySales,
    dailyChart,
    statusBreakdown,
    recentOrders,
  });
}

export function getOrderAlerts(_req: Request, res: Response): void {
  const pendingOrders = (
    db
      .prepare("SELECT COUNT(*) as c FROM orders WHERE status = 'pending'")
      .get() as {c: number}
  ).c;
  const latest = db
    .prepare(
      `SELECT id, order_number, customer_name, total_amount, created_at
       FROM orders
       ORDER BY id DESC
       LIMIT 1`
    )
    .get() as
    | {
        id: number;
        order_number: string;
        customer_name: string;
        total_amount: number;
        created_at: string;
      }
    | undefined;

  res.json({
    pendingOrders,
    latestOrderId: latest?.id ?? 0,
    latestOrderNumber: latest?.order_number ?? null,
    latestCustomerName: latest?.customer_name ?? null,
    latestOrderTotal: latest?.total_amount ?? 0,
    latestCreatedAt: latest?.created_at ?? null,
  });
}

const ordersFilterSchema = z.object({
  status: z.string().trim().optional(),
  zoneId: z.coerce.number().int().positive().optional(),
  shopId: z.coerce.number().int().positive().optional(),
  dateFrom: z.string().trim().optional(),
  dateTo: z.string().trim().optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(15),
});

export function listAdminOrders(req: Request, res: Response): void {
  const q = ordersFilterSchema.parse(req.query);
  const where: string[] = [];
  const params: unknown[] = [];

  if (q.status && q.status !== 'all') {
    where.push('o.status = ?');
    params.push(q.status);
  }
  if (q.zoneId) {
    where.push('o.delivery_zone_id = ?');
    params.push(q.zoneId);
  }
  if (q.shopId) {
    where.push('o.shop_id = ?');
    params.push(q.shopId);
  }
  if (q.dateFrom) {
    where.push('date(o.created_at) >= date(?)');
    params.push(q.dateFrom);
  }
  if (q.dateTo) {
    where.push('date(o.created_at) <= date(?)');
    params.push(q.dateTo);
  }
  if (q.search) {
    const normalizedPhone = normalizeBdPhone(q.search);
    const like = `%${normalizedPhone || q.search}%`;
    where.push(
      '(o.order_number LIKE ? OR o.customer_phone LIKE ? OR o.customer_name LIKE ? OR o.shop_name LIKE ?)'
    );
    params.push(`%${q.search}%`, like, `%${q.search}%`, `%${q.search}%`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (
    db
      .prepare(`SELECT COUNT(*) as c FROM orders o ${whereSql}`)
      .get(...params) as {c: number}
  ).c;

  const offset = (q.page - 1) * q.limit;
  const items = db
    .prepare(
      `SELECT o.*,
              (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) as item_count
       FROM orders o
       ${whereSql}
       ORDER BY o.created_at DESC, o.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, q.limit, offset);

  res.json({
    items,
    pagination: {
      page: q.page,
      limit: q.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / q.limit)),
    },
  });
}

export function getAdminOrderDetail(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid order ID.', 400);

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as any;
  if (!order) throw new HttpError('Order not found.', 404);

  const items = db
    .prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC')
    .all(order.id);
  const history = db
    .prepare(
      'SELECT * FROM order_status_history WHERE order_id = ? ORDER BY id ASC'
    )
    .all(order.id);

  res.json({order: {...order, items, history}});
}

const statusUpdateSchema = z.object({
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

export function updateOrderStatus(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid order ID.', 400);

  const parsed = statusUpdateSchema.parse(req.body);
  const admin = req.adminUser!;
  const stockTrackingEnabled = getSettingMap().stock_tracking_enabled !== 'false';

  const tx = db.transaction(() => {
    const order = db
      .prepare('SELECT id, order_number, status, payment_method FROM orders WHERE id = ?')
      .get(id) as {id: number; order_number: string; status: string; payment_method: string} | undefined;
    if (!order) throw new HttpError('Order not found.', 404);

    const effect = getOrderStatusEffect(order.status as Parameters<typeof getOrderStatusEffect>[0], parsed.status);
    if (effect === 'reactivate' && order.payment_method === 'Bank Transfer') {
      throw new HttpError('A cancelled bank-transfer order cannot be reopened because its payment intent was cancelled. Place a new order instead.', 409);
    }
    if (parsed.status === 'delivered' && order.payment_method === 'Bank Transfer') {
      const verified = db.prepare("SELECT 1 FROM payment_intents WHERE order_id = ? AND status = 'paid'").get(id);
      if (!verified) throw new HttpError('A bank-transfer order cannot be delivered until its payment is verified.', 409);
    }

    if (effect === 'cancel') {
      const paidAdvance = db.prepare("SELECT 1 FROM payment_intents WHERE order_id = ? AND status = 'paid'").get(id);
      if (paidAdvance) throw new HttpError('This order has a verified payment. Process its refund before cancellation.', 409);
      const items = db
        .prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?')
        .all(id) as Array<{product_id: number | null; quantity: number}>;
      const restoreTracked = db.prepare(
        'UPDATE products SET stock_quantity = stock_quantity + ?, sales_count = MAX(0, sales_count - ?) WHERE id = ?'
      );
      const restoreSales = db.prepare('UPDATE products SET sales_count = MAX(0, sales_count - ?) WHERE id = ?');
      for (const item of items) {
        if (!item.product_id) continue;
        if (stockTrackingEnabled) restoreTracked.run(item.quantity, item.quantity, item.product_id);
        else restoreSales.run(item.quantity, item.product_id);
      }
    } else if (effect === 'reactivate') {
      const items = db
        .prepare('SELECT product_id, product_name, quantity FROM order_items WHERE order_id = ?')
        .all(id) as Array<{product_id: number | null; product_name: string; quantity: number}>;
      const deductTracked = db.prepare(
        'UPDATE products SET stock_quantity = stock_quantity - ?, sales_count = sales_count + ? WHERE id = ? AND is_active = 1 AND stock_quantity >= ?'
      );
      const addSalesOnly = db.prepare('UPDATE products SET sales_count = sales_count + ? WHERE id = ? AND is_active = 1');
      for (const item of items) {
        if (!item.product_id) continue;
        if (stockTrackingEnabled) {
          const r = deductTracked.run(item.quantity, item.quantity, item.product_id, item.quantity);
          if (r.changes === 0) throw new HttpError(`Insufficient stock to reactivate "${item.product_name}".`, 409);
        } else {
          const r = addSalesOnly.run(item.quantity, item.product_id);
          if (r.changes === 0) throw new HttpError(`Product "${item.product_name}" is unavailable.`, 409);
        }
      }
    }

    if (effect === 'cancel') {
      db.prepare("UPDATE payment_intents SET status = 'cancelled', updated_at = datetime('now') WHERE order_id = ? AND status IN ('awaiting_reference','review_required','rejected')").run(id);
      db.prepare(`INSERT INTO payment_intent_events (payment_intent_id, event_type, actor_type, actor_user_id, note)
        SELECT id, 'cancelled', 'admin', ?, 'Order cancelled by an administrator.' FROM payment_intents WHERE order_id = ? AND status = 'cancelled'`).run(admin.id, id);
    }
    db.prepare(
      "UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(parsed.status, id);

    if (effect === 'cancel') releaseCouponRedemptionForOrder(id);
    else if (effect === 'reactivate') restoreCouponRedemptionForOrder(id);

    if (order.status !== parsed.status && parsed.status === 'delivered') {
      postOrderDeliveryJournal(id, {userId: admin.id, role: admin.role === 'staff' ? 'staff' : 'admin'});
    } else if (order.status !== parsed.status && parsed.status === 'returned') {
      postOrderReturnJournal(id, {userId: admin.id, role: admin.role === 'staff' ? 'staff' : 'admin'});
    }

    db.prepare(
      `INSERT INTO order_status_history (order_id, status, note, changed_by)
       VALUES (?, ?, ?, ?)`
    ).run(id, parsed.status, parsed.note || `Status changed to ${parsed.status}`, admin.name);

    logAdminAction(
      admin,
      'UPDATE_ORDER_STATUS',
      'order',
      order.order_number,
      `${order.status} -> ${parsed.status}`
    );
  });
  tx.immediate();

  res.json({ok: true});
}

const cashSchema = z.object({
  cash_collected: z.boolean(),
});

export function updateOrderCash(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid order ID.', 400);

  const parsed = cashSchema.parse(req.body);
  const tx = db.transaction(() => {
    const order = db
      .prepare('SELECT id, order_number, status, payment_method, cash_collected FROM orders WHERE id = ?')
      .get(id) as {id: number; order_number: string; status: string; payment_method: string; cash_collected: number} | undefined;
    if (!order) throw new HttpError('Order not found.', 404);
    if (parsed.cash_collected && order.payment_method !== 'Cash on Delivery') {
      throw new HttpError('Cash collection can only be recorded for Cash on Delivery orders.', 409);
    }
    if (parsed.cash_collected && order.status !== 'delivered') {
      throw new HttpError('Cash can only be marked collected after delivery.', 409);
    }
    if (!parsed.cash_collected && order.cash_collected === 1) {
      throw new HttpError('A confirmed cash collection cannot be reversed. Process an audited refund or correction instead.', 409);
    }
    if (parsed.cash_collected && order.cash_collected === 0) {
      try {
        postCodCollectionJournal(id, {userId: req.adminUser?.id, role: req.adminUser?.role === 'staff' ? 'staff' : 'admin'});
      } catch (error) {
        throw new HttpError(error instanceof Error ? error.message : 'Unable to post cash collection.', 409);
      }
    }

    db.prepare(
      "UPDATE orders SET cash_collected = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(parsed.cash_collected ? 1 : 0, id);

    logAdminAction(
      req.adminUser,
      'MARK_CASH_COLLECTED',
      'order',
      order.order_number,
      `cash_collected = ${parsed.cash_collected}`
    );
  });
  tx.immediate();
  res.json({ok: true});
}

const editOrderSchema = z.object({
  admin_notes: z.string().trim().max(1000).optional(),
  order_note: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        quantity: z.number().int().positive().max(999),
      })
    )
    .min(1)
    .optional(),
});

export function updateAdminOrder(req: Request, res: Response): void {
  const id = parsePositiveIntId(req.params.id);
  if (!id) throw new HttpError('Invalid order ID.', 400);

  const parsed = editOrderSchema.parse(req.body);
  const admin = req.adminUser!;
  const settings = getSettingMap();

  const tx = db.transaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as any;
    if (!order) throw new HttpError('Order not found.', 404);

    if (parsed.admin_notes !== undefined || parsed.order_note !== undefined) {
      db.prepare(
        "UPDATE orders SET admin_notes = ?, order_note = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(
        parsed.admin_notes ?? order.admin_notes,
        parsed.order_note ?? order.order_note,
        id
      );
    }

    if (parsed.items) {
      if (!['pending', 'confirmed'].includes(order.status)) {
        throw new HttpError('Order items can only be edited while an order is pending or confirmed.', 409);
      }
      if (order.payment_method === 'Bank Transfer' || db.prepare(
        `SELECT 1 FROM financial_journals WHERE source_type = 'order' AND source_id = ? LIMIT 1`
      ).get(String(id))) {
        throw new HttpError('Order items cannot be changed after a payment request or financial posting exists. Cancel the unpaid order and place a new one with the correct items.', 409);
      }
      const stockTrackingEnabled = settings.stock_tracking_enabled !== 'false';
      const oldItems = db
        .prepare('SELECT product_id, quantity, item_extra_fee FROM order_items WHERE order_id = ?')
        .all(id) as Array<{product_id: number | null; quantity: number; item_extra_fee: number}>;
      const oldExtraTotal = round2(oldItems.reduce((sum, item) => sum + Number(item.item_extra_fee || 0), 0));
      const restoreTracked = db.prepare(
        'UPDATE products SET stock_quantity = stock_quantity + ?, sales_count = MAX(0, sales_count - ?) WHERE id = ?'
      );
      const restoreSales = db.prepare('UPDATE products SET sales_count = MAX(0, sales_count - ?) WHERE id = ?');
      for (const old of oldItems) {
        if (!old.product_id) continue;
        if (stockTrackingEnabled) restoreTracked.run(old.quantity, old.quantity, old.product_id);
        else restoreSales.run(old.quantity, old.product_id);
      }

      db.prepare('DELETE FROM order_items WHERE order_id = ?').run(id);

      let newSubtotal = 0;
      let newExtraTotal = 0;
      const prodStmt = db.prepare(
        'SELECT id, shop_id, is_active, name, sku, unit, price, discount_price, extra_fee FROM products WHERE id = ?'
      );
      const deductTracked = db.prepare(
        'UPDATE products SET stock_quantity = stock_quantity - ?, sales_count = sales_count + ? WHERE id = ? AND is_active = 1 AND stock_quantity >= ?'
      );
      const addSalesOnly = db.prepare(
        'UPDATE products SET sales_count = sales_count + ? WHERE id = ? AND is_active = 1'
      );
      const insertLine = db.prepare(
        `INSERT INTO order_items (order_id, shop_id, product_id, product_name, product_sku, product_unit, unit_price, item_extra_fee, quantity, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const line of parsed.items) {
        const prod = prodStmt.get(line.productId) as any;
        if (!prod || prod.is_active !== 1) throw new HttpError(`Product #${line.productId} is unavailable.`, 404);
        if (Number(prod.shop_id) !== Number(order.shop_id)) {
          throw new HttpError('All edited items must belong to the same shop as this order.', 400);
        }
        const unitPrice =
          prod.discount_price !== null && prod.discount_price < prod.price
            ? round2(prod.discount_price)
            : round2(prod.price);
        const extraPerUnit = Math.max(0, round2(Number(prod.extra_fee) || 0));
        const lineExtraFee = round2(extraPerUnit * line.quantity);
        const lineTotal = round2(unitPrice * line.quantity);

        if (stockTrackingEnabled) {
          const r = deductTracked.run(line.quantity, line.quantity, prod.id, line.quantity);
          if (r.changes === 0) throw new HttpError(`Insufficient stock for "${prod.name}".`, 409);
        } else {
          const r = addSalesOnly.run(line.quantity, prod.id);
          if (r.changes === 0) throw new HttpError(`Product "${prod.name}" is unavailable.`, 409);
        }

        newSubtotal = round2(newSubtotal + lineTotal);
        newExtraTotal = round2(newExtraTotal + lineExtraFee);
        insertLine.run(
          id,
          order.shop_id,
          prod.id,
          prod.name,
          prod.sku,
          prod.unit,
          unitPrice,
          lineExtraFee,
          line.quantity,
          lineTotal
        );
      }

      // Keep non-item service fees and the original delivery charge, while
      // recalculating product handling fees, tax, commission and seller net.
      const nonItemServiceFees = Math.max(0, round2(Number(order.service_fee || 0) - oldExtraTotal));
      const newServiceFee = round2(nonItemServiceFees + newExtraTotal);
      const discount = Math.min(Math.max(0, Number(order.discount_amount || 0)), newSubtotal);
      const taxable = Math.max(0, round2(newSubtotal - discount));
      const previousTaxable = Math.max(0, round2(Number(order.subtotal || 0) - Number(order.discount_amount || 0)));
      // Preserve the tax and commission rates originally applied to this order.
      // A later admin settings change must not rewrite the historical contract.
      const effectiveTaxRate = previousTaxable > 0
        ? Math.max(0, Math.min(100, (Number(order.tax_amount || 0) / previousTaxable) * 100))
        : Math.max(0, Number(settings.tax_rate) || 0);
      const newTax = effectiveTaxRate > 0 ? round2((taxable * effectiveTaxRate) / 100) : 0;
      const newTotal = round2(taxable + newTax + newServiceFee + Number(order.delivery_charge || 0));
      const shop = db.prepare('SELECT is_official, commission_rate FROM shops WHERE id = ?').get(order.shop_id) as
        | {is_official: number; commission_rate: number}
        | undefined;
      if (!shop) throw new HttpError('The order shop could not be found.', 409);
      const commissionRate = previousTaxable > 0
        ? Math.max(0, Math.min(100, (Number(order.platform_commission || 0) / previousTaxable) * 100))
        : Math.max(0, Math.min(100, Number(shop.commission_rate) || 0));
      const newCommission = shop.is_official === 1 ? 0 : round2((taxable * commissionRate) / 100);
      const newSellerNet = round2(Math.max(0, newTotal - newCommission));

      db.prepare(
        `UPDATE orders
         SET subtotal = ?, discount_amount = ?, service_fee = ?, tax_amount = ?, total_amount = ?,
             platform_commission = ?, seller_net_amount = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(newSubtotal, discount, newServiceFee, newTax, newTotal, newCommission, newSellerNet, id);

      db.prepare(
        `INSERT INTO order_status_history (order_id, status, note, changed_by)
         VALUES (?, ?, 'Order items and totals adjusted by admin', ?)`
      ).run(id, order.status, admin.name);
    }

    logAdminAction(
      admin,
      'EDIT_ORDER',
      'order',
      order.order_number,
      'Updated order notes/items'
    );
  });
  tx.immediate();

  res.json({ok: true});
}

const customersQuerySchema = z.object({
  search: z.string().trim().optional(),
  filter: z.enum(['all', 'active', 'repeat', 'blocked']).default('all'),
  sort: z.enum(['recent', 'active', 'orders', 'spent']).default('recent'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(15),
});

export async function listCustomers(req: Request, res: Response): Promise<void> {
  const query = customersQuerySchema.parse(req.query);
  const result = await identityRepository.listAdminCustomers(query);
  res.json(result);
}

export function getCustomerOrders(req: Request, res: Response): void {
  const customerId = parsePositiveIntId(req.params.id);
  if (!customerId) throw new HttpError('Invalid customer ID.', 400);

  const customer = db
    .prepare(
      `SELECT id, name, email, phone, is_blocked, created_at, last_active_at, COALESCE(login_count, 0) as login_count
       FROM users WHERE id = ? AND role = 'customer'`
    )
    .get(customerId);
  if (!customer) throw new HttpError('Customer not found.', 404);

  const orders = db
    .prepare(
      `SELECT id, order_number, status, total_amount, cash_collected,
              delivery_zone_name, delivery_time_slot, created_at
       FROM orders WHERE user_id = ? ORDER BY created_at DESC`
    )
    .all(customerId);

  res.json({customer, orders});
}

export async function toggleCustomerBlock(req: Request, res: Response): Promise<void> {
  const customerId = parsePositiveIntId(req.params.id);
  if (!customerId) throw new HttpError('Invalid customer ID.', 400);
  const {is_blocked} = z.object({is_blocked: z.boolean()}).parse(req.body);
  const result = await identityRepository.setCustomerBlocked({
    id: customerId,
    isBlocked: is_blocked,
    actor: {id: req.adminUser!.id, name: req.adminUser!.name},
    now: new Date().toISOString(),
  });
  if (!result.ok) throw new HttpError('Customer not found.', 404);
  res.json({ok: true, revokedSessions: result.revokedSessions || 0});
}

export async function generateCustomerResetToken(req: Request, res: Response): Promise<void> {
  const customerId = parsePositiveIntId(req.params.id);
  if (!customerId) throw new HttpError('Invalid customer ID.', 400);

  const {raw, hash} = generateResetToken();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const result = await identityRepository.createCustomerResetToken({
    id: customerId,
    tokenHash: hash,
    expiresAt,
    actor: {id: req.adminUser!.id, name: req.adminUser!.name},
    now: new Date().toISOString(),
  });
  if (!result.ok) throw new HttpError('Customer not found.', 404);
  // This response contains a one-time credential. Never allow browsers or
  // intermediary caches to persist it.
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.json({
    resetToken: raw,
    resetPath: `/auth?mode=reset&token=${raw}`,
    expiresAt,
  });
}

export async function setCustomerTempPassword(
  req: Request,
  res: Response
): Promise<void> {
  const customerId = parsePositiveIntId(req.params.id);
  if (!customerId) throw new HttpError('Invalid customer ID.', 400);

  const {tempPassword} = z
    .object({
      tempPassword: z
        .string()
        .min(8, 'Temporary password must be at least 8 characters.')
        .max(128)
        .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
          message: 'Temporary password must include at least one letter and one number.',
        }),
    })
    .parse(req.body);

  const hash = await bcrypt.hash(tempPassword, 12);
  const result = await identityRepository.setCustomerPassword({
    id: customerId,
    passwordHash: hash,
    actor: {id: req.adminUser!.id, name: req.adminUser!.name},
    now: new Date().toISOString(),
  });
  if (!result.ok) throw new HttpError('Customer not found.', 404);
  res.json({ok: true, revokedSessions: result.revokedSessions || 0});
}
