import {
  ChevronDown,
  ChevronRight,
  Globe,
  Headset,
  LayoutGrid,
  Menu,
  Search,
  ShoppingCart,
  Store,
  User,
  X,
} from 'lucide-react';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Link, NavLink, useLocation, useNavigate} from 'react-router-dom';
import {useAuth} from '../../context/AuthContext';
import {useCart} from '../../context/CartContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney, getEffectivePrice} from '../../lib/format';
import type {Category, Product} from '../../types';
import {BrandLogo} from '../common/BrandLogo';
import {MediaImage} from '../common/MediaImage';
import {Select} from '../common/Select';

function useTopCategories(categories: Category[]) {
  return useMemo(() => {
    const seen = new Set<string>();
    const parents = categories
      .filter((c) => !c.parent_id)
      .filter((c) => {
        if (seen.has(c.slug)) return false;
        seen.add(c.slug);
        return true;
      })
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    return parents.map((parent) => ({
      parent,
      children: categories.filter((c) => c.parent_id === parent.id),
    }));
  }, [categories]);
}

export function Navbar() {
  const {settings, categories, lang, setLang, t} = useStore();
  const {user} = useAuth();
  const {itemCount, openCart} = useCart();
  const navigate = useNavigate();
  const location = useLocation();

  const tree = useTopCategories(categories);

  const [announcementHidden, setAnnouncementHidden] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [megaOpen, setMegaOpen] = useState(false);
  const [activeParent, setActiveParent] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState('');
  const [suggestions, setSuggestions] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchBoxRef = useRef<HTMLDivElement | null>(null);
  const megaRef = useRef<HTMLDivElement | null>(null);

  // Close menus whenever the route changes.
  useEffect(() => {
    setMobileMenuOpen(false);
    setMegaOpen(false);
    setDropdownOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        e.preventDefault();
        (window.matchMedia('(min-width: 768px)').matches ? inputRef : mobileInputRef).current?.focus();
      } else if (e.key === 'Escape') {
        setDropdownOpen(false);
        setMegaOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        !searchBoxRef.current?.contains(target) &&
        !mobileSearchBoxRef.current?.contains(target)
      ) {
        setDropdownOpen(false);
      }
      if (megaRef.current && !megaRef.current.contains(target)) setMegaOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  useEffect(() => {
    document.body.style.overflow = mobileMenuOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await apiFetch<{suggestions: Product[]}>(
          `/api/store/products/suggest?q=${encodeURIComponent(trimmed)}`,
          {signal: controller.signal}
        );
        if (!controller.signal.aborted) setSuggestions(res.suggestions);
      } catch {
        if (!controller.signal.aborted) setSuggestions([]);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const handleSearchSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = query.trim();
    setDropdownOpen(false);
    const params = new URLSearchParams();
    if (trimmed) params.set('search', trimmed);
    if (searchCategory) params.set('category', searchCategory);
    const qs = params.toString();
    navigate(qs ? `/shop?${qs}` : '/shop');
  };

  const secondaryLink = ({isActive}: {isActive: boolean}) =>
    `inline-flex items-center h-full px-3 text-[12px] font-semibold whitespace-nowrap border-b-2 transition-colors ${
      isActive
        ? 'text-primary border-primary'
        : 'text-heading border-transparent hover:text-primary'
    }`;

  const activeTree = tree.find((n) => n.parent.id === activeParent) ?? tree[0];

  const suggestionsPanel = () => {
    if (!dropdownOpen || query.trim().length < 2) return null;
    return (
      <div className="absolute left-0 right-0 top-full mt-1 bg-bg text-text border border-border rounded-[var(--ab-radius-card)] shadow-xl z-50 overflow-hidden">
        <div className="max-h-80 overflow-y-auto divide-y divide-border">
          {searching && <div className="px-4 py-3 text-xs text-muted">Searching…</div>}
          {!searching && suggestions.length === 0 && (
            <div className="px-4 py-3.5 text-xs text-muted">
              No products matched &quot;{query.trim()}&quot;.
            </div>
          )}
          {suggestions.map((p) => (
            <Link
              key={p.id}
              to={`/product/${p.slug}`}
              onClick={() => setDropdownOpen(false)}
              className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-surface transition-colors"
            >
              <div className="w-10 h-10 rounded-[var(--ab-radius-input)] overflow-hidden bg-surface-alt shrink-0">
                <MediaImage src={p.primary_image} alt={p.name} className="w-full h-full object-cover" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-heading truncate">{p.name}</p>
                <p className="text-[11px] text-muted truncate">
                  {p.category_name || 'Al Bazar'} · {p.unit}
                </p>
              </div>
              <span className="text-xs font-semibold tabular-nums text-heading shrink-0">
                {formatMoney(getEffectivePrice(p.price, p.discount_price), settings, lang)}
              </span>
            </Link>
          ))}
        </div>
        <div className="px-3.5 py-2 bg-surface border-t border-border flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted truncate">Press Enter to see all results</span>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleSearchSubmit()}
            className="text-xs font-semibold text-primary hover:underline cursor-pointer shrink-0"
          >
            See all results →
          </button>
        </div>
      </div>
    );
  };

  const searchForm = (mobile: boolean) => (
    <form
      onSubmit={handleSearchSubmit}
      role="search"
      className="ab-store-search flex w-full h-8 rounded-[var(--ab-radius-btn)] overflow-hidden bg-bg ring-2 ring-transparent focus-within:ring-white/60"
    >
      {!mobile && (
        <div className="relative shrink-0 hidden lg:block border-r border-border bg-surface">
          <Select
            value={searchCategory}
            onChange={(e) => setSearchCategory(e.target.value)}
            aria-label={t('allCategories')}
            className="max-w-[150px] h-9 border-0 rounded-none bg-transparent text-xs font-medium"
          >
            <option value="">{t('allCategoriesOption')}</option>
            {tree.map(({parent}) => (
              <option key={parent.slug} value={parent.slug}>
                {parent.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      <input
        ref={mobile ? mobileInputRef : inputRef}
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setDropdownOpen(true);
        }}
        onFocus={() => setDropdownOpen(true)}
        placeholder={t('searchPlaceholder')}
        aria-label={t('search')}
        autoComplete="off"
        className="flex-1 min-w-0 px-3 text-sm text-heading placeholder:text-muted bg-transparent outline-none"
      />
      <button
        type="submit"
        aria-label={t('search')}
        className="px-3.5 sm:px-4 bg-footer-bg text-footer-text hover:bg-heading transition-colors cursor-pointer flex items-center justify-center"
      >
        <Search className="w-[18px] h-[18px]" />
      </button>
    </form>
  );

  const accountLabel = user ? t('helloUser', {name: user.name.split(' ')[0]}) : t('helloGuest');

  return (
    <header className="contents no-print">
      {/* Tier 1 — utility strip */}
      <div className="ab-store-utility hidden md:block bg-footer-bg text-footer-text text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-6 flex items-center justify-between gap-4">
          {settings.announcement_enabled === 'true' &&
          settings.announcement_text &&
          !announcementHidden ? (
            <div className="flex items-center gap-2 min-w-0">
              <p className="truncate font-medium">{settings.announcement_text}</p>
              <button
                type="button"
                onClick={() => setAnnouncementHidden(true)}
                aria-label="Close announcement"
                className="opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <span className="opacity-80 truncate">
              {settings.contact_phone
                ? `${t('customerCareLine')}: ${settings.contact_phone}`
                : settings.store_name || 'Al Bazar'}
            </span>
          )}
          <nav aria-label="Utility" className="flex items-center gap-4 shrink-0">
            <Link to="/seller" className="hover:underline">
              {t('sellOnAlBazar')}
            </Link>
            <Link to="/track-order" className="hover:underline">
              {t('trackOrder')}
            </Link>
            <a href="#site-footer" className="hover:underline">
              {t('helpSupport')}
            </a>
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}
              aria-label="Switch language"
              className="inline-flex items-center gap-1 hover:underline cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              {lang === 'en' ? 'বাংলা' : 'English'}
            </button>
          </nav>
        </div>
      </div>

      {/* Tier 2 — main bar */}
      <div className="ab-store-mainbar sticky top-0 z-40 bg-primary text-primary-contrast">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-11 flex items-center gap-2 sm:gap-4 md:gap-6">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label={t('menu')}
            className="lg:hidden p-1.5 -ml-1 hover:bg-white/10 rounded-btn cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <Link
            to="/"
            aria-label={settings.store_name || 'Al Bazar'}
            className="shrink-0 flex items-center rounded-md bg-white px-1 py-0.5"
          >
            <BrandLogo heightClass="h-5 sm:h-5" />
          </Link>

          <div ref={searchBoxRef} className="hidden md:block relative flex-1 max-w-3xl">
            {searchForm(false)}
            {suggestionsPanel()}
          </div>

          <div className="flex items-center gap-1 sm:gap-2 ml-auto md:ml-0 shrink-0">
            {user ? (
              <NavLink
                to="/account"
                title={t('accountAndOrders')}
                aria-label={t('accountAndOrders')}
                className="flex items-center gap-2 h-9 pl-1.5 pr-2.5 sm:pr-3 rounded-full hover:bg-white/10 transition-colors"
              >
                <span className="w-7 h-7 rounded-full bg-white text-primary text-xs font-bold flex items-center justify-center shrink-0 uppercase">
                  {user.name.trim().charAt(0) || <User className="w-4 h-4" />}
                </span>
                <span className="hidden sm:block text-sm font-semibold max-w-[110px] truncate">
                  {user.name.split(' ')[0]}
                </span>
              </NavLink>
            ) : (
              <Link
                to="/login"
                aria-label={t('signIn')}
                className="flex items-center gap-1.5 h-9 px-2.5 sm:px-4 rounded-btn border border-white/70 text-sm font-semibold hover:bg-white hover:text-primary transition-colors"
              >
                <User className="w-[18px] h-[18px] shrink-0" />
                <span className="hidden sm:inline">{t('signIn')}</span>
              </Link>
            )}

            <button
              type="button"
              onClick={openCart}
              aria-label={`${t('yourCart')} (${itemCount})`}
              className="relative flex items-center gap-3 pr-3 pl-2 sm:pl-3 py-1 rounded-btn hover:bg-white/10 transition-colors cursor-pointer"
            >
              <span className="relative">
                <ShoppingCart className="w-5 h-5" />
                <span className="absolute -top-2 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-primary text-[11px] font-bold tabular-nums flex items-center justify-center">
                  {itemCount > 99 ? '99+' : itemCount}
                </span>
              </span>
              <span className="hidden sm:inline text-sm font-bold">{t('cart')}</span>
            </button>
          </div>
        </div>

        {/* Mobile search row */}
        <div ref={mobileSearchBoxRef} className="md:hidden px-3 pb-2 relative">
          {searchForm(true)}
          {suggestionsPanel()}
        </div>
      </div>

      {/* Tier 3 — category bar (desktop) */}
      <div className="ab-store-categorybar hidden lg:block relative z-30 bg-bg border-b border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-8 flex items-stretch gap-1">
          <div ref={megaRef} className="relative">
            <button
              type="button"
              onClick={() => setMegaOpen((v) => !v)}
              aria-expanded={megaOpen}
              aria-haspopup="true"
              className="h-full inline-flex items-center gap-2 pr-4 pl-1 text-[13px] font-bold text-heading hover:text-primary cursor-pointer"
            >
              <LayoutGrid className="w-4 h-4 text-primary" />
              {t('allCategories')}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${megaOpen ? 'rotate-180' : ''}`} />
            </button>

            {megaOpen && tree.length > 0 && (
              <div className="absolute left-0 top-full w-[640px] bg-bg border border-border rounded-b-[var(--ab-radius-card)] shadow-xl z-50 flex overflow-hidden">
                <ul className="w-56 shrink-0 bg-surface border-r border-border py-1.5 max-h-[420px] overflow-y-auto">
                  {tree.map(({parent}) => (
                    <li key={parent.id}>
                      <Link
                        to={`/shop?category=${parent.slug}`}
                        onMouseEnter={() => setActiveParent(parent.id)}
                        onFocus={() => setActiveParent(parent.id)}
                        className={`flex items-center justify-between gap-2 px-4 py-2 text-sm transition-colors ${
                          activeTree?.parent.id === parent.id
                            ? 'bg-bg text-primary font-semibold'
                            : 'text-heading hover:bg-bg'
                        }`}
                      >
                        <span className="truncate">{parent.name}</span>
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="flex-1 p-5 min-h-[200px]">
                  {activeTree && (
                    <>
                      <Link
                        to={`/shop?category=${activeTree.parent.slug}`}
                        className="text-sm font-bold text-heading hover:text-primary"
                      >
                        {activeTree.parent.name}
                      </Link>
                      <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2">
                        <li>
                          <Link
                            to={`/shop?category=${activeTree.parent.slug}`}
                            className="text-sm text-primary font-medium hover:underline"
                          >
                            {t('seeAll')} →
                          </Link>
                        </li>
                        {activeTree.children.map((child) => (
                          <li key={child.id}>
                            <Link
                              to={`/shop?category=${child.slug}`}
                              className="text-sm text-muted hover:text-primary"
                            >
                              {child.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          <span className="w-px bg-border my-2.5" aria-hidden="true" />

          <nav aria-label="Main navigation" className="flex items-stretch overflow-x-auto no-scrollbar">
            <NavLink to="/shop?offers=true" className={() => secondaryLink({isActive: location.search.includes('offers=true')})}>
              {t('offers')}
            </NavLink>
            <NavLink to="/shop?sort=newest" className={() => secondaryLink({isActive: location.search.includes('sort=newest') && !location.search.includes('category=')})}>
              {t('newArrivalsNav')}
            </NavLink>
            <NavLink to="/shops" className={secondaryLink}>
              <Store className="w-3.5 h-3.5 mr-1.5" />
              {t('shops')}
            </NavLink>
            {tree.slice(0, 5).map(({parent}) => (
              <NavLink
                key={parent.id}
                to={`/shop?category=${parent.slug}`}
                className={() =>
                  secondaryLink({isActive: location.search.includes(`category=${parent.slug}`)})
                }
              >
                {parent.name}
              </NavLink>
            ))}
          </nav>

          <a
            href="#site-footer"
            className="ml-auto inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-primary whitespace-nowrap pl-4"
          >
            <Headset className="w-4 h-4" />
            {t('helpSupport')}
          </a>
        </div>
      </div>

      {/* Mobile / tablet drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <nav
            aria-label="Mobile navigation"
            className="absolute left-0 top-0 bottom-0 w-[86%] max-w-sm bg-bg text-text shadow-2xl flex flex-col"
          >
            <div className="bg-primary text-primary-contrast px-4 py-4 flex items-start justify-between gap-3">
              <Link
                to={user ? '/account' : '/login'}
                className="flex items-center gap-3 min-w-0"
              >
                <span className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  <User className="w-5 h-5" />
                </span>
                <span className="leading-tight min-w-0">
                  <span className="block text-xs opacity-85 truncate">{accountLabel}</span>
                  <span className="block text-sm font-bold truncate">{t('accountAndOrders')}</span>
                </span>
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="p-1.5 hover:bg-white/10 rounded-btn cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              <div className="py-2 border-b border-border">
                <Link to="/shop?offers=true" className="block px-4 py-2.5 text-sm font-semibold text-heading">
                  {t('offers')}
                </Link>
                <Link to="/shop?sort=newest" className="block px-4 py-2.5 text-sm font-semibold text-heading">
                  {t('newArrivalsNav')}
                </Link>
                <Link to="/shop" className="block px-4 py-2.5 text-sm font-semibold text-heading">
                  {t('shop')}
                </Link>
                <Link to="/shops" className="block px-4 py-2.5 text-sm font-semibold text-heading">
                  {t('shops')}
                </Link>
              </div>

              {tree.length > 0 && (
                <div className="py-2 border-b border-border">
                  <p className="px-4 pt-1 pb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">
                    {t('shopByCategoryNav')}
                  </p>
                  {tree.map(({parent}) => (
                    <Link
                      key={parent.id}
                      to={`/shop?category=${parent.slug}`}
                      className="flex items-center justify-between px-4 py-2.5 text-sm text-heading"
                    >
                      {parent.name}
                      <ChevronRight className="w-4 h-4 text-muted" />
                    </Link>
                  ))}
                </div>
              )}

              <div className="py-2">
                <Link to="/track-order" className="block px-4 py-2.5 text-sm text-heading">
                  {t('trackOrder')}
                </Link>
                <Link to="/seller" className="block px-4 py-2.5 text-sm text-heading">
                  {t('sellOnAlBazar')}
                </Link>
                <a href="#site-footer" onClick={() => setMobileMenuOpen(false)} className="block px-4 py-2.5 text-sm text-heading">
                  {t('helpSupport')}
                </a>
              </div>
            </div>

            <div className="border-t border-border p-3">
              <button
                type="button"
                onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}
                className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-btn border border-border text-sm font-semibold text-heading cursor-pointer"
              >
                <Globe className="w-4 h-4 text-primary" />
                {lang === 'en' ? 'বাংলায় দেখুন' : 'Switch to English'}
              </button>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
