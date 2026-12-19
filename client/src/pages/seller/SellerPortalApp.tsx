import {
  ChevronRight,
  Clock,
  ExternalLink,
  FolderTree,
  Globe2,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShoppingCart,
  Store,
  Wallet,
  X,
} from 'lucide-react';
import {useState} from 'react';
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {BrandLogo} from '../../components/common/BrandLogo';
import {SellerAuthProvider, useSellerAuth} from '../../context/SellerAuthContext';
import {useStore} from '../../context/StoreContext';
import {SellerAuthPage} from './SellerAuthPage';
import {SellerCategoriesTab, SellerProductsTab} from './SellerCatalogTab';
import {SellerLocationsFeesTab} from './SellerLocationsFeesTab';
import {SellerFinancePage} from './SellerFinancePage';
import {SellerTrustPage} from './SellerTrustPage';
import {
  SellerOrdersTab,
  SellerOverviewTab,
  SellerShopSettingsTab,
} from './SellerOrdersAndProfileTab';

const SELLER_NAV = [
  {to: '/seller', label: 'Overview', icon: LayoutDashboard, end: true},
  {to: '/seller/orders', label: 'Orders', icon: ShoppingCart},
  {to: '/seller/finance', label: 'Earnings & Settlements', icon: Wallet},
  {to: '/seller/trust', label: 'Reviews & Disputes', icon: ShieldAlert},
  {to: '/seller/categories', label: 'Categories', icon: FolderTree},
  {to: '/seller/products', label: 'Products & Pricing', icon: Package},
  {to: '/seller/locations', label: 'Locations & Fees', icon: Globe2},
  {to: '/seller/settings', label: 'Shop Profile', icon: Settings},
];

const ROUTE_TITLES: Record<string, string> = {
  '/seller': 'Overview',
  '/seller/orders': 'Orders & Fulfillment',
  '/seller/finance': 'Earnings & Settlements',
  '/seller/trust': 'Reviews & Disputes',
  '/seller/categories': 'Shop Categories',
  '/seller/products': 'Products & Pricing',
  '/seller/locations': 'Service Locations & Fees',
  '/seller/settings': 'Shop Profile & Security',
};

function SellerShell() {
  const {seller, shop, loading, logout, refresh} = useSellerAuth();
  const {settings} = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface text-sm text-muted">
        Verifying seller session...
      </div>
    );
  }

  if (!seller) {
    return <SellerAuthPage />;
  }

  // Approval Gate: pending / rejected / suspended accounts cannot access seller operations
  if (seller.status !== 'approved') {
    const isRejected = seller.status === 'rejected' || seller.status === 'suspended';
    return (
      <div className="min-h-screen bg-surface flex flex-col">
        <header className="bg-bg border-b border-border px-4 sm:px-8 h-16 flex items-center justify-between">
          <Link to="/">
            <BrandLogo heightClass="h-7" />
          </Link>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/seller');
            }}
            className="h-9 px-3.5 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-8 max-w-lg w-full space-y-5 text-center">
            {isRejected ? (
              <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
            ) : (
              <Clock className="w-10 h-10 text-amber-600 mx-auto" />
            )}

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                Seller Application Status: {seller.status}
              </p>
              <h1 className="font-display text-2xl font-bold text-heading">
                {isRejected
                  ? 'Application Requires Attention'
                  : 'Awaiting Admin Approval'}
              </h1>
              <p className="text-sm text-muted">
                {isRejected
                  ? seller.rejection_reason ||
                    'Your merchant account was not approved at this time.'
                  : `Thank you, ${seller.full_name}. Your proposed storefront "${
                      shop?.name || 'Merchant Shop'
                    }" is in the ${settings.store_name || 'Al Bazar'} verification queue. Once an administrator approves your account, your catalog, location pricing, and order console will unlock automatically.`}
              </p>
            </div>

            <div className="bg-surface border border-border rounded-[var(--ab-radius-input)] p-4 text-left text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted">Applicant</span>
                <span className="font-medium text-heading">{seller.full_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Email</span>
                <span className="font-mono text-heading">{seller.email}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Proposed Shop</span>
                <span className="font-medium text-heading">{shop?.name || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Hub</span>
                <span className="text-heading">
                  {seller.city}, {seller.country}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={refresh}
                className="h-9 px-4 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Check Approval Status
              </button>
              <Link
                to="/"
                className="h-9 px-4 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-medium text-heading hover:bg-surface inline-flex items-center"
              >
                Browse Marketplace
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const linkClass = ({isActive}: {isActive: boolean}) =>
    `workspace-nav-link flex items-center gap-2.5 px-3 py-2 rounded-[var(--ab-radius-btn)] text-[13px] transition-colors whitespace-nowrap ${
      isActive
        ? 'bg-primary-soft text-primary font-semibold'
        : 'text-text font-medium hover:bg-surface hover:text-heading'
    }`;

  const currentTitle = ROUTE_TITLES[location.pathname] || 'Seller Workspace';

  return (
    <div className="workspace-shell min-h-screen bg-surface text-text flex">
      {/* Desktop Sidebar */}
      <aside className="workspace-sidebar hidden lg:flex lg:w-64 lg:flex-col bg-bg border-r border-border shrink-0">
        <div className="h-14 px-4 border-b border-border flex items-center justify-between gap-2">
          <Link to="/seller" className="flex items-center gap-2 min-w-0">
            <BrandLogo heightClass="h-5" />
            <span className="text-[11px] font-semibold text-muted uppercase tracking-wider">
              Seller
            </span>
          </Link>
        </div>

        <nav aria-label="Seller navigation" className="workspace-nav flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {SELLER_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={linkClass}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-border bg-surface/40 space-y-2.5">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-heading truncate">
              {shop?.name || 'My Shop'}
            </p>
            <p className="text-[11px] text-muted truncate">{seller.email}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/seller');
            }}
            className="w-full h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-medium text-heading hover:bg-surface cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="w-68 bg-bg h-full p-4 flex flex-col justify-between border-r border-border overflow-y-auto"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <BrandLogo heightClass="h-5" />
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Close sidebar"
                  className="p-1 text-muted hover:text-heading cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1">
                {SELLER_NAV.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setSidebarOpen(false)}
                      className={linkClass}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>
            </div>
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/seller');
              }}
              className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="workspace-topbar h-14 bg-bg border-b border-border px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-1.5 -ml-1.5 text-text hover:text-heading cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1.5 text-xs min-w-0">
              <span className="text-muted truncate hidden sm:inline">
                {shop?.name || 'Seller Portal'}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-muted hidden sm:inline shrink-0" />
              <span className="font-semibold text-heading truncate">{currentTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {shop?.slug && (
              <Link
                to={`/shop/${shop.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 inline-flex items-center gap-1.5 px-3 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface whitespace-nowrap"
              >
                <Store className="w-3.5 h-3.5 text-primary" />
                <span>My Storefront</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            )}
          </div>
        </header>

        {settings.platform_maintenance_enabled === 'true' && (
          <div role="status" className="bg-slate-900 px-4 py-3 text-center text-xs font-medium text-white">
            Platform maintenance is active. Seller changes are temporarily paused; existing records remain available for review.
          </div>
        )}

        <main className="workspace-content flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default function SellerPortalApp() {
  return (
    <SellerAuthProvider>
      <Routes>
        <Route element={<SellerShell />}>
          <Route index element={<SellerOverviewTab />} />
          <Route path="orders" element={<SellerOrdersTab />} />
          <Route path="finance" element={<SellerFinancePage />} />
          <Route path="trust" element={<SellerTrustPage />} />
          <Route path="categories" element={<SellerCategoriesTab />} />
          <Route path="products" element={<SellerProductsTab />} />
          <Route path="locations" element={<SellerLocationsFeesTab />} />
          <Route path="settings" element={<SellerShopSettingsTab />} />
        </Route>
        <Route path="*" element={<Navigate to="/seller" replace />} />
      </Routes>
    </SellerAuthProvider>
  );
}
