import {Minus, Plus, ShoppingBag, Trash2, X} from 'lucide-react';
import {Link, useNavigate} from 'react-router-dom';
import {useCart} from '../../context/CartContext';
import {useStore} from '../../context/StoreContext';
import {formatMoney, getEffectivePrice} from '../../lib/format';
import {MediaImage} from '../common/MediaImage';

export function CartDrawer() {
  const {items, isOpen, closeCart, updateQuantity, removeItem, subtotal} = useCart();
  const {settings, lang, t} = useStore();
  const navigate = useNavigate();

  if (!isOpen) return null;

  const globalFreeMin = Number(settings.free_delivery_global_min) || 0;
  const remainingForFree = Math.max(0, globalFreeMin - subtotal);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex justify-end no-print"
      onClick={closeCart}
    >
      <aside
        aria-label="Shopping cart"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-bg h-full flex flex-col shadow-2xl border-l border-border"
      >
        <div className="px-6 py-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-primary" />
            <h2 className="font-display text-lg font-semibold text-heading">
              {t('yourCart')}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeCart}
            aria-label="Close cart drawer"
            className="p-2 text-muted hover:text-heading cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {globalFreeMin > 0 && items.length > 0 && (
          <div className="px-6 py-2.5 bg-primary-soft border-b border-border text-xs text-heading">
            {remainingForFree > 0 ? (
              <span>
                Add{' '}
                <strong className="font-mono tabular-nums text-primary">
                  {formatMoney(remainingForFree, settings, lang)}
                </strong>{' '}
                more for free standard delivery.
              </span>
            ) : (
              <span className="font-medium text-primary">
                Your basket qualifies for free delivery across all zones.
              </span>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-6 py-4 divide-y divide-border">
          {items.length === 0 ? (
            <div className="py-16 text-center space-y-4">
              <ShoppingBag className="w-10 h-10 text-muted/40 mx-auto" strokeWidth={1.5} />
              <div className="space-y-1">
                <p className="text-base font-medium text-heading">
                  {t('emptyCart')}
                </p>
                <p className="text-sm text-muted">
                  {t('emptyCartHint')}
                </p>
              </div>
              <Link
                to="/shop"
                onClick={closeCart}
                className="inline-block px-5 py-2.5 rounded-btn bg-primary text-primary-contrast text-sm font-medium hover:bg-primary-hover transition-colors"
              >
                {t('browseProducts')}
              </Link>
            </div>
          ) : (
            items.map((item) => {
              const unitPrice = getEffectivePrice(item.price, item.discountPrice);
              return (
                <div key={item.productId} className="py-4 flex gap-3.5">
                  <Link
                    to={`/product/${item.slug}`}
                    onClick={closeCart}
                    className="w-20 h-20 rounded-btn overflow-hidden bg-surface-alt shrink-0"
                  >
                    <MediaImage
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-full h-full object-cover"
                    />
                  </Link>
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          to={`/product/${item.slug}`}
                          onClick={closeCart}
                          className="text-sm font-semibold text-heading line-clamp-1 hover:text-primary"
                        >
                          {item.name}
                        </Link>
                        <p className="text-xs text-muted">
                          {item.unit} ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatMoney(unitPrice, settings, lang)}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(item.productId)}
                        aria-label={`Remove ${item.name}`}
                        className="text-muted hover:text-rose-600 p-1 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <div className="inline-flex items-center border border-border rounded-btn">
                        <button
                          type="button"
                          onClick={() =>
                            updateQuantity(item.productId, item.quantity - 1)
                          }
                          aria-label="Decrease quantity"
                          className="p-1.5 text-text hover:bg-surface cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-3 text-xs font-mono font-medium tabular-nums text-heading">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateQuantity(item.productId, item.quantity + 1)
                          }
                          aria-label="Increase quantity"
                          className="p-1.5 text-text hover:bg-surface cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="text-sm font-mono font-semibold tabular-nums text-heading">
                        {formatMoney(unitPrice * item.quantity, settings, lang)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {items.length > 0 && (
          <div className="px-6 py-4 border-t border-border bg-surface space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted">{t('subtotal')}</span>
              <span className="font-mono font-semibold tabular-nums text-heading">
                {formatMoney(subtotal, settings, lang)}
              </span>
            </div>
            <p className="text-xs text-muted">
              {t('cashOnDelivery')} · Delivery fee calculated by area at checkout
            </p>
            <button
              type="button"
              onClick={() => {
                closeCart();
                navigate('/checkout');
              }}
              className="w-full py-3 rounded-btn bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover transition-colors cursor-pointer"
            >
              {t('proceedToCheckout')}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
