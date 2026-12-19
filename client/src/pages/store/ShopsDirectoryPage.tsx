import {ArrowRight, Globe2, MapPin, ShieldCheck, Star, Store} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {Link} from 'react-router-dom';
import {MediaImage} from '../../components/common/MediaImage';
import {SearchInput} from '../../components/common/SearchInput';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import type {Shop} from '../../types';
import {Select} from '../../components/common/Select';

export function ShopsDirectoryPage() {
  const {t} = useStore();
  const [shops, setShops] = useState<Shop[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState('all');
  const [officialOnly, setOfficialOnly] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (countryFilter !== 'all') params.set('country', countryFilter);
    if (officialOnly) params.set('official', 'true');

    apiFetch<{items: Shop[]}>(`/api/store/shops?${params.toString()}`)
      .then((res) => {
        if (!cancelled) setShops(res.items);
      })
      .catch(() => {
        if (!cancelled) setShops([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [search, countryFilter, officialOnly]);

  const countries = useMemo(() => {
    const set = new Set<string>();
    shops.forEach((s) => {
      if (s.country) set.add(s.country);
    });
    return Array.from(set).sort();
  }, [shops]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-primary uppercase tracking-wider">
            Al Bazar Global Market
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-heading">
            {t('globalShops')}
          </h1>
          <p className="text-sm text-muted max-w-2xl">
            Browse Official Al Bazar stores and Administrator-approved independent shops
            worldwide, each with dedicated categories, products, delivery locations, and transparent fees.
          </p>
        </div>

        <Link
          to="/seller"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-btn bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto"
        >
          <Store className="w-4 h-4" />
          <span>Open a Seller Shop</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-80">
          <SearchInput
            value={search}
            onChange={setSearch}
            onClear={() => setSearch('')}
            placeholder="Search shops, cities, or countries..."
            ariaLabel="Search shops"
          />
        </div>

        <Select
          value={countryFilter}
          onChange={(e) => setCountryFilter(e.target.value)}
          aria-label="Filter by country"
          className="h-10 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading focus:border-primary focus:outline-none cursor-pointer"
        >
          <option value="all">All Countries</option>
          {countries.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>

        <label className="inline-flex items-center gap-2 h-10 px-3.5 border border-border rounded-[var(--ab-radius-input)] bg-bg text-sm text-text cursor-pointer">
          <input
            type="checkbox"
            checked={officialOnly}
            onChange={(e) => setOfficialOnly(e.target.checked)}
            className="w-4 h-4 accent-primary rounded"
          />
          <span>Official Stores Only</span>
        </label>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({length: 3}).map((_, i) => (
            <div key={i} className="theme-card h-64 animate-pulse bg-surface" />
          ))}
        </div>
      ) : shops.length === 0 ? (
        <div className="theme-card p-12 text-center space-y-3">
          <p className="text-base font-semibold text-heading">No matching shops found</p>
          <p className="text-sm text-muted">
            Try clearing your search or country filter.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {shops.map((shop) => (
            <Link
              key={shop.id}
              to={`/shop/${shop.slug}`}
              className="group theme-card overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="aspect-[16/7] bg-surface-alt overflow-hidden relative">
                <MediaImage
                  src={shop.banner_url || shop.logo_url}
                  alt={shop.name}
                  fallbackLabel={shop.name}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-3">
                    {shop.logo_url && (
                      <div className="w-11 h-11 rounded-btn border border-border bg-bg overflow-hidden shrink-0 flex items-center justify-center p-1">
                        <img
                          src={shop.logo_url}
                          alt={shop.name}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-contain"
                        />
                      </div>
                    )}
                    <div className="min-w-0">
                      <h2 className="font-display text-base font-bold text-heading group-hover:text-primary truncate">
                        {shop.name}
                      </h2>
                      <p className="text-xs text-muted flex items-center gap-1 truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span>
                          {shop.city}, {shop.country}
                        </span>
                      </p>
                    </div>
                  </div>

                  {shop.tagline && (
                    <p className="text-xs text-text line-clamp-2 leading-relaxed">
                      {shop.tagline}
                    </p>
                  )}
                  <p className="inline-flex items-center gap-1 text-xs text-muted" aria-label={shop.review_count ? `${shop.average_rating ?? 0} out of 5 from ${shop.review_count} verified reviews` : 'No verified reviews yet'}>
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500"/>
                    {shop.review_count ? `${Number(shop.average_rating ?? 0).toFixed(1)} · ${shop.review_count} verified reviews` : 'No verified reviews yet'}
                  </p>
                </div>

                <div className="pt-3 border-t border-border flex items-center justify-between text-xs text-muted">
                  <span className="inline-flex items-center gap-1 font-medium text-heading">
                    {shop.is_official === 1 ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                        <span>Official</span>
                      </>
                    ) : shop.is_verified === 1 ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                        <span>Verified</span>
                      </>
                    ) : (
                      <>
                        <Globe2 className="w-3.5 h-3.5 text-muted" />
                        <span className="capitalize">{shop.service_scope}</span>
                      </>
                    )}
                    <span className="text-muted font-normal">
                      · {shop.product_count ?? 0} items · {shop.location_count ?? 0} zones
                    </span>
                  </span>

                  <span className="font-semibold text-primary group-hover:underline">
                    {t('visitShop')} →
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
