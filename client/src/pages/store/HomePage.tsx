import {ArrowRight, ChevronLeft, ChevronRight, MapPin, ShieldCheck, Store, Truck} from 'lucide-react';
import {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {BroadcastModal} from '../../components/common/BroadcastModal';
import {MediaImage} from '../../components/common/MediaImage';
import {ProductCard} from '../../components/common/ProductCard';
import {ProductCardSkeleton} from '../../components/common/Skeleton';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney} from '../../lib/format';
import type {Product} from '../../types';

export function HomePage() {
  const {banners, categories, shops, settings, lang, t} = useStore();
  const [heroIdx, setHeroIdx] = useState(0);
  const [activeTab, setActiveTab] = useState<'featured' | 'newest' | 'offers'>('featured');
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);

  const heroBanners = banners.filter((b) => b.section === 'hero');
  const promoBanner = banners.find((b) => b.section === 'featured');
  const parentCategories = categories.filter((c) => !c.parent_id);

  useEffect(() => {
    if (heroBanners.length <= 1) return;
    const timer = setInterval(() => {
      setHeroIdx((i) => (i + 1) % heroBanners.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [heroBanners.length]);

  useEffect(() => {
    let cancelled = false;
    setLoadingProducts(true);

    const params = new URLSearchParams({limit: '8'});
    if (activeTab === 'featured') params.set('featured', 'true');
    if (activeTab === 'offers') params.set('offers', 'true');
    if (activeTab === 'newest') params.set('sort', 'newest');

    apiFetch<{items: Product[]}>(`/api/store/products?${params.toString()}`)
      .then((res) => {
        if (!cancelled) setProducts(res.items);
      })
      .catch(() => {
        if (!cancelled) setProducts([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingProducts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  const currentHero = heroBanners[heroIdx] || {
    title: 'Fresh groceries, delivered to your doorstep.',
    subtitle:
      'Order rice, dal, cooking oil, fresh vegetables, fish, meat, and daily essentials with reliable Cash on Delivery.',
    cta_text: 'Shop Fresh Market',
    cta_link: '/shop',
    image_url: '/src/assets/images/hero_market_unbranded.jpg',
  };

  return (
    <div className="store-home space-y-14 pb-10">
      {/* 1. Storefront Hero */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7">
        <div className="ab-home-hero">
          <div className="ab-home-hero-copy flex flex-col gap-7">
            <div className="space-y-4">
              <p className="text-xs font-semibold text-primary tracking-wide">
                {settings.store_name || 'Al Bazar'} · {t('cashOnDelivery')}
              </p>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-heading leading-[1.12]">
                {currentHero.title}
              </h1>
              <p className="text-base text-muted leading-relaxed max-w-lg">
                {currentHero.subtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <Link
                to={currentHero.cta_link || '/shop'}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-btn bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap shrink-0"
              >
                <span>{currentHero.cta_text || t('shopAll')}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/track-order"
                className="inline-flex items-center gap-2 px-4 py-3 text-sm font-medium text-text hover:text-primary transition-colors whitespace-nowrap shrink-0"
              >
                {t('trackOrder')}
              </Link>
            </div>

            {heroBanners.length > 1 && (
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    setHeroIdx(
                      (i) => (i - 1 + heroBanners.length) % heroBanners.length
                    )
                  }
                  aria-label="Previous hero slide"
                  className="p-1.5 rounded-btn border border-border bg-bg text-muted hover:text-heading cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono tabular-nums text-muted px-1">
                  {heroIdx + 1} / {heroBanners.length}
                </span>
                <button
                  type="button"
                  onClick={() => setHeroIdx((i) => (i + 1) % heroBanners.length)}
                  aria-label="Next hero slide"
                  className="p-1.5 rounded-btn border border-border bg-bg text-muted hover:text-heading cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="ab-home-hero-media aspect-[16/10] lg:aspect-auto min-h-[260px]">
            <MediaImage
              src={currentHero.image_url}
              alt={currentHero.title}
              eager
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* 1b. Global Marketplace Shops & Seller Invitation */}
      {shops.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-heading">
                {t('globalShops')}
              </h2>
              <p className="text-sm text-muted mt-1">
                Shop directly from Al Bazar Official stores and approved global vendors.
              </p>
            </div>
            <div className="flex items-center gap-4 text-sm font-medium shrink-0">
              <Link to="/shops" className="text-primary hover:underline">
                View all shops →
              </Link>
              <Link
                to="/seller"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-btn border border-border bg-bg text-heading hover:bg-surface transition-colors"
              >
                <Store className="w-3.5 h-3.5 text-primary" />
                <span>Open a Shop</span>
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {shops.slice(0, 6).map((shop) => (
              <Link
                key={shop.id}
                to={`/shop/${shop.slug}`}
                className="group theme-card ab-shop-card p-4 flex items-center gap-4"
              >
                <div className="w-14 h-14 rounded-btn border border-border bg-surface-alt overflow-hidden shrink-0 flex items-center justify-center p-1">
                  {shop.logo_url ? (
                    <img
                      src={shop.logo_url}
                      alt={shop.name}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <Store className="w-6 h-6 text-muted" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-bold text-heading group-hover:text-primary truncate">
                      {shop.name}
                    </h3>
                    {(shop.is_official === 1 || shop.is_verified === 1) && (
                      <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-muted flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span>
                      {shop.city}, {shop.country}
                    </span>
                    <span>·</span>
                    <span>{shop.product_count ?? 0} items</span>
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 2. Shop by Category */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-5">
        <div className="ab-section-heading flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-heading">
              {t('shopByCategory')}
            </h2>
            <p className="text-sm text-muted mt-1">
              {t('browseCategoriesDesc')}
            </p>
          </div>
          <Link
            to="/shop"
            className="text-sm font-medium text-primary hover:underline whitespace-nowrap shrink-0"
          >
            {t('viewAllCategories')} →
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3 sm:gap-4">
          {parentCategories.map((cat) => (
            <Link
              key={cat.id}
              to={`/shop?category=${cat.slug}`}
              className="group theme-card ab-category-card flex flex-col"
            >
              <div className="ab-category-image bg-surface-alt overflow-hidden">
                <MediaImage
                  src={cat.image_url}
                  alt={cat.name}
                  fallbackLabel={cat.name}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              </div>
              <div className="px-3.5 py-3 bg-white">
                <p className="text-sm font-semibold text-heading group-hover:text-primary truncate">
                  {cat.name}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 3. Curated Storefront Collection (Featured / New Arrivals / Offers) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-5">
        <div className="ab-section-heading flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-heading">
              {activeTab === 'featured'
                ? t('featuredPicks')
                : activeTab === 'newest'
                ? t('freshArrivals')
                : t('specialOffers')}
            </h2>
            <p className="text-sm text-muted mt-0.5">
              {activeTab === 'featured'
                ? t('featuredPicksDesc')
                : activeTab === 'newest'
                ? t('freshArrivalsDesc')
                : t('specialOffersDesc')}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Collection view"
            className="ab-collection-tabs inline-flex items-center gap-1 self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'featured'}
              onClick={() => setActiveTab('featured')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-btn whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'featured'
                  ? 'bg-bg text-heading shadow-xs'
                  : 'text-muted hover:text-heading'
              }`}
            >
              {t('featuredPicks')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'newest'}
              onClick={() => setActiveTab('newest')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-btn whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'newest'
                  ? 'bg-bg text-heading shadow-xs'
                  : 'text-muted hover:text-heading'
              }`}
            >
              {t('freshArrivals')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'offers'}
              onClick={() => setActiveTab('offers')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-btn whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'offers'
                  ? 'bg-bg text-heading shadow-xs'
                  : 'text-muted hover:text-heading'
              }`}
            >
              {t('offers')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
          {loadingProducts
            ? Array.from({length: 8}).map((_, i) => <ProductCardSkeleton key={i} />)
            : products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
        </div>

        <div className="pt-2 flex justify-center">
          <Link
            to={activeTab === 'offers' ? '/shop?offers=true' : '/shop'}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-btn border border-border text-sm font-medium text-heading hover:bg-surface transition-colors"
          >
            {t('shopAll')}
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* 4. Secondary Delivery & Savings Story Banner */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 rounded-[24px] overflow-hidden border border-primary/10 bg-primary text-primary-contrast items-stretch shadow-[var(--ab-shadow-soft)]">
          <div className="lg:col-span-6 p-7 sm:p-10 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-xs opacity-90 font-medium">
                <Truck className="w-4 h-4" />
                <span>{t('cashOnDelivery')}</span>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold leading-tight">
                {promoBanner?.title || 'Weekly Pantry & Essential Savings'}
              </h2>
              <p className="text-sm sm:text-base opacity-90 leading-relaxed max-w-md">
                {promoBanner?.subtitle ||
                  `Order without an account or sign in for faster reorders. Free delivery on qualifying baskets over ${formatMoney(
                    settings.free_delivery_global_min || 1500,
                    settings,
                    lang
                  )}.`}
              </p>
            </div>
            <div>
              <Link
                to={promoBanner?.cta_link || '/shop?offers=true'}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-btn bg-bg text-heading text-sm font-semibold hover:bg-surface transition-colors"
              >
                {promoBanner?.cta_text || t('seeAllOffers')}
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
          <div className="lg:col-span-6 aspect-[16/10] lg:aspect-auto min-h-[220px]">
            <MediaImage
              src={
                promoBanner?.image_url ||
                '/src/assets/images/cat_fresh_produce_1797259793442.jpg'
              }
              alt={promoBanner?.title || 'Grocery delivery bag'}
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </section>
      <div className="!mt-0">
        <BroadcastModal />
      </div>
    </div>
  );
}
