import {SlidersHorizontal, X} from 'lucide-react';
import {useEffect, useState} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {MediaImage} from '../../components/common/MediaImage';
import {Pagination} from '../../components/common/Pagination';
import {ProductCard} from '../../components/common/ProductCard';
import {SearchInput} from '../../components/common/SearchInput';
import {ProductCardSkeleton} from '../../components/common/Skeleton';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney, getEffectivePrice} from '../../lib/format';
import type {Pagination as PaginationType, Product} from '../../types';
import {Select} from '../../components/common/Select';

export function ProductsPage() {
  const {categories, shops, settings, lang, t} = useStore();
  const [searchParams, setSearchParams] = useSearchParams();

  const category = searchParams.get('category') || '';
  const shop = searchParams.get('shop') || '';
  const search = searchParams.get('search') || '';
  const minPrice = searchParams.get('minPrice') || '';
  const maxPrice = searchParams.get('maxPrice') || '';
  const inStock = searchParams.get('inStock') === 'true';
  const offers = searchParams.get('offers') === 'true';
  const sort = searchParams.get('sort') || 'newest';
  const page = Number(searchParams.get('page')) || 1;

  const [searchInput, setSearchInput] = useState(search);
  const [suggestions, setSuggestions] = useState<Product[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const [items, setItems] = useState<Product[]>([]);
  const [pagination, setPagination] = useState<PaginationType>({
    page: 1,
    limit: 12,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput.trim() !== search) {
        const next = new URLSearchParams(searchParams);
        if (searchInput.trim()) next.set('search', searchInput.trim());
        else next.delete('search');
        next.delete('page');
        setSearchParams(next, {replace: true});
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<{suggestions: Product[]}>(
          `/api/store/products/suggest?q=${encodeURIComponent(trimmed)}`,
          {signal: controller.signal}
        );
        if (!controller.signal.aborted) setSuggestions(res.suggestions);
      } catch {
        if (!controller.signal.aborted) setSuggestions([]);
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (shop) params.set('shop', shop);
    if (category) params.set('category', category);
    if (search) params.set('search', search);
    if (minPrice) params.set('minPrice', minPrice);
    if (maxPrice) params.set('maxPrice', maxPrice);
    if (inStock) params.set('inStock', 'true');
    if (offers) params.set('offers', 'true');
    params.set('sort', sort);
    params.set('page', String(page));
    params.set('limit', '12');

    apiFetch<{items: Product[]; pagination: PaginationType}>(
      `/api/store/products?${params.toString()}`
    )
      .then((res) => {
        if (!cancelled) {
          setItems(res.items);
          setPagination(res.pagination);
        }
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [shop, category, search, minPrice, maxPrice, inStock, offers, sort, page]);

  const updateParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    setSearchParams(next);
  };

  const clearAllFilters = () => {
    setSearchInput('');
    setSearchParams({});
  };

  const parentCats = categories.filter((c) => !c.parent_id);

  const FilterPanel = (
    <div className="space-y-6">
      {shops.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold text-heading mb-2.5">Shop / Store</h3>
          <Select
            value={shop}
            onChange={(e) => updateParam('shop', e.target.value || null)}
            aria-label="Filter by shop"
            className="w-full px-3 py-2 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none cursor-pointer"
          >
            <option value="">All Marketplace Shops</option>
            {shops.map((s) => (
              <option key={s.id} value={s.slug}>
                {s.name} ({s.country})
              </option>
            ))}
          </Select>
        </div>
      )}

      <div>
        <h3 className="text-xs font-semibold text-heading mb-3">{t('allCategories')}</h3>
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => updateParam('category', null)}
            className={`w-full text-left px-3 py-2 rounded-btn text-sm transition-colors cursor-pointer ${
              !category
                ? 'bg-primary-soft text-primary font-semibold'
                : 'text-muted hover:bg-surface'
            }`}
          >
            {t('viewAllCategories')}
          </button>
          {parentCats.map((cat) => {
            const subcats = categories.filter((s) => s.parent_id === cat.id);
            return (
              <div key={cat.id} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => updateParam('category', cat.slug)}
                  className={`w-full text-left px-3 py-2 rounded-btn text-sm transition-colors cursor-pointer ${
                    category === cat.slug
                      ? 'bg-primary-soft text-primary font-semibold'
                      : 'text-text hover:bg-surface'
                  }`}
                >
                  {cat.name}
                </button>
                {subcats.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => updateParam('category', sub.slug)}
                    className={`w-full text-left pl-6 pr-3 py-1.5 rounded-btn text-xs transition-colors cursor-pointer ${
                      category === sub.slug
                        ? 'bg-primary-soft text-primary font-semibold'
                        : 'text-muted hover:bg-surface'
                    }`}
                  >
                    {sub.name}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>

      <div className="border-t border-border pt-5 space-y-3">
        <h3 className="text-xs font-semibold text-heading">
          Price Range ({settings.currency_symbol || '৳'})
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min="0"
            placeholder="Min"
            value={minPrice}
            onChange={(e) => updateParam('minPrice', e.target.value || null)}
            aria-label="Minimum price"
            className="w-full px-3 py-2 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none tabular-nums"
          />
          <input
            type="number"
            min="0"
            placeholder="Max"
            value={maxPrice}
            onChange={(e) => updateParam('maxPrice', e.target.value || null)}
            aria-label="Maximum price"
            className="w-full px-3 py-2 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none tabular-nums"
          />
        </div>
      </div>

      <div className="border-t border-border pt-5 space-y-3">
        <label className="flex items-center gap-2.5 text-sm text-text cursor-pointer">
          <input
            type="checkbox"
            checked={inStock}
            onChange={(e) =>
              updateParam('inStock', e.target.checked ? 'true' : null)
            }
            className="w-4 h-4 accent-primary rounded"
          />
          <span>In stock only</span>
        </label>
        <label className="flex items-center gap-2.5 text-sm text-text cursor-pointer">
          <input
            type="checkbox"
            checked={offers}
            onChange={(e) =>
              updateParam('offers', e.target.checked ? 'true' : null)
            }
            className="w-4 h-4 accent-primary rounded"
          />
          <span>Discounted offers only</span>
        </label>
      </div>

      {(shop || category || search || minPrice || maxPrice || inStock || offers) && (
        <button
          type="button"
          onClick={clearAllFilters}
          className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
        >
          Clear all filters
        </button>
      )}
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-heading">
            {offers ? t('specialOffers') : t('shop')}
          </h1>
          <p className="text-sm text-muted mt-1 tabular-nums">
            {pagination.total} available items
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          <div className="relative flex-1 min-w-[220px] sm:w-72 sm:flex-none">
            <SearchInput
              value={searchInput}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
              onChange={(val) => setSearchInput(val)}
              onClear={() => updateParam('search', null)}
              placeholder="Search these products"
              ariaLabel="Search products"
            />
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-bg border border-border rounded-[var(--ab-radius-card)] shadow-xl z-30 divide-y divide-border max-h-72 overflow-y-auto">
                {suggestions.map((s) => (
                  <Link
                    key={s.id}
                    to={`/product/${s.slug}`}
                    className="flex items-center gap-2.5 px-3 py-2 hover:bg-surface transition-colors"
                  >
                    <div className="w-9 h-9 rounded-btn overflow-hidden bg-surface-alt shrink-0">
                      <MediaImage src={s.primary_image} alt={s.name} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-heading truncate">
                        {s.name}
                      </p>
                      <p className="text-[11px] text-muted">{s.unit}</p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-heading shrink-0">
                      {formatMoney(getEffectivePrice(s.price, s.discount_price), settings, lang)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <Select
            value={sort}
            onChange={(e) => updateParam('sort', e.target.value)}
            aria-label="Sort products"
            className="h-10 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-text focus:border-primary focus:outline-none cursor-pointer"
          >
            <option value="newest">Newest</option>
            <option value="popular">Most Popular</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </Select>

          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="lg:hidden h-10 inline-flex items-center gap-1.5 px-3.5 text-sm font-medium border border-border rounded-[var(--ab-radius-btn)] text-text hover:bg-surface cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
            Filters
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <aside className="hidden lg:block lg:col-span-3">{FilterPanel}</aside>

        <div className="lg:col-span-9 space-y-6">
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
              {Array.from({length: 6}).map((_, i) => (
                <ProductCardSkeleton key={i} />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-card border border-border bg-surface p-12 text-center space-y-3">
              <p className="text-base font-semibold text-heading">
                No matching products found
              </p>
              <p className="text-sm text-muted">
                Try clearing your filters or searching with a broader term.
              </p>
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-4 py-2 rounded-btn bg-primary text-primary-contrast text-sm font-medium hover:bg-primary-hover cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
                {items.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
              <Pagination
                pagination={pagination}
                onPageChange={(nextPage) => {
                  const next = new URLSearchParams(searchParams);
                  next.set('page', String(nextPage));
                  setSearchParams(next);
                  window.scrollTo({top: 0, behavior: 'smooth'});
                }}
              />
            </>
          )}
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {mobileFiltersOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex justify-end lg:hidden"
          onClick={() => setMobileFiltersOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-80 max-w-full bg-bg h-full p-6 overflow-y-auto space-y-4 border-l border-border"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="font-display text-lg font-bold text-heading">Filters</h2>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                aria-label="Close filters"
                className="p-1 text-muted cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {FilterPanel}
          </div>
        </div>
      )}
    </div>
  );
}
