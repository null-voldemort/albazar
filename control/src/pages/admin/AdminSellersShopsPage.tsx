import {
  Activity,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Globe2,
  MapPin,
  Plus,
  RefreshCw,
  ShieldAlert,
  Store,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {SearchInput} from '../../components/common/SearchInput';
import {useStore} from '../../context/StoreContext';
import {useAdminAuth} from '../../context/AdminAuthContext';
import {AdminIdentityTimeline} from '../../components/admin/AdminIdentityTimeline';
import {apiFetch} from '../../lib/api';
import {formatDateTime, formatMoney} from '../../lib/format';
import type {Shop, ShopServiceLocation} from '../../types';
import {Select} from '../../components/common/Select';

interface AdminSellerRow {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  country: string;
  city: string;
  business_type: string;
  notes: string;
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  rejection_reason: string;
  is_blocked: number;
  last_active_at: string | null;
  login_count: number;
  created_at: string;
  shop_id: number | null;
  shop_name: string | null;
  shop_slug: string | null;
  shop_status: string | null;
  is_verified: number;
  commission_rate: number;
  handling_fee: number;
  service_scope: string;
  product_count: number;
  order_count: number;
  gross_revenue: number;
}

interface AdminShopRow extends Shop {
  seller_name?: string | null;
  seller_email?: string | null;
  seller_status?: string | null;
  category_count?: number;
  order_count?: number;
  gross_revenue?: number;
  commission_earned?: number;
}

export function AdminSellersShopsPage() {
  const {settings, addToast, refreshBootstrap} = useStore();
  const {admin} = useAdminAuth();
  const [timelineSellerId, setTimelineSellerId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<'sellers' | 'shops'>('sellers');

  // Sellers state
  const [sellers, setSellers] = useState<AdminSellerRow[]>([]);
  const [counts, setCounts] = useState({
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
  });
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending' | 'approved' | 'rejected' | 'suspended'
  >('all');
  const [search, setSearch] = useState('');
  const [loadingSellers, setLoadingSellers] = useState(true);

  // Shops state
  const [shops, setShops] = useState<AdminShopRow[]>([]);
  const [loadingShops, setLoadingShops] = useState(true);

  // Seller Review Modal
  const [reviewTarget, setReviewTarget] = useState<{
    seller: AdminSellerRow;
    action: 'approve' | 'reject' | 'suspend' | 'unsuspend';
  } | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [reviewCommission, setReviewCommission] = useState('5');
  const [reviewVerified, setReviewVerified] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);

  // Open Official Shop Modal
  const [officialModalOpen, setOfficialModalOpen] = useState(false);
  const [offName, setOffName] = useState('');
  const [offTagline, setOffTagline] = useState('');
  const [offDescription, setOffDescription] = useState('');
  const [offCountry, setOffCountry] = useState('Bangladesh');
  const [offCity, setOffCity] = useState('Dhaka');
  const [offScope, setOffScope] = useState<'local' | 'national' | 'regional' | 'global'>('global');
  const [offHandlingFee, setOffHandlingFee] = useState('0');
  const [offSeedLocations, setOffSeedLocations] = useState(true);
  const [creatingOfficial, setCreatingOfficial] = useState(false);

  // Manage Shop Settings Modal
  const [editShop, setEditShop] = useState<AdminShopRow | null>(null);
  const [editCommission, setEditCommission] = useState('5');
  const [editVerified, setEditVerified] = useState(false);
  const [editStatus, setEditStatus] = useState<'active' | 'paused' | 'suspended' | 'pending'>('active');
  const [savingShop, setSavingShop] = useState(false);

  // Manage Shop Service Locations Modal
  const [locShop, setLocShop] = useState<AdminShopRow | null>(null);
  const [shopLocations, setShopLocations] = useState<ShopServiceLocation[]>([]);
  const [locCountry, setLocCountry] = useState('Bangladesh');
  const [locCity, setLocCity] = useState('');
  const [locCode, setLocCode] = useState('');
  const [locFee, setLocFee] = useState('80');
  const [locEta, setLocEta] = useState('1-3 business days');

  const loadSellers = async (searchOverride?: string) => {
    setLoadingSellers(true);
    try {
      const q = new URLSearchParams({status: statusFilter});
      const sVal = searchOverride !== undefined ? searchOverride : search;
      if (sVal.trim()) q.set('search', sVal.trim());
      const res = await apiFetch<{
        items: AdminSellerRow[];
        counts: typeof counts;
      }>(`/api/admin/sellers?${q.toString()}`);
      setSellers(res.items);
      setCounts(res.counts);
    } catch (err: any) {
      addToast(err?.message || 'Could not load seller applications.', 'error');
    } finally {
      setLoadingSellers(false);
    }
  };

  const loadShops = async () => {
    setLoadingShops(true);
    try {
      const res = await apiFetch<{items: AdminShopRow[]}>('/api/admin/shops');
      setShops(res.items);
    } catch (err: any) {
      addToast(err?.message || 'Could not load shops.', 'error');
    } finally {
      setLoadingShops(false);
    }
  };

  useEffect(() => {
    loadSellers();
  }, [statusFilter]);

  useEffect(() => {
    loadShops();
  }, []);

  const openReviewModal = (
    seller: AdminSellerRow,
    action: 'approve' | 'reject' | 'suspend' | 'unsuspend'
  ) => {
    setReviewTarget({seller, action});
    setReviewReason('');
    setReviewCommission(String(seller.commission_rate ?? 5));
    setReviewVerified(seller.is_verified === 1);
  };

  const handleConfirmReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setSubmittingReview(true);
    try {
      const result = await apiFetch<{ok: boolean; revokedSessions?: number}>(`/api/admin/sellers/${reviewTarget.seller.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: reviewTarget.action,
          reason: reviewReason,
          commission_rate:
            reviewTarget.action === 'approve' ? Number(reviewCommission) : undefined,
          is_verified:
            reviewTarget.action === 'approve' ? reviewVerified : undefined,
        }),
      });
      addToast(
        `Seller ${reviewTarget.seller.full_name} marked as ${reviewTarget.action}. ${result.revokedSessions || 0} active session(s) revoked.`
      );
      setReviewTarget(null);
      await Promise.all([loadSellers(), loadShops()]);
      refreshBootstrap();
    } catch (err: any) {
      addToast(err?.message || 'Review action failed.', 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleCreateOfficialShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingOfficial(true);
    try {
      const res = await apiFetch<{id: number; slug: string}>('/api/admin/shops', {
        method: 'POST',
        body: JSON.stringify({
          name: offName,
          tagline: offTagline,
          description: offDescription,
          country: offCountry,
          city: offCity,
          service_scope: offScope,
          handling_fee: Number(offHandlingFee) || 0,
          seed_default_locations: offSeedLocations,
        }),
      });
      addToast(`Opened Official Shop "${offName}" (/shop/${res.slug}).`);
      setOfficialModalOpen(false);
      setOffName('');
      setOffTagline('');
      setOffDescription('');
      await loadShops();
      refreshBootstrap();
    } catch (err: any) {
      addToast(err?.message || 'Could not open official shop.', 'error');
    } finally {
      setCreatingOfficial(false);
    }
  };

  const handleSaveShopAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editShop) return;
    setSavingShop(true);
    try {
      await apiFetch(`/api/admin/shops/${editShop.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          commission_rate: Number(editCommission) || 0,
          is_verified: editVerified,
          status: editStatus,
        }),
      });
      addToast(`Updated settings for ${editShop.name}.`);
      setEditShop(null);
      await loadShops();
      refreshBootstrap();
    } catch (err: any) {
      addToast(err?.message || 'Could not update shop.', 'error');
    } finally {
      setSavingShop(false);
    }
  };

  const openLocationsModal = async (shop: AdminShopRow) => {
    setLocShop(shop);
    setLocCity('');
    setLocCode('');
    try {
      const res = await apiFetch<{items: ShopServiceLocation[]}>(
        `/api/admin/shops/${shop.id}/locations`
      );
      setShopLocations(res.items);
    } catch (err: any) {
      addToast(err?.message || 'Could not load shop locations.', 'error');
    }
  };

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locShop) return;
    try {
      await apiFetch(`/api/admin/shops/${locShop.id}/locations`, {
        method: 'POST',
        body: JSON.stringify({
          country: locCountry,
          region_city: locCity,
          area_code: locCode,
          shipping_fee: Number(locFee) || 0,
          estimated_delivery: locEta,
          is_active: true,
        }),
      });
      addToast('Service location added to shop.');
      setLocCity('');
      setLocCode('');
      const res = await apiFetch<{items: ShopServiceLocation[]}>(
        `/api/admin/shops/${locShop.id}/locations`
      );
      setShopLocations(res.items);
      loadShops();
    } catch (err: any) {
      addToast(err?.message || 'Could not add location.', 'error');
    }
  };

  const handleDeleteLocation = async (locId: number) => {
    if (!locShop) return;
    try {
      await apiFetch(`/api/admin/shops/${locShop.id}/locations/${locId}`, {
        method: 'DELETE',
      });
      setShopLocations((prev) => prev.filter((l) => l.id !== locId));
      loadShops();
    } catch (err: any) {
      addToast(err?.message || 'Could not remove location.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-heading">
            Sellers &amp; Marketplace Shops
          </h1>
          <p className="text-sm text-muted">
            Approve global seller applications, adjust platform commissions, verify merchants, or open new Al Bazar Official Shops.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOfficialModalOpen(true)}
          className="h-9 inline-flex items-center gap-1.5 px-4 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Open Official Shop
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
          <span className="text-xs text-muted">Pending Applications</span>
          <p className="font-mono text-2xl font-bold tabular-nums text-amber-600">
            {counts.pending}
          </p>
        </div>
        <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
          <span className="text-xs text-muted">Approved Sellers</span>
          <p className="font-mono text-2xl font-bold tabular-nums text-primary">
            {counts.approved}
          </p>
        </div>
        <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
          <span className="text-xs text-muted">Active Shops</span>
          <p className="font-mono text-2xl font-bold tabular-nums text-heading">
            {shops.filter((s) => s.status === 'active').length}
          </p>
        </div>
        <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
          <span className="text-xs text-muted">Official Platform Stores</span>
          <p className="font-mono text-2xl font-bold tabular-nums text-heading">
            {shops.filter((s) => s.is_official === 1).length}
          </p>
        </div>
      </div>

      {/* View Switcher */}
      <div className="inline-flex p-1 bg-bg border border-border rounded-[var(--ab-radius-btn)]">
        <button
          type="button"
          onClick={() => setActiveTab('sellers')}
          className={`px-4 py-1.5 text-xs font-semibold rounded-[var(--ab-radius-btn)] cursor-pointer transition-colors ${
            activeTab === 'sellers'
              ? 'bg-primary text-primary-contrast'
              : 'text-muted hover:text-heading'
          }`}
        >
          Seller Applications &amp; Merchants ({sellers.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('shops')}
          className={`px-4 py-1.5 text-xs font-semibold rounded-[var(--ab-radius-btn)] cursor-pointer transition-colors ${
            activeTab === 'shops'
              ? 'bg-primary text-primary-contrast'
              : 'text-muted hover:text-heading'
          }`}
        >
          All Marketplace &amp; Official Shops ({shops.length})
        </button>
      </div>

      {activeTab === 'sellers' ? (
        <div className="space-y-4">
          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 flex flex-wrap items-center justify-between gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadSellers(search);
              }}
              className="w-full sm:w-80"
            >
              <SearchInput
                size="sm"
                value={search}
                onChange={setSearch}
                onClear={() => loadSellers('')}
                placeholder="Search merchant name, email, shop, country..."
                ariaLabel="Search sellers"
              />
            </form>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(['all', 'pending', 'approved', 'rejected', 'suspended'] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-[var(--ab-radius-btn)] border capitalize cursor-pointer ${
                      statusFilter === st
                        ? 'bg-primary-soft border-primary/40 text-primary font-semibold'
                        : 'border-border text-muted hover:text-heading'
                    }`}
                  >
                    {st}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
            {loadingSellers ? (
              <div className="p-8 text-center text-sm text-muted">Loading merchants...</div>
            ) : sellers.length === 0 ? (
              <div className="p-10 text-center text-sm text-muted">
                No seller applications match this filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-surface border-b border-border text-muted">
                    <tr>
                      <th className="px-4 py-3 text-left font-medium">Merchant &amp; Contact</th>
                      <th className="px-4 py-3 text-left font-medium">Proposed Shop</th>
                      <th className="px-4 py-3 text-left font-medium">Location</th>
                      <th className="px-4 py-3 text-left font-medium">Status</th>
                      <th className="px-4 py-3 text-right font-medium">Metrics</th>
                      <th className="px-4 py-3 text-right font-medium">Decision</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sellers.map((sel) => (
                      <tr key={sel.id} className="hover:bg-surface/60">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-heading text-sm">
                            {sel.full_name}
                          </p>
                          <p className="font-mono text-[11px] text-muted">
                            {sel.email} · {sel.phone}
                          </p>
                          <p className="text-[11px] text-muted mt-0.5">
                            {sel.business_type} · Applied {formatDateTime(sel.created_at)}
                          </p>
                        </td>
                        <td className="px-4 py-3 max-w-[230px]">
                          <p className="font-semibold text-heading">
                            {sel.shop_name || '—'}
                          </p>
                          {sel.notes && (
                            <p className="text-[11px] text-muted line-clamp-2 mt-0.5">
                              {sel.notes}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-muted">
                          {sel.city}, {sel.country}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-semibold capitalize ${
                              sel.status === 'approved'
                                ? 'text-primary'
                                : sel.status === 'pending'
                                ? 'text-amber-600'
                                : 'text-rose-600'
                            }`}
                          >
                            {sel.status}
                          </span>
                          {sel.rejection_reason && (
                            <p className="text-[11px] text-muted max-w-[160px] truncate">
                              {sel.rejection_reason}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-muted">
                          <p>{sel.product_count} SKUs · {sel.order_count} orders</p>
                          <p className="text-heading font-semibold">
                            {formatMoney(sel.gross_revenue || 0, settings)}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                          {admin?.role === 'admin' && (
                            <button type="button" onClick={() => setTimelineSellerId(sel.id)} title="View account activity" aria-label={`View activity for ${sel.full_name}`} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-semibold text-muted hover:bg-surface hover:text-heading">
                              <Activity className="h-3.5 w-3.5" /> Activity
                            </button>
                          )}
                          {(sel.status === 'pending' || sel.status === 'rejected') && (
                            <button
                              type="button"
                              onClick={() => openReviewModal(sel, 'approve')}
                              className="px-2.5 py-1 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast font-semibold hover:bg-primary-hover cursor-pointer"
                            >
                              Approve
                            </button>
                          )}
                          {sel.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => openReviewModal(sel, 'reject')}
                              className="px-2.5 py-1 rounded-[var(--ab-radius-btn)] border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              Reject
                            </button>
                          )}
                          {sel.status === 'approved' && (
                            <button
                              type="button"
                              onClick={() => openReviewModal(sel, 'suspend')}
                              className="px-2.5 py-1 rounded-[var(--ab-radius-btn)] border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              Suspend
                            </button>
                          )}
                          {sel.status === 'suspended' && (
                            <button
                              type="button"
                              onClick={() => openReviewModal(sel, 'unsuspend')}
                              className="px-2.5 py-1 rounded-[var(--ab-radius-btn)] border border-border text-heading hover:bg-surface cursor-pointer"
                            >
                              Restore
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-heading">
                Official &amp; Third-Party Storefronts
              </h2>
              <p className="text-xs text-muted">
                Configure commission rates, verification status, visibility, and service locations.
              </p>
            </div>
            <button
              type="button"
              onClick={loadShops}
              className="h-8 px-2.5 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingShops ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-surface border-b border-border text-muted">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Shop</th>
                  <th className="px-4 py-3 text-left font-medium">Type &amp; Owner</th>
                  <th className="px-4 py-3 text-right font-medium">Catalog / Zones</th>
                  <th className="px-4 py-3 text-right font-medium">Commission</th>
                  <th className="px-4 py-3 text-right font-medium">Sales</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shops.map((sh) => (
                  <tr key={sh.id} className="hover:bg-surface/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <Link
                          to={`/shop/${sh.slug}`}
                          target="_blank"
                          className="font-semibold text-heading text-sm hover:text-primary"
                        >
                          {sh.name}
                        </Link>
                        {sh.is_verified === 1 && (
                          <BadgeCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] text-muted">
                        {sh.city}, {sh.country} · <span className="font-mono">/{sh.slug}</span>
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-heading">
                        {sh.is_official === 1 ? 'Official Platform Store' : 'Merchant Shop'}
                      </p>
                      <p className="text-[11px] text-muted">
                        {sh.seller_name ? `${sh.seller_name} (${sh.seller_email})` : 'Platform Operated'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-muted">
                      {sh.product_count ?? 0} SKUs · {sh.location_count ?? 0} areas
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-heading">
                      {sh.commission_rate ?? 0}%
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <p className="font-semibold text-heading">
                        {formatMoney(sh.gross_revenue ?? 0, settings)}
                      </p>
                      {(sh.commission_earned ?? 0) > 0 && (
                        <p className="text-[11px] text-primary">
                          Fee: {formatMoney(sh.commission_earned || 0, settings)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 capitalize">
                      <span
                        className={
                          sh.status === 'active'
                            ? 'text-primary font-semibold'
                            : sh.status === 'suspended'
                            ? 'text-rose-600 font-semibold'
                            : 'text-amber-600 font-semibold'
                        }
                      >
                        {sh.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openLocationsModal(sh)}
                        className="px-2.5 py-1 rounded-[var(--ab-radius-btn)] border border-border text-heading hover:bg-surface cursor-pointer"
                      >
                        Locations ({sh.location_count ?? 0})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditShop(sh);
                          setEditCommission(String(sh.commission_rate ?? 5));
                          setEditVerified(sh.is_verified === 1);
                          setEditStatus(
                            (sh.status as 'active' | 'paused' | 'suspended' | 'pending') || 'active'
                          );
                        }}
                        className="px-2.5 py-1 rounded-[var(--ab-radius-btn)] border border-border text-heading font-medium hover:bg-surface cursor-pointer"
                      >
                        Configure
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Review Seller Decision Modal */}
      {reviewTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setReviewTarget(null)}
        >
          <form
            onSubmit={handleConfirmReview}
            onClick={(e) => e.stopPropagation()}
            className="bg-bg w-full max-w-md rounded-[var(--ab-radius-card)] border border-border p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                {reviewTarget.action === 'approve' ? (
                  <CheckCircle2 className="w-5 h-5 text-primary" />
                ) : reviewTarget.action === 'reject' ? (
                  <XCircle className="w-5 h-5 text-rose-600" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-amber-600" />
                )}
                <h2 className="font-display text-base font-bold text-heading capitalize">
                  {reviewTarget.action} Seller Account
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="text-muted hover:text-heading cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs space-y-1 bg-surface p-3 rounded-[var(--ab-radius-input)] border border-border">
              <p className="font-semibold text-heading">{reviewTarget.seller.full_name}</p>
              <p className="text-muted">
                Shop: {reviewTarget.seller.shop_name || '—'} · {reviewTarget.seller.city},{' '}
                {reviewTarget.seller.country}
              </p>
            </div>

            {reviewTarget.action === 'approve' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-heading mb-1">
                    Platform Commission (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={reviewCommission}
                    onChange={(e) => setReviewCommission(e.target.value)}
                    className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reviewVerified}
                    onChange={(e) => setReviewVerified(e.target.checked)}
                    className="accent-primary"
                  />
                  <span>Grant Verified Merchant Badge immediately</span>
                </label>
              </div>
            )}

            {(reviewTarget.action === 'reject' || reviewTarget.action === 'suspend') && (
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Reason shown to seller *
                </label>
                <textarea
                  required
                  rows={3}
                  value={reviewReason}
                  onChange={(e) => setReviewReason(e.target.value)}
                  placeholder="Provide a clear reason..."
                  className="w-full px-3 py-2 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="h-9 px-4 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingReview}
                className={`h-9 px-4 rounded-[var(--ab-radius-btn)] text-xs font-semibold cursor-pointer ${
                  reviewTarget.action === 'reject' || reviewTarget.action === 'suspend'
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'bg-primary text-primary-contrast hover:bg-primary-hover'
                }`}
              >
                {submittingReview ? 'Applying...' : `Confirm ${reviewTarget.action}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Open Official Platform Shop Modal */}
      {officialModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setOfficialModalOpen(false)}
        >
          <form
            onSubmit={handleCreateOfficialShop}
            onClick={(e) => e.stopPropagation()}
            className="bg-bg w-full max-w-lg rounded-[var(--ab-radius-card)] border border-border p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="font-display text-lg font-bold text-heading flex items-center gap-2">
                <Building2 className="w-5 h-5 text-primary" />
                Open New Official Shop
              </h2>
              <button
                type="button"
                onClick={() => setOfficialModalOpen(false)}
                className="text-muted hover:text-heading cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-muted">
              Official shops are platform-owned storefronts (0% commission) where you can add categories and sell goods directly alongside third-party sellers.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-heading mb-1">
                  Official Shop Name *
                </label>
                <input
                  required
                  value={offName}
                  onChange={(e) => setOffName(e.target.value)}
                  placeholder="e.g. Al Bazar Fresh Imports"
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-heading mb-1">
                  Tagline
                </label>
                <input
                  value={offTagline}
                  onChange={(e) => setOffTagline(e.target.value)}
                  placeholder="Direct-sourced international pantry & staples"
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">Country *</label>
                <input
                  required
                  value={offCountry}
                  onChange={(e) => setOffCountry(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">City *</label>
                <input
                  required
                  value={offCity}
                  onChange={(e) => setOffCity(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Coverage Scope
                </label>
                <Select
                  value={offScope}
                  onChange={(e) =>
                    setOffScope(
                      e.target.value as 'local' | 'national' | 'regional' | 'global'
                    )
                  }
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                >
                  <option value="global">Global</option>
                  <option value="national">Nationwide</option>
                  <option value="regional">Regional</option>
                  <option value="local">Local</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Handling Fee (optional)
                </label>
                <input
                  type="number"
                  min="0"
                  value={offHandlingFee}
                  onChange={(e) => setOffHandlingFee(e.target.value)}
                  className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-heading mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={offDescription}
                  onChange={(e) => setOffDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
              <input
                type="checkbox"
                checked={offSeedLocations}
                onChange={(e) => setOffSeedLocations(e.target.checked)}
                className="accent-primary"
              />
              <span>Pre-populate active platform delivery zones as service locations</span>
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setOfficialModalOpen(false)}
                className="h-9 px-4 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingOfficial}
                className="h-9 px-5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60"
              >
                {creatingOfficial ? 'Opening...' : 'Launch Official Shop'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Configure Shop Commission & Status Modal */}
      {editShop && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setEditShop(null)}
        >
          <form
            onSubmit={handleSaveShopAdmin}
            onClick={(e) => e.stopPropagation()}
            className="bg-bg w-full max-w-md rounded-[var(--ab-radius-card)] border border-border p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="font-display text-base font-bold text-heading flex items-center gap-2">
                <Store className="w-4 h-4 text-primary" />
                Configure · {editShop.name}
              </h2>
              <button
                type="button"
                onClick={() => setEditShop(null)}
                className="text-muted hover:text-heading cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Platform Commission (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={editCommission}
                onChange={(e) => setEditCommission(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Shop Status
              </label>
              <Select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as typeof editStatus)}
                className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              >
                <option value="active">Active (Live in Marketplace)</option>
                <option value="paused">Paused</option>
                <option value="suspended">Suspended (Hidden &amp; Blocked)</option>
                <option value="pending">Pending</option>
              </Select>
            </div>

            <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
              <input
                type="checkbox"
                checked={editVerified}
                onChange={(e) => setEditVerified(e.target.checked)}
                className="accent-primary"
              />
              <span>Verified Storefront Badge</span>
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setEditShop(null)}
                className="h-9 px-4 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingShop}
                className="h-9 px-4 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
              >
                {savingShop ? 'Saving...' : 'Save Configuration'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manage Shop Service Locations Modal */}
      {locShop && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setLocShop(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-bg w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[var(--ab-radius-card)] border border-border p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="font-display text-base font-bold text-heading flex items-center gap-2">
                <Globe2 className="w-4 h-4 text-primary" />
                Service Locations · {locShop.name}
              </h2>
              <button
                type="button"
                onClick={() => setLocShop(null)}
                className="text-muted hover:text-heading cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleAddLocation}
              className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-end bg-surface p-3.5 rounded-[var(--ab-radius-input)] border border-border"
            >
              <div>
                <label className="block text-[11px] font-medium text-heading mb-1">
                  Country *
                </label>
                <input
                  required
                  value={locCountry}
                  onChange={(e) => setLocCountry(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-border rounded bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-heading mb-1">
                  City / Area *
                </label>
                <input
                  required
                  value={locCity}
                  onChange={(e) => setLocCity(e.target.value)}
                  placeholder="Dhaka / London"
                  className="w-full h-8 px-2.5 text-xs border border-border rounded bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-heading mb-1">
                  Shipping Fee *
                </label>
                <input
                  required
                  type="number"
                  min="0"
                  value={locFee}
                  onChange={(e) => setLocFee(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs font-mono border border-border rounded bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-heading mb-1">
                  ETA
                </label>
                <input
                  value={locEta}
                  onChange={(e) => setLocEta(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-border rounded bg-bg text-heading"
                />
              </div>
              <button
                type="submit"
                className="h-8 px-3 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
              >
                + Add Area
              </button>
            </form>

            {shopLocations.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted">
                <MapPin className="w-5 h-5 mx-auto mb-1 text-amber-600" />
                No service locations assigned yet.
              </div>
            ) : (
              <div className="divide-y divide-border border border-border rounded-[var(--ab-radius-input)]">
                {shopLocations.map((loc) => (
                  <div
                    key={loc.id}
                    className="px-4 py-2.5 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-semibold text-heading">
                        {loc.region_city}, {loc.country}
                      </p>
                      <p className="text-[11px] text-muted">
                        ETA: {loc.estimated_delivery}
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-mono tabular-nums font-semibold text-heading">
                        {formatMoney(loc.shipping_fee, settings)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteLocation(loc.id)}
                        aria-label="Delete location"
                        className="text-muted hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {timelineSellerId !== null && (
        <AdminIdentityTimeline accountType="seller" accountId={timelineSellerId} onClose={() => setTimelineSellerId(null)} />
      )}
    </div>
  );
}
