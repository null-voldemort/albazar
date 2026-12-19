import {ArrowUpRight, Plus} from 'lucide-react';
import {Link} from 'react-router-dom';
import {useCart} from '../../context/CartContext';
import {useStore} from '../../context/StoreContext';
import {formatMoney, getEffectivePrice} from '../../lib/format';
import type {Product} from '../../types';
import {MediaImage} from './MediaImage';

export function ProductCard({product}: {product: Product}) {
  const {settings, lang, t} = useStore();
  const {addItem} = useCart();

  const effective = getEffectivePrice(product.price, product.discount_price);
  const hasDiscount =
    product.discount_price !== null && product.discount_price < product.price;
  const outOfStock = settings.stock_tracking_enabled !== 'false' && product.stock_quantity <= 0;
  const primaryImage = product.primary_image || product.images?.[0]?.image_url || '';

  return (
    <article className="ab-product-card group">
      <Link
        to={`/product/${product.slug}`}
        className="ab-product-media"
        aria-label={`View ${product.name}`}
      >
        <MediaImage
          src={primaryImage}
          alt={product.name}
          fallbackLabel={product.name}
          className="w-full h-full object-cover"
        />
        {hasDiscount && <span className="ab-product-offer">Special offer</span>}
        {outOfStock && (
          <span className="absolute bottom-3 left-3 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold text-rose-700 shadow-sm">
            {t('outOfStock')}
          </span>
        )}
        <span className="absolute bottom-3 right-3 grid size-8 place-items-center rounded-full bg-white/95 text-primary shadow-sm opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <ArrowUpRight className="size-4" />
        </span>
      </Link>

      <div className="ab-product-body">
        <div className="min-w-0">
          <div className="ab-product-meta mb-1.5 flex items-center gap-1.5 truncate">
            <span className="truncate">{product.category_name || 'Al Bazar'}</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">{product.unit}</span>
          </div>
          <Link to={`/product/${product.slug}`} className="ab-product-name hover:text-primary transition-colors">
            {product.name}
          </Link>
          {product.shop_name && product.shop_slug && (
            <Link
              to={`/shop/${product.shop_slug}`}
              className="mt-1.5 inline-block max-w-full truncate text-[11px] font-medium text-muted hover:text-primary"
            >
              {product.shop_name}
              {product.shop_is_official === 1 ? ' · Official store' : ''}
            </Link>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          <div className="min-w-0">
            <p className="ab-product-price tabular-nums">{formatMoney(effective, settings, lang)}</p>
            {hasDiscount && (
              <p className="mt-0.5 text-[11px] text-muted line-through tabular-nums">
                {formatMoney(product.price, settings, lang)}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={outOfStock}
            onClick={() => addItem(product, 1)}
            aria-label={outOfStock ? `${product.name} is out of stock` : `Add ${product.name} to cart`}
            className={`ab-product-add inline-flex shrink-0 items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              outOfStock
                ? 'bg-surface-alt text-muted cursor-not-allowed'
                : 'bg-primary text-primary-contrast hover:bg-primary-hover'
            }`}
          >
            {outOfStock ? t('outOfStock') : <><Plus className="size-3.5" />{lang === 'bn' ? 'যোগ করুন' : 'Add'}</>}
          </button>
        </div>
      </div>
    </article>
  );
}
