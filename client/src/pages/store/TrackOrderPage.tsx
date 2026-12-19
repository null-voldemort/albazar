import {Package, Search} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatDateTime, formatMoney, ORDER_STATUS_META} from '../../lib/format';
import {normalizeMarketplacePhone} from '../../lib/phone';
import type {OrderRecord} from '../../types';

export function TrackOrderPage() {
  const [searchParams] = useSearchParams();
  const {settings, lang, t} = useStore();

  const [orderNumber, setOrderNumber] = useState(
    searchParams.get('orderNumber') || ''
  );
  const [phone, setPhone] = useState('');
  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const num = searchParams.get('orderNumber');
    if (num) setOrderNumber(num);
  }, [searchParams]);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setOrder(null);
    const normalized = normalizeMarketplacePhone(phone) || phone.trim();
    try {
      const res = await apiFetch<{order: OrderRecord}>(
        `/api/orders/track?orderNumber=${encodeURIComponent(
          orderNumber.trim()
        )}&phone=${encodeURIComponent(normalized)}`
      );
      setOrder(res.order);
    } catch (err: any) {
      setError(err?.message || 'No order matched that order number and phone number.');
    } finally {
      setLoading(false);
    }
  };

  const statusMeta = order ? ORDER_STATUS_META[order.status] : null;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-heading">
          {t('trackOrderTitle')}
        </h1>
        <p className="text-sm text-muted">
          {t('trackOrderSubtitle')}
        </p>
      </div>

      <form
        onSubmit={handleTrack}
        className="theme-card p-6 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end"
      >
        <div className="sm:col-span-5">
          <label
            htmlFor="track-number"
            className="block text-xs font-medium text-text mb-1.5"
          >
            {t('orderNumber')}
          </label>
          <input
            id="track-number"
            required
            value={orderNumber}
            onChange={(e) => setOrderNumber(e.target.value)}
            placeholder="ALB-261214-A1B2C3D4"
            className="w-full px-3.5 py-2.5 text-sm font-mono uppercase border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none"
          />
        </div>
        <div className="sm:col-span-4">
          <label
            htmlFor="track-phone"
            className="block text-xs font-medium text-text mb-1.5"
          >
            {t('mobileNumber')}
          </label>
          <input
            id="track-phone"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="01XXXXXXXXX or +1..."
            className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none"
          />
        </div>
        <div className="sm:col-span-3">
          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-btn bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 cursor-pointer"
          >
            <Search className="w-4 h-4" />
            <span>{loading ? 'Checking...' : t('checkStatus')}</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="p-4 rounded-btn border border-rose-200 bg-rose-50 text-sm text-rose-800">
          {error}
        </div>
      )}

      {order && (
        <div className="theme-card p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
            <div className="flex items-center gap-3">
              <Package className="w-6 h-6 text-primary" />
              <div>
                <p className="font-mono text-base font-bold text-heading">
                  {order.order_number}
                </p>
                <p className="text-xs text-muted">
                  Placed {formatDateTime(order.created_at)}
                  {order.shop_name ? ` · Shop: ${order.shop_name}` : ''}
                </p>
              </div>
            </div>
            {statusMeta && (
              <p className={`text-sm font-semibold ${statusMeta.textClass}`}>
                Status: {statusMeta.label}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-muted">Delivering To</p>
              <p className="font-medium text-heading">{order.customer_name}</p>
              <p className="text-text">{order.delivery_address}</p>
              <p className="text-xs text-muted mt-0.5">
                Area: {order.delivery_zone_name}
              </p>
              {order.delivery_time_slot && (
                <p className="text-xs text-primary font-medium mt-0.5">
                  Slot: {order.delivery_time_slot}
                </p>
              )}
            </div>
            <div>
              <p className="text-xs text-muted">Payment</p>
              <p className="font-medium text-heading">{order.payment_method}</p>
              <p className="font-mono text-base font-bold text-heading tabular-nums mt-0.5">
                {formatMoney(order.total_amount, settings, lang)}
              </p>
              {(order.service_fee ?? 0) > 0 && (
                <p className="text-xs text-muted font-mono tabular-nums">
                  Includes service fee {formatMoney(order.service_fee || 0, settings, lang)}
                </p>
              )}
              <p className="text-xs text-muted">
                {order.cash_collected ? 'Cash collected' : 'Due upon delivery'}
              </p>
            </div>
          </div>

          {order.history && order.history.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-border">
              <h2 className="text-xs font-semibold text-heading">
                Status Timeline
              </h2>
              <ol className="space-y-2.5">
                {order.history.map((h, idx) => (
                  <li key={idx} className="flex items-start justify-between gap-4 text-sm">
                    <div>
                      <span className="font-medium text-heading">
                        {ORDER_STATUS_META[h.status]?.label || h.status}
                      </span>
                      {h.note && (
                        <span className="text-muted"> — {h.note}</span>
                      )}
                    </div>
                    <span className="text-xs text-muted shrink-0 tabular-nums">
                      {formatDateTime(h.created_at)}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {order.items && order.items.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-border">
              <h2 className="text-xs font-semibold text-heading">Items</h2>
              <div className="divide-y divide-border">
                {order.items.map((item, idx) => (
                  <div key={idx} className="py-2 flex justify-between text-sm">
                    <span>
                      {item.product_name} × {item.quantity} ({item.product_unit})
                    </span>
                    <span className="font-mono tabular-nums font-medium text-heading">
                      {formatMoney(item.line_total, settings, lang)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
