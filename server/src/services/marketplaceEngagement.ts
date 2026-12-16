import db from '../db/database.ts';
import {enqueueNotification} from './notifications.ts';

export async function scanMarketplaceProductAlerts(payload: Record<string, unknown>): Promise<{matched: number; queued: number}> {
  const productId = Number(payload.productId);
  if (!Number.isSafeInteger(productId) || productId <= 0) throw new Error('Invalid product alert scan ID.');
  const alertsEnabled = db.prepare("SELECT value FROM settings WHERE key='product_alerts_enabled'").get() as {value:string}|undefined;
  if (alertsEnabled?.value === 'false') return {matched:0,queued:0};
  const product = db.prepare('SELECT id,name,slug,price,discount_price,stock_quantity,is_active FROM products WHERE id=?')
    .get(productId) as {id:number;name:string;slug:string;price:number;discount_price:number|null;stock_quantity:number;is_active:number}|undefined;
  if (!product || product.is_active !== 1) return {matched:0,queued:0};
  const settings = Object.fromEntries((db.prepare('SELECT key,value FROM settings').all() as Array<{key:string;value:string}>).map((r)=>[r.key,r.value]));
  const stockTracking = settings.stock_tracking_enabled !== 'false';
  const available = !stockTracking || product.stock_quantity > 0;
  const effectivePriceMinor = Math.round((product.discount_price !== null && product.discount_price < product.price ? product.discount_price : product.price) * 100);
  const alerts = db.prepare(
    `SELECT a.id,a.user_id,a.alert_type,a.target_price_minor,u.name,u.email,u.phone,
       COALESCE(np.product_alerts_email,1) AS product_alerts_email,
       COALESCE(np.product_alerts_sms,0) AS product_alerts_sms
     FROM customer_product_alerts a JOIN users u ON u.id=a.user_id
     LEFT JOIN customer_notification_preferences np ON np.user_id=a.user_id
     WHERE a.product_id=? AND a.status='active' AND u.is_blocked=0`
  ).all(productId) as Array<{id:number;user_id:number;alert_type:'back_in_stock'|'price_below';target_price_minor:number|null;name:string;email:string|null;phone:string|null;product_alerts_email:number;product_alerts_sms:number}>;
  let matched = 0;
  let queued = 0;
  const symbol = settings.currency_symbol || '৳';
  for (const alert of alerts) {
    const ready = alert.alert_type === 'back_in_stock' ? available : effectivePriceMinor <= Number(alert.target_price_minor || Number.MAX_SAFE_INTEGER);
    if (!ready) continue;
    matched += 1;
    const message = alert.alert_type === 'back_in_stock'
      ? `${product.name} is back in stock. View: /product/${product.slug}`
      : `${product.name} is now within your target price (${symbol}${(effectivePriceMinor / 100).toFixed(2)}). View: /product/${product.slug}`;
    let queuedAny = false;
    if (alert.product_alerts_email && alert.email) {
      queuedAny = Boolean(enqueueNotification({channel:'email',recipient:alert.email,subject:'Your Al Bazar product alert',message,templateCode:'product_alert',idempotencyKey:`product-alert-${alert.id}-email`,preference:{userId:alert.user_id,purpose:'product_alerts'}})) || queuedAny;
    }
    if (alert.product_alerts_sms && alert.phone) {
      queuedAny = Boolean(enqueueNotification({channel:'sms',recipient:alert.phone,subject:'',message,templateCode:'product_alert',idempotencyKey:`product-alert-${alert.id}-sms`,preference:{userId:alert.user_id,purpose:'product_alerts'}})) || queuedAny;
    }
    if (queuedAny) {
      const updated = db.prepare("UPDATE customer_product_alerts SET status='triggered',triggered_at=datetime('now') WHERE id=? AND status='active'").run(alert.id);
      if (updated.changes) queued += 1;
    }
  }
  return {matched,queued};
}
