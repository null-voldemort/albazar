import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Eye,
  ShieldCheck,
  ShoppingCart,
  Store,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {useAdminAuth} from '../../context/AdminAuthContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatDateTime, formatMoney, ORDER_STATUS_META} from '../../lib/format';
import type {OrderStatus} from '../../types';

interface DashboardResponse {
  summary: {
    today: {orders: number; revenue: number};
    week: {orders: number; revenue: number};
    month: {orders: number; revenue: number};
    pendingOrders: number;
    visitorsToday: number;
    pageHitsToday: number;
    visitorsWeek: number;
    visitorsMonth: number;
  };
  customerMetrics: {
    totalRegistered: number;
    active30d: number;
    repeatBuyers: number;
    blockedCustomers: number;
    guestOrders30d: number;
    registeredOrders30d: number;
  } | null;
  marketplaceStats?: {
    pendingSellers: number;
    approvedSellers: number;
    activeShops: number;
    officialShops: number;
    commissionTotal: number;
  };
  mostActiveCustomers: Array<{
    id: number;
    name: string;
    email: string | null;
    phone: string | null;
    last_active_at: string | null;
    login_count: number;
    is_blocked: number;
    orders_count: number;
    total_spent: number;
    last_order_at: string | null;
  }>;
  lowStockProducts: Array<{
    id: number;
    name: string;
    sku: string;
    stock_quantity: number;
    low_stock_threshold: number;
    unit: string;
  }>;
  topSelling: Array<{
    id: number;
    name: string;
    sku: string;
    unit: string;
    category_name?: string;
    price: number;
    discount_price: number | null;
    sales_count: number;
    stock_quantity: number;
    recorded_revenue: number;
  }>;
  leastSelling: Array<{
    id: number;
    name: string;
    sku: string;
    unit: string;
    category_name?: string;
    price: number;
    discount_price: number | null;
    sales_count: number;
    stock_quantity: number;
  }>;
  categorySales: Array<{
    id: number;
    name: string;
    product_count: number;
    total_sold: number;
  }>;
  dailyChart: Array<{
    day: string;
    orders: number;
    revenue: number;
    visitors: number;
    hits: number;
  }>;
  statusBreakdown: Array<{status: OrderStatus; count: number}>;
  recentOrders: Array<{
    id: number;
    order_number: string;
    customer_name: string;
    is_guest: number;
    status: OrderStatus;
    total_amount: number;
    delivery_zone_name: string;
    created_at: string;
  }>;
}

export function AdminDashboardPage() {
  const {settings} = useStore();
  const {admin, hasPermission} = useAdminAuth();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [chartMetric, setChartMetric] = useState<'revenue' | 'visitors'>('revenue');

  const canViewDashboard =
    hasPermission('dashboard') ||
    hasPermission('orders') ||
    hasPermission('products') ||
    hasPermission('customers') ||
    hasPermission('sellers');

  useEffect(() => {
    if (!canViewDashboard) {
      setLoading(false);
      return;
    }
    apiFetch<DashboardResponse>('/api/admin/dashboard')
      .then(setData)
      .catch((err: any) => setError(err?.message || 'Could not load analytics.'))
      .finally(() => setLoading(false));
  }, [canViewDashboard]);

  if (!canViewDashboard) {
    return (
      <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-8 max-w-xl space-y-3">
        <div className="flex items-center gap-2 text-primary font-semibold text-xs">
          <ShieldCheck className="w-4 h-4" />
          <span>Moderator Workspace</span>
        </div>
        <h1 className="font-display text-2xl font-bold text-heading">
          Welcome, {admin?.name}
        </h1>
        <p className="text-sm text-muted">
          Use the left sidebar to access the modules assigned to your moderator account, or update your password under Moderators &amp; Security.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-56 bg-surface-alt rounded" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({length: 4}).map((_, i) => (
            <div key={i} className="h-28 bg-bg border border-border rounded-[var(--ab-radius-card)]" />
          ))}
        </div>
        <div className="h-64 bg-bg border border-border rounded-[var(--ab-radius-card)]" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-6 text-sm text-rose-700">
        {error || 'Dashboard metrics unavailable.'}
      </div>
    );
  }

  const maxChartVal = Math.max(
    1,
    ...data.dailyChart.map((d) => (chartMetric === 'revenue' ? d.revenue : d.visitors))
  );
  const maxCatSold = Math.max(1, ...data.categorySales.map((c) => c.total_sold));
  const showFinancials = hasPermission('dashboard') || hasPermission('orders');
  const showProducts =
    hasPermission('dashboard') || hasPermission('products') || hasPermission('orders');
  const showCustomers = hasPermission('dashboard') || hasPermission('customers');

  return (
    <div className="workspace-dashboard space-y-7">
      {/* Page Title & Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-heading tracking-tight">
            Store Analytics &amp; Operations
          </h1>
          <p className="text-sm text-muted">
            Live revenue, visitor traffic, userbase activity, and fastest vs slowest moving goods
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {showCustomers && (
            <Link
              to="/admin/customers"
              className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-medium text-heading hover:bg-surface whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5 text-primary" />
              Userbase
            </Link>
          )}
          {hasPermission('orders') && (
            <Link
              to="/admin/orders"
              className="h-9 inline-flex items-center gap-1.5 px-4 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover whitespace-nowrap"
            >
              Manage Orders
              <ArrowUpRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="workspace-kpi p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Today&apos;s Revenue</span>
            <ShoppingCart className="w-4 h-4 text-primary" />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums text-heading">
            {showFinancials ? formatMoney(data.summary.today.revenue, settings) : '—'}
          </p>
          <p className="text-xs text-muted tabular-nums">
            {showFinancials
              ? `${data.summary.today.orders} orders placed today`
              : 'Order access required'}
          </p>
        </div>

        <div className="workspace-kpi p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>30-Day Revenue</span>
            <TrendingUp className="w-4 h-4 text-primary" />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums text-heading">
            {showFinancials ? formatMoney(data.summary.month.revenue, settings) : '—'}
          </p>
          <p className="text-xs text-muted tabular-nums">
            {showFinancials
              ? `${data.summary.month.orders} orders · ${formatMoney(data.summary.week.revenue, settings)} last 7d`
              : 'Order access required'}
          </p>
        </div>

        <div className="workspace-kpi p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Site Traffic (Visitors)</span>
            <Eye className="w-4 h-4 text-primary" />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums text-heading">
            {data.summary.visitorsToday}
            <span className="text-xs font-sans font-normal text-muted ml-1.5">today</span>
          </p>
          <p className="text-xs text-muted tabular-nums">
            {data.summary.visitorsWeek} last 7d · {data.summary.visitorsMonth} last 30d ({data.summary.pageHitsToday} hits today)
          </p>
        </div>

        <div className="workspace-kpi p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>
              {showCustomers ? 'Userbase & Pending' : 'Pending Review'}
            </span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums text-heading">
            {data.customerMetrics ? data.customerMetrics.totalRegistered : data.summary.pendingOrders}
            <span className="text-xs font-sans font-normal text-muted ml-1.5">
              {data.customerMetrics ? 'registered' : 'pending'}
            </span>
          </p>
          <p className="text-xs text-muted tabular-nums">
            {data.customerMetrics
              ? `${data.customerMetrics.active30d} active (30d) · ${data.summary.pendingOrders} pending orders`
              : 'Awaiting confirmation'}
          </p>
        </div>
      </div>

      {/* Global Marketplace Summary Strip */}
      {data.marketplaceStats && (
        <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6 text-xs">
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-primary shrink-0" />
              <div>
                <span className="text-muted">Active Shops: </span>
                <strong className="font-mono tabular-nums text-heading">
                  {data.marketplaceStats.activeShops}
                </strong>
                <span className="text-muted">
                  {' '}
                  ({data.marketplaceStats.officialShops} official)
                </span>
              </div>
            </div>
            <div>
              <span className="text-muted">Approved Sellers: </span>
              <strong className="font-mono tabular-nums text-heading">
                {data.marketplaceStats.approvedSellers}
              </strong>
            </div>
            <div>
              <span className="text-muted">Pending Applications: </span>
              <strong
                className={`font-mono tabular-nums ${
                  data.marketplaceStats.pendingSellers > 0
                    ? 'text-amber-600'
                    : 'text-heading'
                }`}
              >
                {data.marketplaceStats.pendingSellers}
              </strong>
            </div>
            {showFinancials && (
              <div>
                <span className="text-muted">Commissions Earned: </span>
                <strong className="font-mono tabular-nums text-primary">
                  {formatMoney(data.marketplaceStats.commissionTotal, settings)}
                </strong>
              </div>
            )}
          </div>
          {hasPermission('sellers') && (
            <Link
              to="/admin/sellers"
              className="text-xs font-semibold text-primary hover:underline whitespace-nowrap"
            >
              Manage Sellers &amp; Official Shops →
            </Link>
          )}
        </div>
      )}

      {/* 14-Day Revenue & Traffic Trend + Low Stock Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-8 bg-bg border border-border rounded-[var(--ab-radius-card)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-heading">
                14-Day Store Activity
              </h2>
              <p className="text-xs text-muted">
                Daily {chartMetric === 'revenue' ? 'revenue & order volume' : 'unique site visitors & page hits'}
              </p>
            </div>
            <div className="inline-flex p-0.5 rounded-[var(--ab-radius-btn)] bg-surface border border-border text-xs">
              <button
                type="button"
                onClick={() => setChartMetric('revenue')}
                className={`px-3 py-1 rounded-[var(--ab-radius-btn)] font-medium transition-colors cursor-pointer ${
                  chartMetric === 'revenue'
                    ? 'bg-bg text-heading shadow-xs'
                    : 'text-muted hover:text-heading'
                }`}
              >
                Revenue
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('visitors')}
                className={`px-3 py-1 rounded-[var(--ab-radius-btn)] font-medium transition-colors cursor-pointer ${
                  chartMetric === 'visitors'
                    ? 'bg-bg text-heading shadow-xs'
                    : 'text-muted hover:text-heading'
                }`}
              >
                Site Visitors
              </button>
            </div>
          </div>

          <div className="h-48 flex items-end gap-1.5 sm:gap-2 pt-4 border-t border-border">
            {data.dailyChart.map((d) => {
              const rawVal = chartMetric === 'revenue' ? d.revenue : d.visitors;
              const heightPct = rawVal === 0 ? 4 : Math.max(10, Math.round((rawVal / maxChartVal) * 100));
              const tip =
                chartMetric === 'revenue'
                  ? `${d.day}: ${formatMoney(d.revenue, settings)} (${d.orders} orders)`
                  : `${d.day}: ${d.visitors} visitors (${d.hits} hits)`;
              return (
                <div
                  key={d.day}
                  className="flex-1 flex flex-col items-center gap-1.5 group min-w-0"
                  title={tip}
                >
                  <span className="text-[10px] font-mono tabular-nums text-muted opacity-0 group-hover:opacity-100 transition-opacity truncate max-w-full">
                    {chartMetric === 'revenue' ? d.orders : d.visitors}
                  </span>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      style={{height: `${heightPct}%`}}
                      className={`w-full rounded-t transition-colors ${
                        rawVal === 0
                          ? 'bg-surface-alt'
                          : 'bg-primary/80 group-hover:bg-primary'
                      }`}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-muted tabular-nums">
                    {d.day.slice(8)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-4 bg-bg border border-border rounded-[var(--ab-radius-card)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-heading flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Low-Stock Alerts
            </h2>
            {hasPermission('products') && (
              <Link to="/admin/products" className="text-xs font-medium text-primary hover:underline">
                Restock →
              </Link>
            )}
          </div>
          {data.lowStockProducts.length === 0 ? (
            <p className="text-sm text-muted py-6 text-center">
              All active inventory items are above thresholds.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {data.lowStockProducts.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-heading truncate">{p.name}</p>
                    <p className="font-mono text-[11px] text-muted">
                      {p.sku} · {p.unit}
                    </p>
                  </div>
                  <span
                    className={`font-mono font-semibold tabular-nums shrink-0 ${
                      p.stock_quantity === 0 ? 'text-rose-600' : 'text-amber-600'
                    }`}
                  >
                    {p.stock_quantity} left
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Product Velocity: Most Bought vs Least Bought */}
      {showProducts && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-heading flex items-center gap-1.5">
                  <ArrowUpRight className="w-4 h-4 text-primary" />
                  Most Bought Products
                </h2>
                <p className="text-xs text-muted">Highest demand SKUs across Al Bazar</p>
              </div>
              <span className="text-xs font-mono text-muted">Top 8</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface border-b border-border text-muted">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Product</th>
                    <th className="px-4 py-2.5 text-right font-medium">Price</th>
                    <th className="px-4 py-2.5 text-right font-medium">Stock</th>
                    <th className="px-4 py-2.5 text-right font-medium">Sold</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.topSelling.map((p) => (
                    <tr key={p.id} className="hover:bg-surface/50">
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-heading truncate max-w-[200px]">
                          {p.name}
                        </p>
                        <p className="text-[11px] text-muted">
                          {p.category_name || 'Catalog'} · {p.unit}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-text">
                        {formatMoney(p.discount_price ?? p.price, settings)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-muted">
                        {p.stock_quantity}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-primary">
                        {p.sales_count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-heading flex items-center gap-1.5">
                  <TrendingDown className="w-4 h-4 text-amber-600" />
                  Least Bought / Slow Movers
                </h2>
                <p className="text-xs text-muted">Lowest-selling active items (consider promotions)</p>
              </div>
              <span className="text-xs font-mono text-muted">Bottom 8</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface border-b border-border text-muted">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Product</th>
                    <th className="px-4 py-2.5 text-right font-medium">Price</th>
                    <th className="px-4 py-2.5 text-right font-medium">Stock</th>
                    <th className="px-4 py-2.5 text-right font-medium">Sold</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.leastSelling.map((p) => (
                    <tr key={p.id} className="hover:bg-surface/50">
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-heading truncate max-w-[200px]">
                          {p.name}
                        </p>
                        <p className="text-[11px] text-muted">
                          {p.category_name || 'Catalog'} · {p.unit}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-text">
                        {formatMoney(p.discount_price ?? p.price, settings)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-muted">
                        {p.stock_quantity}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${
                          p.sales_count === 0 ? 'text-rose-600' : 'text-amber-600'
                        }`}
                      >
                        {p.sales_count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Most Active Customers & Category Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {showCustomers && (
          <section className="lg:col-span-7 bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-heading">
                  Most Active Customers
                </h2>
                <p className="text-xs text-muted">
                  Ranked by completed orders, spend, and recent activity
                </p>
              </div>
              <Link
                to="/admin/customers"
                className="text-xs font-medium text-primary hover:underline"
              >
                Full Userbase →
              </Link>
            </div>
            {data.mostActiveCustomers.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted">
                No registered customer accounts yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-surface border-b border-border text-muted">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                      <th className="px-4 py-2.5 text-left font-medium">Last Active</th>
                      <th className="px-4 py-2.5 text-right font-medium">Orders</th>
                      <th className="px-4 py-2.5 text-right font-medium">Total Spent</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.mostActiveCustomers.map((c) => (
                      <tr key={c.id} className="hover:bg-surface/50">
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-heading">{c.name}</p>
                          <p className="text-[11px] text-muted font-mono">
                            {c.phone || c.email || '—'}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 text-muted tabular-nums">
                          {c.last_active_at ? formatDateTime(c.last_active_at) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-heading">
                          {c.orders_count}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-primary">
                          {formatMoney(c.total_spent, settings)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {showProducts && (
          <section
            className={`${
              showCustomers ? 'lg:col-span-5' : 'lg:col-span-12'
            } bg-bg border border-border rounded-[var(--ab-radius-card)] p-5 space-y-4`}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-heading">
                  Sales by Category
                </h2>
                <p className="text-xs text-muted">Units sold per aisle</p>
              </div>
              {data.customerMetrics && (
                <span className="text-[11px] font-mono tabular-nums text-muted">
                  Guest vs Reg (30d): {data.customerMetrics.guestOrders30d}/
                  {data.customerMetrics.registeredOrders30d}
                </span>
              )}
            </div>
            <div className="space-y-3">
              {data.categorySales.map((cat) => {
                const pct = Math.max(4, Math.round((cat.total_sold / maxCatSold) * 100));
                return (
                  <div key={cat.id} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-heading truncate">{cat.name}</span>
                      <span className="font-mono tabular-nums text-muted shrink-0">
                        {cat.total_sold} sold ({cat.product_count} SKUs)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-surface-alt overflow-hidden">
                      <div
                        style={{width: `${pct}%`}}
                        className="h-full bg-primary rounded-full"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Recent Orders */}
      {showFinancials && (
        <section className="bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-heading">
              Recent Orders
            </h2>
            <Link to="/admin/orders" className="text-xs font-medium text-primary hover:underline">
              View All Orders →
            </Link>
          </div>
          {data.recentOrders.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted">No orders placed yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface border-b border-border text-muted">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Order</th>
                    <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                    <th className="px-4 py-2.5 text-left font-medium">Zone</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.recentOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-surface/50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-heading whitespace-nowrap">
                        {o.order_number}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-medium text-heading">{o.customer_name}</span>
                        <span className="text-muted ml-1.5">
                          · {o.is_guest ? 'Guest' : 'Account'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-muted">{o.delivery_zone_name}</td>
                      <td
                        className={`px-4 py-2.5 font-semibold ${ORDER_STATUS_META[o.status].textClass}`}
                      >
                        {ORDER_STATUS_META[o.status].label}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-heading">
                        {formatMoney(o.total_amount, settings)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
