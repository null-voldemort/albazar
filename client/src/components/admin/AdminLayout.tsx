import {
  Activity,
  Server,
  Bell,
  BellOff,
  ChevronRight,
  ExternalLink,
  FolderTree,
  MessageCircle,
  Image,
  Megaphone,
  LayoutDashboard,
  Plug,
  LogOut,
  MapPin,
  Menu,
  Package,
  Palette,
  Settings,
  ShieldCheck,
  ShieldAlert,
  Shield,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  TicketPercent,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import React, {useEffect, useRef, useState} from 'react';
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {useAdminAuth} from '../../context/AdminAuthContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney} from '../../lib/format';
import {BrandLogo} from '../common/BrandLogo';

const SOUND_MUTE_KEY = 'albazar_admin_sound_muted';

interface NavEntry {
  to: string;
  label: string;
  icon: React.ComponentType<{className?: string}>;
  perm: string | null;
  superAdminOnly?: boolean;
  end?: boolean;
}

interface NavGroup {
  heading: string;
  items: NavEntry[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'Overview',
    items: [
      {to: '/admin', label: 'Analytics & Overview', icon: LayoutDashboard, perm: null, end: true},
    ],
  },
  {
    heading: 'Commerce',
    items: [
      {to: '/admin/orders', label: 'Orders', icon: ShoppingCart, perm: 'orders'},
      {to: '/admin/products', label: 'Products & Stock', icon: Package, perm: 'products'},
      {to: '/admin/categories', label: 'Categories', icon: FolderTree, perm: 'categories'},
      {to: '/admin/sellers', label: 'Sellers & Shops', icon: Store, perm: 'sellers'},
      {to: '/admin/finance', label: 'Financial Control', icon: Wallet, perm: 'finance'},
      {to: '/admin/delivery', label: 'Delivery Zones', icon: MapPin, perm: 'delivery'},
    ],
  },
  {
    heading: 'Userbase & Growth',
    items: [
      {to: '/admin/customers', label: 'Userbase & Activity', icon: Users, perm: 'customers'},
      {to: '/admin/trust', label: 'Trust & Safety', icon: ShieldAlert, perm: 'trust'},
      {to: '/admin/engagement', label: 'Marketplace Engagement', icon: MessageCircle, perm: 'trust'},
      {to: '/admin/broadcasts', label: 'Offer Broadcasts', icon: Megaphone, perm: 'banners'},
      {to: '/admin/banners', label: 'Banners & Hero', icon: Image, perm: 'banners'},
      {to: '/admin/coupons', label: 'Coupons', icon: TicketPercent, perm: 'coupons'},
    ],
  },
  {
    heading: 'System & Access',
    items: [
      {to: '/admin/control-center', label: 'Platform Control Center', icon: SlidersHorizontal, perm: null, superAdminOnly: true},
      {to: '/admin/staff', label: 'Moderators & Security', icon: ShieldCheck, perm: null, superAdminOnly: true},
      {to: '/admin/security', label: 'Security Centre', icon: Shield, perm: null, superAdminOnly: true},
      {to: '/admin/operations', label: 'System Operations', icon: Server, perm: null, superAdminOnly: true},
      {to: '/admin/integrations', label: 'Integrations', icon: Plug, perm: null, superAdminOnly: true},
      {to: '/admin/appearance', label: 'Theme & Design', icon: Palette, perm: 'settings'},
      {to: '/admin/settings', label: 'Store Settings', icon: Settings, perm: 'settings'},
      {to: '/admin/logs', label: 'Audit Log', icon: Activity, perm: 'logs'},
    ],
  },
];

const ROUTE_TITLES: Record<string, string> = {
  '/admin': 'Analytics & Overview',
  '/admin/orders': 'Orders',
  '/admin/products': 'Products & Stock',
  '/admin/categories': 'Categories',
  '/admin/sellers': 'Sellers & Marketplace Shops',
  '/admin/finance': 'Financial Control & Settlements',
  '/admin/delivery': 'Delivery Zones & Slots',
  '/admin/customers': 'Userbase & Activity',
  '/admin/trust': 'Trust & Safety',
  '/admin/engagement': 'Marketplace Engagement',
  '/admin/broadcasts': 'Offer Broadcasts',
  '/admin/banners': 'Banners & Hero',
  '/admin/coupons': 'Coupons',
  '/admin/control-center': 'Platform Control Center',
  '/admin/staff': 'Moderators & Security',
  '/admin/security': 'Security Centre',
  '/admin/operations': 'System Operations',
  '/admin/integrations': 'Integrations & Payment Operations',
  '/admin/appearance': 'Theme & Design',
  '/admin/settings': 'Store Settings',
  '/admin/logs': 'Audit Log',
};

function playOrderChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext})
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [880, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.26);
    });
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 800);
  } catch {
    // ignore browser audio restriction errors
  }
}

export function AdminLayout() {
  const {admin, loading, logout, hasPermission} = useAdminAuth();
  const {settings, addToast} = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingOrders, setPendingOrders] = useState(0);
  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_MUTE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const latestOrderIdRef = useRef<number | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const canViewOrders = hasPermission('orders');

  useEffect(() => {
    if (!admin || !canViewOrders) return;

    let active = true;
    const poll = async () => {
      try {
        const res = await apiFetch<{
          pendingOrders: number;
          latestOrderId: number;
          latestOrderNumber: string | null;
          latestCustomerName: string | null;
          latestOrderTotal: number;
        }>('/api/admin/orders/alerts');
        if (!active) return;

        setPendingOrders(res.pendingOrders || 0);

        if (latestOrderIdRef.current === null) {
          latestOrderIdRef.current = res.latestOrderId || 0;
        } else if (res.latestOrderId > latestOrderIdRef.current) {
          latestOrderIdRef.current = res.latestOrderId;
          if (!mutedRef.current) {
            playOrderChime();
          }
          addToast(
            `New order ${res.latestOrderNumber || ''} from ${res.latestCustomerName || 'Customer'} (${formatMoney(res.latestOrderTotal, settings)})`,
            'info'
          );
        }
      } catch {
        // ignore transient polling failure
      }
    };

    poll();
    const timer = setInterval(poll, 25000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [admin, canViewOrders, addToast, settings]);

  const toggleMuted = () => {
    setMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_MUTE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface text-sm text-muted">
        Verifying admin session...
      </div>
    );
  }

  if (!admin) {
    return <Navigate to="/admin/login" replace />;
  }

  const filterVisible = (items: NavEntry[]) =>
    items.filter((item) => {
      if (item.superAdminOnly && admin.role !== 'admin') return false;
      return item.perm === null || hasPermission(item.perm);
    });

  const linkClass = ({isActive}: {isActive: boolean}) =>
    `workspace-nav-link flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--ab-radius-btn)] text-[13px] transition-colors whitespace-nowrap ${
      isActive
        ? 'bg-primary-soft text-primary font-semibold'
        : 'text-text font-medium hover:bg-surface hover:text-heading'
    }`;

  const currentTitle = ROUTE_TITLES[location.pathname] || 'Console';

  const renderNavGroups = (onItemClick?: () => void) => (
    <div className="space-y-5">
      {NAV_GROUPS.map((group) => {
        const visible = filterVisible(group.items);
        if (visible.length === 0) return null;
        return (
          <div key={group.heading} className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted/80">
              {group.heading}
            </p>
            {visible.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={onItemClick}
                  className={linkClass}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.to === '/admin/orders' && pendingOrders > 0 && (
                    <span className="font-mono text-[11px] font-bold tabular-nums text-primary">
                      {pendingOrders}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="workspace-shell min-h-screen bg-surface text-text flex">
      {/* Desktop Sidebar */}
      <aside className="workspace-sidebar hidden lg:flex lg:w-64 lg:flex-col bg-bg border-r border-border shrink-0 no-print">
        <div className="h-14 px-4 border-b border-border flex items-center justify-between gap-2">
          <Link to="/admin" className="flex items-center gap-2.5 min-w-0">
            <BrandLogo heightClass="h-5" />
            <span className="text-[11px] font-semibold text-muted uppercase tracking-wider">
              Console
            </span>
          </Link>
        </div>

        <nav aria-label="Admin navigation" className="workspace-nav flex-1 px-3 py-4 overflow-y-auto">
          {renderNavGroups()}
        </nav>

        <div className="p-3.5 border-t border-border bg-surface/40 space-y-2.5">
          <div className="space-y-0.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-heading truncate">{admin.name}</p>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-primary shrink-0">
                {admin.role === 'admin' ? 'Owner' : 'Moderator'}
              </span>
            </div>
            <p className="text-[11px] text-muted truncate">{admin.email}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/admin/login');
            }}
            className="w-full h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-medium text-heading hover:bg-surface transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 lg:hidden no-print"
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
              <nav aria-label="Mobile admin navigation">
                {renderNavGroups(() => setSidebarOpen(false))}
              </nav>
            </div>
            <div className="pt-4 border-t border-border space-y-2">
              <div className="text-xs">
                <p className="font-semibold text-heading truncate">{admin.name}</p>
                <p className="text-muted text-[11px]">
                  {admin.role === 'admin' ? 'Owner' : 'Moderator'} · {admin.email}
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  navigate('/admin/login');
                }}
                className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="workspace-topbar h-14 bg-bg border-b border-border px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open admin menu"
              className="lg:hidden p-1.5 -ml-1.5 text-text hover:text-heading cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1.5 text-xs min-w-0">
              <span className="text-muted truncate hidden sm:inline">
                {settings.store_name || 'Al Bazar'}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-muted hidden sm:inline shrink-0" />
              <span className="font-semibold text-heading truncate">{currentTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canViewOrders && (
              <>
                <Link
                  to="/admin/orders"
                  className="h-8 inline-flex items-center gap-1.5 px-3 rounded-[var(--ab-radius-btn)] bg-primary-soft text-primary text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span className="tabular-nums">{pendingOrders} Pending</span>
                </Link>
                <button
                  type="button"
                  onClick={toggleMuted}
                  title={muted ? 'Unmute order chime' : 'Mute order chime'}
                  aria-label={muted ? 'Unmute order chime' : 'Mute order chime'}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-[var(--ab-radius-btn)] border border-border text-muted hover:text-heading hover:bg-surface cursor-pointer shrink-0"
                >
                  {muted ? (
                    <BellOff className="w-4 h-4" />
                  ) : (
                    <Bell className="w-4 h-4 text-primary" />
                  )}
                </button>
              </>
            )}
            <Link
              to="/"
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface whitespace-nowrap shrink-0"
            >
              <span>Storefront</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        </header>

        <main className="workspace-content flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
