import {
  AlertTriangle,
  BadgeCheck,
  Clock,
  DollarSign,
  FolderTree,
  Globe2,
  KeyRound,
  Package,
  ShoppingCart,
  Store,
  Upload,
  X,
} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {SearchInput} from '../../components/common/SearchInput';
import {useSellerAuth} from '../../context/SellerAuthContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {canTransitionOrderStatus} from '../../lib/orderTransitions';
import {formatDateTime, formatMoney, ORDER_STATUS_META} from '../../lib/format';
import type {OrderRecord, OrderStatus, Pagination, Shop} from '../../types';
import {Select} from '../../components/common/Select';

const STATUS_OPTIONS: OrderStatus[] = [
  'pending',
  'confirmed',
  'packed',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
];

export function SellerOverviewTab() {
  const {settings} = useStore();
  const {shop} = useSellerAuth();
  const [data, setData] = useState<{
    shop: Shop;
    summary: {
      totalOrders: number;
      pendingOrders: number;
      grossSales: number;
      totalCommission: number;
      netEarnings: number;
    };
    catalogStats: {
      products: number;
      categories: number;
      locations: number;
      lowStock: number;
    };
    topProducts: Array<{
      id: number;
      name: string;
      sku: string;
      price: number;
      discount_price: number | null;
      unit: string;
      stock_quantity: number;
      sales_count: number;
    }>;
    recentOrders: OrderRecord[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<any>('/api/seller/dashboard')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-48 bg-surface-alt rounded" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({length: 4}).map((_, idx) => (
            <div key={idx} className="h-24 bg-bg border border-border rounded-[var(--ab-radius-card)]" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="workspace-dashboard space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-bold text-heading">
              {data.shop.name} Overview
            </h1>
            {data.shop.is_verified === 1 && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
                <BadgeCheck className="w-4 h-4" />
                Verified Seller
              </span>
            )}
          </div>
          <p className="text-sm text-muted">
            {data.shop.city}, {data.shop.country} · Platform commission rate:{' '}
            <span className="font-mono font-semibold text-heading">
              {data.shop.commission_rate ?? 5}%
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to={`/shop/${shop?.slug || data.shop.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3.5 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-medium text-heading hover:bg-surface inline-flex items-center gap-1.5"
          >
            <Store className="w-3.5 h-3.5 text-primary" />
            View Public Shop
          </Link>
        </div>
      </div>

      {data.catalogStats.locations === 0 && (
        <div className="p-4 rounded-[var(--ab-radius-card)] border border-amber-300 bg-amber-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Add at least one <strong>Service Location</strong> so customers can choose shipping and check out from your shop.
            </span>
          </div>
          <Link
            to="/seller/locations"
            className="h-8 px-3 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold inline-flex items-center"
          >
            Configure Locations →
          </Link>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="workspace-kpi p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Gross Sales</span>
            <DollarSign className="w-4 h-4 text-primary" />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums text-heading">
            {formatMoney(data.summary.grossSales, settings)}
          </p>
          <p className="text-xs text-muted tabular-nums">
            {data.summary.totalOrders} total orders
          </p>
        </div>

        <div className="workspace-kpi p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Net Seller Payout</span>
            <Store className="w-4 h-4 text-primary" />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums text-primary">
            {formatMoney(data.summary.netEarnings, settings)}
          </p>
          <p className="text-xs text-muted tabular-nums">
            After {formatMoney(data.summary.totalCommission, settings)} platform fee
          </p>
        </div>

        <div className="workspace-kpi p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Pending Orders</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums text-heading">
            {data.summary.pendingOrders}
          </p>
          <p className="text-xs text-muted">Awaiting seller fulfillment</p>
        </div>

        <div className="workspace-kpi p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Shop Setup</span>
            <Package className="w-4 h-4 text-primary" />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums text-heading">
            {data.catalogStats.products} SKUs
          </p>
          <p className="text-xs text-muted tabular-nums">
            {data.catalogStats.categories} categories · {data.catalogStats.locations} locations
          </p>
        </div>
      </div>

      {/* Quick Action Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <Link
          to="/seller/categories"
          className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 hover:border-primary transition-colors flex items-center gap-3"
        >
          <FolderTree className="w-5 h-5 text-primary shrink-0" />
          <div>
            <p className="font-semibold text-heading text-sm">Manage Categories</p>
            <p className="text-muted">Organize custom aisles inside your shop</p>
          </div>
        </Link>
        <Link
          to="/seller/products"
          className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 hover:border-primary transition-colors flex items-center gap-3"
        >
          <Package className="w-5 h-5 text-primary shrink-0" />
          <div>
            <p className="font-semibold text-heading text-sm">Manage Products &amp; Fees</p>
            <p className="text-muted">Set prices, stock, discounts, and item fees</p>
          </div>
        </Link>
        <Link
          to="/seller/locations"
          className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 hover:border-primary transition-colors flex items-center gap-3"
        >
          <Globe2 className="w-5 h-5 text-primary shrink-0" />
          <div>
            <p className="font-semibold text-heading text-sm">Service Locations &amp; Rates</p>
            <p className="text-muted">Set countries, cities, and shipping rules</p>
          </div>
        </Link>
      </div>

      {/* Recent Shop Orders */}
      <section className="bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-heading flex items-center gap-2">
            <ShoppingCart className="w-4 h-4 text-primary" />
            Recent Shop Orders
          </h2>
          <Link to="/seller/orders" className="text-xs font-medium text-primary hover:underline">
            Manage All Orders →
          </Link>
        </div>
        {data.recentOrders.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted">
            No orders placed for your shop yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-surface border-b border-border text-muted">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Order</th>
                  <th className="px-4 py-2.5 text-left font-medium">Customer &amp; Area</th>
                  <th className="px-4 py-2.5 text-left font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Total</th>
                  <th className="px-4 py-2.5 text-right font-medium">Your Net Payout</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.recentOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-surface/50">
                    <td className="px-4 py-2.5 font-mono font-semibold text-heading">
                      {o.order_number}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-heading">{o.customer_name}</span>
                      <span className="text-muted ml-1.5">· {o.delivery_zone_name}</span>
                    </td>
                    <td className={`px-4 py-2.5 font-semibold ${ORDER_STATUS_META[o.status].textClass}`}>
                      {ORDER_STATUS_META[o.status].label}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-heading">
                      {formatMoney(o.total_amount, settings)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-primary">
                      {formatMoney(o.seller_net_amount ?? o.total_amount, settings)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function SellerShopSettingsTab() {
  const {addToast} = useStore();
  const {shop, refresh, setShop} = useSellerAuth();
  const [name, setName] = useState(shop?.name || '');
  const [tagline, setTagline] = useState(shop?.tagline || '');
  const [description, setDescription] = useState(shop?.description || '');
  const [logoUrl, setLogoUrl] = useState(shop?.logo_url || '');
  const [bannerUrl, setBannerUrl] = useState(shop?.banner_url || '');
  const [country, setCountry] = useState(shop?.country || 'Bangladesh');
  const [city, setCity] = useState(shop?.city || 'Dhaka');
  const [address, setAddress] = useState(shop?.address || '');
  const [supportEmail, setSupportEmail] = useState(shop?.support_email || '');
  const [supportPhone, setSupportPhone] = useState(shop?.support_phone || '');
  const [currencyCode, setCurrencyCode] = useState(shop?.currency_code || 'BDT');
  const [currencySymbol, setCurrencySymbol] = useState(shop?.currency_symbol || '৳');
  const [handlingFee, setHandlingFee] = useState(String(shop?.handling_fee ?? 0));
  const [handlingFeeLabel, setHandlingFeeLabel] = useState(
    shop?.handling_fee_label || 'Packaging & Service Fee'
  );
  const [minOrderAmount, setMinOrderAmount] = useState(String(shop?.min_order_amount ?? 0));
  const [freeDeliveryMin, setFreeDeliveryMin] = useState(
    shop?.free_delivery_min !== null && shop?.free_delivery_min !== undefined
      ? String(shop.free_delivery_min)
      : ''
  );
  const [serviceScope, setServiceScope] = useState<
    'local' | 'national' | 'regional' | 'global'
  >(shop?.service_scope || 'regional');
  const [status, setStatus] = useState<'active' | 'paused'>(
    shop?.status === 'paused' ? 'paused' : 'active'
  );
  const [saving, setSaving] = useState(false);

  // Password change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);

  useEffect(() => {
    apiFetch<{shop: Shop}>('/api/seller/shop')
      .then((res) => {
        const s = res.shop;
        setShop(s);
        setName(s.name || '');
        setTagline(s.tagline || '');
        setDescription(s.description || '');
        setLogoUrl(s.logo_url || '');
        setBannerUrl(s.banner_url || '');
        setCountry(s.country || 'Bangladesh');
        setCity(s.city || 'Dhaka');
        setAddress(s.address || '');
        setSupportEmail(s.support_email || '');
        setSupportPhone(s.support_phone || '');
        setCurrencyCode(s.currency_code || 'BDT');
        setCurrencySymbol(s.currency_symbol || '৳');
        setHandlingFee(String(s.handling_fee ?? 0));
        setHandlingFeeLabel(s.handling_fee_label || 'Packaging & Service Fee');
        setMinOrderAmount(String(s.min_order_amount ?? 0));
        setFreeDeliveryMin(
          s.free_delivery_min !== null && s.free_delivery_min !== undefined
            ? String(s.free_delivery_min)
            : ''
        );
        setServiceScope(s.service_scope || 'regional');
        setStatus(s.status === 'paused' ? 'paused' : 'active');
      })
      .catch(() => {});
  }, []);

  const uploadSingle = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (u: string) => void
  ) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append('images', f);
    try {
      const res = await apiFetch<{urls: string[]}>('/api/seller/upload', {
        method: 'POST',
        body: fd,
      });
      setter(res.urls[0]);
      addToast('Image uploaded.');
    } catch (err: any) {
      addToast(err?.message || 'Upload failed.', 'error');
    }
  };

  const handleSaveShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{shop: Shop}>('/api/seller/shop', {
        method: 'PUT',
        body: JSON.stringify({
          name,
          tagline,
          description,
          logo_url: logoUrl,
          banner_url: bannerUrl,
          country,
          city,
          address,
          support_email: supportEmail,
          support_phone: supportPhone,
          currency_code: currencyCode,
          currency_symbol: currencySymbol,
          handling_fee: Number(handlingFee) || 0,
          handling_fee_label: handlingFeeLabel,
          min_order_amount: Number(minOrderAmount) || 0,
          free_delivery_min: freeDeliveryMin.trim() ? Number(freeDeliveryMin) : null,
          service_scope: serviceScope,
          status,
        }),
      });
      setShop(res.shop);
      addToast('Shop profile and pricing rules saved.');
      refresh();
    } catch (err: any) {
      addToast(err?.message || 'Could not update shop.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpdatingPw(true);
    try {
      await apiFetch('/api/seller/auth/password', {
        method: 'PUT',
        body: JSON.stringify({currentPassword, newPassword}),
      });
      setCurrentPassword('');
      setNewPassword('');
      addToast('Seller password updated.');
    } catch (err: any) {
      addToast(err?.message || 'Could not update password.', 'error');
    } finally {
      setUpdatingPw(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-heading">
          Shop Profile, Branding &amp; Defaults
        </h1>
        <p className="text-sm text-muted">
          Configure how your storefront looks to customers, base handling fees, and order visibility.
        </p>
      </div>

      <form
        onSubmit={handleSaveShop}
        className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border text-xs">
          <div>
            <span className="text-muted">Public URL: </span>
            <span className="font-mono font-semibold text-heading">/shop/{shop?.slug}</span>
          </div>
          <div className="flex items-center gap-4 text-muted">
            <span>
              Admin Commission Rate:{' '}
              <strong className="font-mono text-heading">{shop?.commission_rate ?? 5}%</strong>
            </span>
            <span>
              Verification:{' '}
              <strong className={shop?.is_verified ? 'text-primary' : 'text-heading'}>
                {shop?.is_verified ? 'Verified' : 'Standard'}
              </strong>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-heading mb-1">Shop Name *</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">Tagline</label>
            <input
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">Country *</label>
            <input
              required
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">City *</label>
            <input
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">Support Email</label>
            <input
              type="email"
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">Support Phone</label>
            <input
              value={supportPhone}
              onChange={(e) => setSupportPhone(e.target.value)}
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-heading mb-1">Shop Address</label>
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-heading mb-1">
            About Your Shop
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-heading mb-1">Logo URL</label>
            <div className="flex gap-2">
              <input
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                className="flex-1 h-9 px-3 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
              <label className="h-9 px-3 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface cursor-pointer inline-flex items-center gap-1">
                <Upload className="w-3.5 h-3.5" />
                Upload
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => uploadSingle(e, setLogoUrl)}
                  className="hidden"
                />
              </label>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">Banner URL</label>
            <div className="flex gap-2">
              <input
                value={bannerUrl}
                onChange={(e) => setBannerUrl(e.target.value)}
                className="flex-1 h-9 px-3 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
              <label className="h-9 px-3 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface cursor-pointer inline-flex items-center gap-1">
                <Upload className="w-3.5 h-3.5" />
                Upload
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => uploadSingle(e, setBannerUrl)}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-border">
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Flat Handling Fee
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={handlingFee}
              onChange={(e) => setHandlingFee(e.target.value)}
              className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Handling Fee Label
            </label>
            <input
              value={handlingFeeLabel}
              onChange={(e) => setHandlingFeeLabel(e.target.value)}
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Shop Min Order
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={minOrderAmount}
              onChange={(e) => setMinOrderAmount(e.target.value)}
              className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Shop Free Delivery Above
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={freeDeliveryMin}
              onChange={(e) => setFreeDeliveryMin(e.target.value)}
              placeholder="Optional"
              className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Service Coverage Scope
            </label>
            <Select
              value={serviceScope}
              onChange={(e) =>
                setServiceScope(
                  e.target.value as 'local' | 'national' | 'regional' | 'global'
                )
              }
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            >
              <option value="local">Local City</option>
              <option value="regional">Regional Hubs</option>
              <option value="national">Nationwide</option>
              <option value="global">Global / Cross-Border</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Storefront Visibility
            </label>
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'active' | 'paused')}
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            >
              <option value="active">Active (Accepting Orders)</option>
              <option value="paused">Paused (Temporarily Hidden)</option>
            </Select>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="h-10 px-6 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60"
        >
          {saving ? 'Saving...' : 'Save Shop Settings'}
        </button>
      </form>

      {/* Password Security */}
      <form
        onSubmit={handlePasswordChange}
        className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-6 space-y-4"
      >
        <h2 className="font-display text-base font-semibold text-heading flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-primary" />
          Seller Account Password
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            required
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          />
          <input
            required
            type="password"
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (8+ chars, letter & digit)"
            className="h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          />
        </div>
        <button
          type="submit"
          disabled={updatingPw}
          className="h-9 px-5 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-semibold text-heading hover:bg-surface cursor-pointer disabled:opacity-60"
        >
          {updatingPw ? 'Updating...' : 'Update Password'}
        </button>
      </form>
    </div>
  );
}

export function SellerOrdersTab() {
  const {settings, addToast} = useStore();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [statusNote, setStatusNote] = useState('');

  const loadOrders = async (searchOverride?: string, pageOverride?: number) => {
    setLoading(true);
    try {
      const qSearch = searchOverride !== undefined ? searchOverride : search;
      const qPage = pageOverride !== undefined ? pageOverride : page;
      const p = new URLSearchParams({
        page: String(qPage),
        limit: '15',
        status: statusFilter,
      });
      if (qSearch.trim()) p.set('search', qSearch.trim());
      const res = await apiFetch<{items: OrderRecord[]; pagination: Pagination}>(
        `/api/seller/orders?${p.toString()}`
      );
      setOrders(res.items);
      setPagination(res.pagination);
    } catch (err: any) {
      addToast(err?.message || 'Could not load shop orders.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, [page, statusFilter]);

  const openOrder = async (id: number) => {
    try {
      const res = await apiFetch<{order: OrderRecord}>(`/api/seller/orders/${id}`);
      setSelectedOrder(res.order);
      setStatusNote('');
    } catch (err: any) {
      addToast(err?.message || 'Could not load order details.', 'error');
    }
  };

  const handleStatusUpdate = async (newStatus: OrderStatus) => {
    if (!selectedOrder) return;
    try {
      await apiFetch(`/api/seller/orders/${selectedOrder.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({status: newStatus, note: statusNote}),
      });
      addToast(`Updated order to ${ORDER_STATUS_META[newStatus].label}.`);
      openOrder(selectedOrder.id);
      loadOrders();
    } catch (err: any) {
      addToast(err?.message || 'Update failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-heading">
          Shop Orders &amp; Fulfillment
        </h1>
        <p className="text-sm text-muted">
          Track and fulfill customer orders placed exclusively with your storefront.
        </p>
      </div>

      <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 flex flex-wrap items-center justify-between gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            loadOrders(search, 1);
          }}
          className="w-full sm:w-80"
        >
          <SearchInput
            size="sm"
            value={search}
            onChange={setSearch}
            onClear={() => {
              setPage(1);
              loadOrders('', 1);
            }}
            placeholder="Order #, customer, or phone..."
            ariaLabel="Search shop orders"
          />
        </form>
        <Select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="h-9 px-3 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
        >
          <option value="all">All Statuses</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {ORDER_STATUS_META[s].label}
            </option>
          ))}
        </Select>
      </div>

      <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-muted">Loading orders...</div>
        ) : orders.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted">
            No orders found matching this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-surface border-b border-border text-muted">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Order</th>
                  <th className="px-4 py-3 text-left font-medium">Customer</th>
                  <th className="px-4 py-3 text-left font-medium">Delivery Zone</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Total</th>
                  <th className="px-4 py-3 text-right font-medium">Net Payout</th>
                  <th className="px-4 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {orders.map((o) => (
                  <tr key={o.id} className="hover:bg-surface/60">
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-heading">{o.order_number}</p>
                      <p className="text-[11px] text-muted">{formatDateTime(o.created_at)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-heading">{o.customer_name}</p>
                      <p className="font-mono text-[11px] text-muted">{o.customer_phone}</p>
                    </td>
                    <td className="px-4 py-3 text-muted">{o.delivery_zone_name}</td>
                    <td className={`px-4 py-3 font-semibold ${ORDER_STATUS_META[o.status].textClass}`}>
                      {ORDER_STATUS_META[o.status].label}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-heading">
                      {formatMoney(o.total_amount, settings)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-primary">
                      {formatMoney(o.seller_net_amount ?? o.total_amount, settings)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openOrder(o.id)}
                        className="px-3 py-1.5 rounded-[var(--ab-radius-btn)] border border-border font-medium text-heading hover:bg-surface cursor-pointer"
                      >
                        Fulfill / View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pagination.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-border flex items-center justify-between text-xs text-muted">
            <span>
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1 rounded border border-border disabled:opacity-50 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded border border-border disabled:opacity-50 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setSelectedOrder(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-bg w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[var(--ab-radius-card)] border border-border p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <h2 className="font-mono text-xl font-bold text-heading">
                  {selectedOrder.order_number}
                </h2>
                <p className="text-xs text-muted">
                  Placed {formatDateTime(selectedOrder.created_at)} · Cash on Delivery
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1 text-muted hover:text-heading cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1">
                <p className="font-semibold text-muted">Recipient &amp; Address</p>
                <p className="font-semibold text-heading text-sm">
                  {selectedOrder.customer_name}
                </p>
                <p className="font-mono text-text">{selectedOrder.customer_phone}</p>
                <p className="text-text">{selectedOrder.delivery_address}</p>
                <p className="text-muted">Zone: {selectedOrder.delivery_zone_name}</p>
                {selectedOrder.order_note && (
                  <p className="text-amber-700 pt-1">Note: {selectedOrder.order_note}</p>
                )}
              </div>
              <div className="space-y-2">
                <p className="font-semibold text-muted">Update Fulfillment Status</p>
                <Select
                  value={selectedOrder.status}
                  onChange={(e) => handleStatusUpdate(e.target.value as OrderStatus)}
                  className="w-full h-9 px-3 text-xs font-semibold border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s} disabled={!canTransitionOrderStatus(selectedOrder.status, s, selectedOrder.payment_method)}>
                      {ORDER_STATUS_META[s].label}
                    </option>
                  ))}
                </Select>
                <input
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  placeholder="Optional tracking/status note..."
                  className="w-full h-8 px-3 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
            </div>

            <div className="border-t border-border pt-4 space-y-2 text-xs">
              <p className="font-semibold text-heading">Ordered Items</p>
              <div className="divide-y divide-border">
                {selectedOrder.items?.map((item, idx) => (
                  <div key={idx} className="py-2 flex items-center justify-between">
                    <div>
                      <p className="font-medium text-heading">
                        {item.product_name} × {item.quantity}
                      </p>
                      <p className="text-muted font-mono">
                        {item.product_sku} · {item.product_unit}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-heading">
                      {formatMoney(item.line_total, settings)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="border-t border-border pt-3 space-y-1 max-w-xs ml-auto">
                <div className="flex justify-between text-muted">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(selectedOrder.subtotal, settings)}
                  </span>
                </div>
                {(selectedOrder.service_fee ?? 0) > 0 && (
                  <div className="flex justify-between text-muted">
                    <span>Shop &amp; Item Fees</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(selectedOrder.service_fee || 0, settings)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-muted">
                  <span>Shipping</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(selectedOrder.delivery_charge, settings)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-heading pt-1 border-t border-border">
                  <span>Customer COD Total</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(selectedOrder.total_amount, settings)}
                  </span>
                </div>
                <div className="flex justify-between text-rose-700">
                  <span>Platform Commission</span>
                  <span className="font-mono tabular-nums">
                    −{formatMoney(selectedOrder.platform_commission || 0, settings)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-primary pt-1 border-t border-border">
                  <span>Seller Net Payout</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(
                      selectedOrder.seller_net_amount ?? selectedOrder.total_amount,
                      settings
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
