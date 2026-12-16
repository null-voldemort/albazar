import {CheckCircle2, PackageCheck, Printer, Store} from 'lucide-react';
import {Link, useLocation, useParams} from 'react-router-dom';
import {BrandLogo} from '../../components/common/BrandLogo';
import {useStore} from '../../context/StoreContext';
import {formatMoney} from '../../lib/format';

export function OrderConfirmationPage() {
  const {orderNumber} = useParams<{orderNumber: string}>();
  const location = useLocation();
  const {settings, lang, t} = useStore();
  const state = (location.state as any) || {};
  const singleOrder = state.order;
  const orders: any[] =
    Array.isArray(state.orders) && state.orders.length > 0
      ? state.orders
      : singleOrder
      ? [singleOrder]
      : [];
  const batchNumber: string = state.batchNumber || '';

  const combinedTotal = orders.reduce(
    (sum, o) => sum + (Number(o.totalAmount) || 0),
    0
  );

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      <div className="rounded-card border border-primary/30 bg-primary-soft p-6 sm:p-8 space-y-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-primary/15 pb-4">
          <BrandLogo heightClass="h-11" />
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-btn border border-border bg-bg text-xs font-semibold text-heading hover:bg-surface cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Receipt
          </button>
        </div>

        <div className="flex items-center gap-3">
          <CheckCircle2 className="w-8 h-8 text-primary shrink-0" />
          <div>
            <p className="text-xs font-medium text-primary">
              Order Received · {orders[0]?.paymentMethod || t('cashOnDelivery')}
            </p>
            <h1 className="font-display text-2xl font-bold text-heading">
              {orders.length > 1
                ? `${orders.length} Shop Orders Confirmed`
                : `Order #${orderNumber} Confirmed`}
            </h1>
            {batchNumber && (
              <p className="text-xs font-mono text-muted mt-0.5">
                Checkout Batch: {batchNumber} · Combined Total:{' '}
                {formatMoney(combinedTotal, settings, lang)}
              </p>
            )}
          </div>
        </div>

        <p className="text-sm text-muted leading-relaxed">
          Thank you for shopping with {settings.store_name || 'Al Bazar'}. Save your
          order number(s) below to track delivery progress anytime.
        </p>

        <div className="flex flex-wrap gap-3 pt-2">
          <Link
            to={`/track-order?orderNumber=${encodeURIComponent(orderNumber || '')}`}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-btn bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover"
          >
            <PackageCheck className="w-4 h-4" />
            Track Order Status
          </Link>
          <Link
            to="/shop"
            className="px-5 py-2.5 rounded-btn border border-border bg-bg text-sm font-medium text-heading hover:bg-surface"
          >
            {t('continueShopping')}
          </Link>
        </div>
      </div>

      {orders.map((order) => (
        <div key={order.orderNumber} className="theme-card p-6 sm:p-8 space-y-5">
          <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
            <div>
              <BrandLogo heightClass="h-10" className="mb-2" />
              <h2 className="font-display text-lg font-bold text-heading">
                Order Receipt #{order.orderNumber || orderNumber}
              </h2>
              <p className="text-xs font-medium text-primary flex items-center gap-1 mt-0.5">
                <Store className="w-3.5 h-3.5" />
                <span>Sold by {order.shopName || 'Al Bazar Official'}</span>
              </p>
            </div>
            <div className="text-right border border-border rounded-btn px-3 py-2 bg-surface">
              <p className="text-[11px] uppercase tracking-wide text-muted font-semibold">
                {order.paymentMethod || 'Cash on Delivery'}
              </p>
              <p className="font-mono text-base font-bold text-heading tabular-nums">
                {formatMoney(order.totalAmount, settings, lang)}
              </p>
            </div>
          </div>

          {order.paymentMethod === 'Bank Transfer' && <div className="rounded-lg border border-primary/25 bg-primary-soft p-4 space-y-2">
            <p className="text-sm font-semibold text-heading">Bank transfer instructions</p>
            <p className="text-xs text-muted whitespace-pre-wrap">{settings.bank_transfer_instructions || 'Sign in to your account to view the payment request and submit your transfer reference.'}</p>
            <p className="text-xs text-muted">After completing the transfer, open your account, select this order and submit the transaction reference for verification. Dispatch is not available until payment is verified.</p>
            <Link to="/account" className="inline-flex text-xs font-semibold text-primary hover:underline">Open my account</Link>
          </div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-text border-b border-border pb-4">
            <div>
              <p className="text-xs text-muted">Customer</p>
              <p className="font-medium text-heading">{order.customerName}</p>
              <p className="font-mono text-xs">{order.customerPhone}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Service / Delivery Location</p>
              <p className="font-medium text-heading">{order.deliveryZoneName}</p>
              <p className="text-xs text-muted">{order.deliveryAddress}</p>
              {order.deliveryTimeSlot && (
                <p className="text-xs text-primary font-medium mt-1">
                  Slot: {order.deliveryTimeSlot}
                </p>
              )}
            </div>
          </div>

          <div className="divide-y divide-border">
            {order.items?.map((item: any, idx: number) => (
              <div key={idx} className="py-2 flex justify-between text-sm">
                <span>
                  {item.productName} × {item.quantity}{' '}
                  <span className="text-xs text-muted">({item.productUnit})</span>
                </span>
                <span className="font-mono tabular-nums font-medium text-heading">
                  {formatMoney(item.lineTotal, settings, lang)}
                </span>
              </div>
            ))}
          </div>

          <div className="border-t border-border pt-3 space-y-1.5 text-sm">
            <div className="flex justify-between text-muted">
              <span>{t('subtotal')}</span>
              <span className="font-mono tabular-nums">
                {formatMoney(order.subtotal, settings, lang)}
              </span>
            </div>
            {order.discountAmount > 0 && (
              <div className="flex justify-between text-primary">
                <span>{t('discount')}</span>
                <span className="font-mono tabular-nums">
                  −{formatMoney(order.discountAmount, settings, lang)}
                </span>
              </div>
            )}
            {order.serviceFee > 0 && (
              <div className="flex justify-between text-muted">
                <span>{t('serviceFees')}</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(order.serviceFee, settings, lang)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-muted">
              <span>{t('deliveryCharge')}</span>
              <span className="font-mono tabular-nums">
                {order.deliveryCharge === 0
                  ? t('freeDelivery')
                  : formatMoney(order.deliveryCharge, settings, lang)}
              </span>
            </div>
            <div className="flex justify-between font-bold text-heading text-base pt-2 border-t border-border">
              <span>Cash Due on Delivery</span>
              <span className="font-mono tabular-nums">
                {formatMoney(order.totalAmount, settings, lang)}
              </span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
