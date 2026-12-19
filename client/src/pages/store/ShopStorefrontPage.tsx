import {ArrowLeft, Globe2, MapPin, ShieldCheck, Star, Truck} from 'lucide-react';
import {useEffect, useState} from 'react';
import {Link, useParams} from 'react-router-dom';
import {MediaImage} from '../../components/common/MediaImage';
import {ProductCard} from '../../components/common/ProductCard';
import {SearchInput} from '../../components/common/SearchInput';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney} from '../../lib/format';
import type {Category, Product, Shop, ShopFee, ShopServiceLocation} from '../../types';

interface ShopDetailResponse {
  shop: Shop;
  categories: Category[];
  locations: ShopServiceLocation[];
  fees: ShopFee[];
  products: Product[];
}

export function ShopStorefrontPage() {
  const {slug} = useParams<{slug: string}>();
  const {settings, lang} = useStore();
  const [data, setData] = useState<ShopDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeCategory, setActiveCategory] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const params = new URLSearchParams();
    if (activeCategory) params.set('category', activeCategory);
    if (search.trim()) params.set('search', search.trim());

    apiFetch<ShopDetailResponse>(
      `/api/store/shops/${encodeURIComponent(slug || '')}?${params.toString()}`
    )
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Shop not found.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [slug, activeCategory, search]);

  if (loading && !data) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-pulse">
        <div className="h-48 bg-surface-alt rounded-card" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div className="h-64 bg-surface-alt rounded-card" />
          <div className="h-64 bg-surface-alt rounded-card" />
          <div className="h-64 bg-surface-alt rounded-card" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-heading">
          {error || 'Shop unavailable'}
        </h1>
        <Link
          to="/shops"
          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Global Shops
        </Link>
      </div>
    );
  }

  const {shop, categories, locations, fees, products} = data;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-8">
      <div className="flex items-center justify-between gap-4">
        <Link
          to="/shops"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-heading"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          All Marketplace Shops
        </Link>
        <span className="text-xs text-muted capitalize">
          Reach: {shop.service_scope} shipping
        </span>
      </div>

      {/* Shop Header Card */}
      <section className="theme-card overflow-hidden">
        {shop.banner_url && (
          <div className="h-44 sm:h-56 bg-surface-alt overflow-hidden">
            <MediaImage
              src={shop.banner_url}
              alt={shop.name}
              eager
              className="w-full h-full object-cover"
            />
          </div>
        )}
        <div className="p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            {shop.logo_url && (
              <div className="w-16 h-16 rounded-card border border-border bg-bg overflow-hidden shrink-0 flex items-center justify-center p-1.5">
                <img
                  src={shop.logo_url}
                  alt={shop.name}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-contain"
                />
              </div>
            )}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-primary font-semibold">
                {shop.is_official === 1 ? (
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="w-4 h-4" />
                    Official Al Bazar Flagship Store
                  </span>
                ) : shop.is_verified === 1 ? (
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="w-4 h-4" />
                    Verified Global Seller
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-muted">
                    <Globe2 className="w-3.5 h-3.5" />
                    Approved Marketplace Shop
                  </span>
                )}
                <span className="text-muted font-normal">·</span>
                <span className="text-muted font-normal inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  {shop.city}, {shop.country}
                </span>
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-bold text-heading">
                {shop.name}
              </h1>
              {shop.tagline && <p className="text-sm font-medium text-text">{shop.tagline}</p>}
              {shop.description && (
                <p className="text-xs text-muted max-w-2xl leading-relaxed">
                  {shop.description}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-t lg:border-t-0 lg:border-l border-border pt-4 lg:pt-0 lg:pl-6 shrink-0 text-xs">
            <div>
              <p className="text-muted">Min Order</p>
              <p className="font-mono font-semibold text-heading tabular-nums mt-0.5">
                {shop.min_order_amount > 0
                  ? formatMoney(shop.min_order_amount, settings, lang)
                  : 'No minimum'}
              </p>
            </div>
            <div>
              <p className="text-muted">Handling Fee</p>
              <p className="font-mono font-semibold text-heading tabular-nums mt-0.5">
                {shop.handling_fee > 0
                  ? formatMoney(shop.handling_fee, settings, lang)
                  : 'None'}
              </p>
            </div>
            <div>
              <p className="text-muted">Service Areas</p>
              <p className="font-mono font-semibold text-heading tabular-nums mt-0.5">
                {locations.length} active
              </p>
            </div>
            <div>
              <p className="text-muted">Verified reviews</p>
              <p className="font-semibold text-heading tabular-nums mt-0.5 inline-flex items-center gap-1">
                <Star className="w-3 h-3 fill-amber-400 text-amber-500"/>
                {shop.review_count ? `${Number(shop.average_rating ?? 0).toFixed(1)} · ${shop.review_count}` : 'No ratings yet'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Delivery Locations & Shop Fees Info */}
      {(locations.length > 0 || fees.length > 0) && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 theme-card p-5 space-y-3">
            <h2 className="text-sm font-semibold text-heading flex items-center gap-2">
              <Truck className="w-4 h-4 text-primary" />
              <span>Service Locations & Delivery Fees</span>
            </h2>
            {locations.length === 0 ? (
              <p className="text-xs text-muted">
                Delivery is currently unavailable for this shop. Please contact the seller for assistance.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-border text-muted">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Country / Region</th>
                      <th className="py-2 pr-3 font-medium">Shipping Fee</th>
                      <th className="py-2 pr-3 font-medium">Min Order</th>
                      <th className="py-2 pr-3 font-medium">Free Above</th>
                      <th className="py-2 font-medium">Est. Delivery</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {locations.map((loc) => (
                      <tr key={loc.id}>
                        <td className="py-2 pr-3 font-medium text-heading">
                          {loc.country} · {loc.region_city}
                        </td>
                        <td className="py-2 pr-3 font-mono tabular-nums text-heading">
                          {formatMoney(loc.shipping_fee, settings, lang)}
                        </td>
                        <td className="py-2 pr-3 font-mono tabular-nums text-muted">
                          {loc.min_order_amount > 0
                            ? formatMoney(loc.min_order_amount, settings, lang)
                            : '—'}
                        </td>
                        <td className="py-2 pr-3 font-mono tabular-nums text-primary">
                          {loc.free_shipping_min
                            ? formatMoney(loc.free_shipping_min, settings, lang)
                            : '—'}
                        </td>
                        <td className="py-2 text-muted">{loc.estimated_delivery}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="lg:col-span-4 theme-card p-5 space-y-3">
            <h2 className="text-sm font-semibold text-heading">Shop Service & Handling Fees</h2>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-muted">
                  {shop.handling_fee_label || 'Packaging & Service Fee'}
                </span>
                <span className="font-mono tabular-nums font-medium text-heading">
                  {shop.handling_fee > 0
                    ? formatMoney(shop.handling_fee, settings, lang)
                    : '৳0'}
                </span>
              </div>
              {fees.map((f) => (
                <div key={f.id} className="flex justify-between">
                  <span className="text-muted">{f.name}</span>
                  <span className="font-mono tabular-nums font-medium text-heading">
                    {f.fee_type === 'percentage'
                      ? `${f.amount}%`
                      : formatMoney(f.amount, settings, lang)}
                  </span>
                </div>
              ))}
              {shop.support_phone && (
                <p className="pt-2 border-t border-border text-muted">
                  Support: <span className="font-mono">{shop.support_phone}</span>
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Shop Catalog Filtering & Products */}
      <section className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setActiveCategory('')}
              className={`px-3 py-1.5 rounded-btn text-xs font-medium whitespace-nowrap cursor-pointer ${
                activeCategory === ''
                  ? 'bg-primary text-primary-contrast'
                  : 'bg-surface border border-border text-text hover:text-primary'
              }`}
            >
              All Items
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.slug)}
                className={`px-3 py-1.5 rounded-btn text-xs font-medium whitespace-nowrap cursor-pointer ${
                  activeCategory === cat.slug
                    ? 'bg-primary text-primary-contrast'
                    : 'bg-surface border border-border text-text hover:text-primary'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="w-full md:w-72">
            <SearchInput
              value={search}
              onChange={setSearch}
              onClear={() => setSearch('')}
              placeholder={`Search inside ${shop.name}...`}
              ariaLabel="Search shop products"
              size="sm"
            />
          </div>
        </div>

        {products.length === 0 ? (
          <div className="theme-card p-12 text-center space-y-2">
            <p className="text-base font-semibold text-heading">No products listed yet</p>
            <p className="text-sm text-muted">
              Try clearing your category/search filter or check back soon.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
