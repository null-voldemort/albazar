import {Database, Download, KeyRound, Palette, Plus, ShieldCheck, Upload} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {useAdminAuth} from '../../context/AdminAuthContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatDateTime} from '../../lib/format';
import {Select} from '../../components/common/Select';

interface BackupEntry {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

interface DatabaseHealth {
  status: 'healthy' | 'warning';
  integrity: string[];
  foreignKeyViolations: number;
  pageCount: number;
  freePages: number;
  pageSizeBytes: number;
  journalMode: string;
  databaseBytes: number;
  checkedAt: string;
}

export function AdminSettingsPage() {
  const {admin} = useAdminAuth();
  const {addToast, refreshBootstrap} = useStore();
  const isOwner = admin?.role === 'admin';
  const [form, setForm] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Backups
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [databaseHealth, setDatabaseHealth] = useState<DatabaseHealth | null>(null);
  const [checkingDatabase, setCheckingDatabase] = useState(false);
  const [verifyingBackup, setVerifyingBackup] = useState<string | null>(null);

  // Admin Password Change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const loadDatabaseHealth = async () => {
    if (!isOwner) return;
    setCheckingDatabase(true);
    try {
      const res = await apiFetch<{health: DatabaseHealth}>('/api/admin/database/health');
      setDatabaseHealth(res.health);
    } catch (err: any) {
      addToast(err?.message || 'Could not inspect database health.', 'error');
    } finally {
      setCheckingDatabase(false);
    }
  };

  const handleVerifyBackup = async (filename: string) => {
    setVerifyingBackup(filename);
    try {
      const res = await apiFetch<{verification: {valid: boolean; integrity: string[]; foreignKeyViolations: number; evidenceSnapshotValid?: boolean; evidenceFiles?: number; evidenceProblems?: string[]}}>(`/api/admin/backups/${encodeURIComponent(filename)}/verify`, {method: 'POST'});
      const verifiedMessage = `Backup verified: database integrity passed and ${res.verification.evidenceFiles ?? 0} evidence file(s) checked.`;
      const failedMessage = `Backup verification found a problem. Evidence snapshot: ${res.verification.evidenceSnapshotValid === false ? 'invalid' : 'not fully verified'}.`;
      addToast(res.verification.valid ? verifiedMessage : failedMessage, res.verification.valid ? 'success' : 'error');
    } catch (err: any) {
      addToast(err?.message || 'Could not verify backup.', 'error');
    } finally {
      setVerifyingBackup(null);
    }
  };

  const loadBackups = async () => {
    if (!isOwner) return;
    try {
      const res = await apiFetch<{items: BackupEntry[]}>('/api/admin/backups');
      setBackups(res.items || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    Promise.all([
      apiFetch<{settings: Record<string, string>}>('/api/admin/settings')
        .then((res) => setForm(res.settings))
        .catch(() => {}),
      isOwner ? Promise.all([loadBackups(), loadDatabaseHealth()]) : Promise.resolve(),
    ]).finally(() => setLoading(false));
  }, [isOwner]);

  const setKey = (key: string, val: string) =>
    setForm((prev) => ({...prev, [key]: val}));

  const handleUploadAsset = async (
    key: 'logo_url' | 'favicon_url',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append('images', f);
    try {
      const res = await apiFetch<{urls: string[]}>('/api/admin/upload', {
        method: 'POST',
        body: fd,
      });
      setKey(key, res.urls[0]);
      addToast('Asset uploaded. Click Save All Settings to apply.');
    } catch (err: any) {
      addToast(err?.message || 'Upload failed.', 'error');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      await refreshBootstrap();
      addToast('Store settings saved.');
    } catch (err: any) {
      addToast(err?.message || 'Could not save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    try {
      await apiFetch('/api/admin/backups', {method: 'POST'});
      addToast('Database backup created.');
      await Promise.all([loadBackups(), loadDatabaseHealth()]);
    } catch (err: any) {
      addToast(err?.message || 'Backup failed.', 'error');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingPassword(true);
    try {
      await apiFetch('/api/admin/auth/password', {
        method: 'PUT',
        body: JSON.stringify({currentPassword, newPassword}),
      });
      setCurrentPassword('');
      setNewPassword('');
      addToast('Admin password updated.');
    } catch (err: any) {
      addToast(err?.message || 'Could not update password.', 'error');
    } finally {
      setChangingPassword(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-muted">Loading store settings...</p>;
  }

  return (
    <div className="space-y-8 max-w-4xl">
      <form onSubmit={handleSave} className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-heading">
              Store Settings
            </h1>
            <p className="text-sm text-muted">
              Configure store operations, seller onboarding defaults, currency, delivery, appearance, and legal content.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/admin/appearance"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-semibold text-heading hover:bg-surface whitespace-nowrap"
            >
              <Palette className="w-3.5 h-3.5 text-primary" />
              Themes & Colors
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save All Settings'}
            </button>
          </div>
        </div>

        {/* Store Identity & Assets */}
        <section className="theme-card p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-heading">
            Identity & Branding
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Store Name
              </label>
              <input
                value={form.store_name || ''}
                onChange={(e) => setKey('store_name', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Tagline
              </label>
              <input
                value={form.store_tagline || ''}
                onChange={(e) => setKey('store_tagline', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Logo URL (Default: /logo.png)
              </label>
              <div className="flex gap-2">
                <input
                  value={form.logo_url || ''}
                  onChange={(e) => setKey('logo_url', e.target.value)}
                  placeholder="/logo.png"
                  className="flex-1 px-3 py-2 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
                <label className="px-3 py-2 rounded-[var(--ab-radius-btn)] border border-border text-xs cursor-pointer inline-flex items-center gap-1 hover:bg-surface">
                  <Upload className="w-3.5 h-3.5" />
                  Upload
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleUploadAsset('logo_url', e)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Favicon URL (Default: /logo.png)
              </label>
              <div className="flex gap-2">
                <input
                  value={form.favicon_url || ''}
                  onChange={(e) => setKey('favicon_url', e.target.value)}
                  placeholder="/logo.png"
                  className="flex-1 px-3 py-2 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
                <label className="px-3 py-2 rounded-[var(--ab-radius-btn)] border border-border text-xs cursor-pointer inline-flex items-center gap-1 hover:bg-surface">
                  <Upload className="w-3.5 h-3.5" />
                  Upload
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleUploadAsset('favicon_url', e)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* Operations & Currency */}
        <section className="theme-card p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-heading">
            Orders, Currency (BDT) & Tax
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Currency Symbol
              </label>
              <input
                value={form.currency_symbol || '৳'}
                onChange={(e) => setKey('currency_symbol', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Currency Code
              </label>
              <input
                value={form.currency_code || 'BDT'}
                onChange={(e) => setKey('currency_code', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono uppercase border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Symbol Position
              </label>
              <Select
                value={form.currency_position || 'before'}
                onChange={(e) => setKey('currency_position', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              >
                <option value="before">Before amount (৳1,250)</option>
                <option value="after">After amount (1,250 ৳)</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Tax / VAT (%)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={form.tax_rate || '0'}
                onChange={(e) => setKey('tax_rate', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Global Free Delivery Min (BDT)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                value={form.free_delivery_global_min || '1500'}
                onChange={(e) => setKey('free_delivery_global_min', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Order Number Prefix
              </label>
              <input
                value={form.order_prefix || 'ALB'}
                onChange={(e) => setKey('order_prefix', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono uppercase border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-border space-y-3">
            <label className="flex items-center gap-2.5 text-sm font-medium text-heading cursor-pointer">
              <input
                type="checkbox"
                checked={form.currency_show_decimals === 'true'}
                onChange={(e) =>
                  setKey('currency_show_decimals', e.target.checked ? 'true' : 'false')
                }
                className="accent-primary w-4 h-4"
              />
              <span>Show decimals in prices (e.g. ৳1,250.00 instead of ৳1,250)</span>
            </label>

            <label className="flex items-center gap-2.5 text-sm font-medium text-heading cursor-pointer">
              <input
                type="checkbox"
                checked={form.accepting_orders !== 'false'}
                onChange={(e) =>
                  setKey('accepting_orders', e.target.checked ? 'true' : 'false')
                }
                className="accent-primary w-4 h-4"
              />
              <span>Store is open and accepting Cash on Delivery orders</span>
            </label>

            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Maintenance / Closed Mode Notice
              </label>
              <input
                value={form.closed_message || ''}
                onChange={(e) => setKey('closed_message', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
          </div>
        </section>

        {/* Checkout and inventory policies */}
        <section className="theme-card p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-heading">
            Checkout & Inventory Policies
          </h2>
          <p className="text-xs text-muted">
            These controls are enforced by the server for every order. Changing them affects new checkouts only.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-heading mb-1">Minimum combined item subtotal (BDT)</label>
              <input type="number" min="0" max="5000000" step="0.01"
                value={form.order_minimum_subtotal || '0'}
                onChange={(e) => setKey('order_minimum_subtotal', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading" />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">Maximum order total (BDT)</label>
              <input type="number" min="1" max="10000000" step="0.01"
                value={form.order_maximum_total || '1000000'}
                onChange={(e) => setKey('order_maximum_total', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading" />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">Maximum different products per order</label>
              <input type="number" min="1" max="100" step="1"
                value={form.max_distinct_items_per_order || '50'}
                onChange={(e) => setKey('max_distinct_items_per_order', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading" />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">Maximum quantity per product</label>
              <input type="number" min="1" max="999" step="1"
                value={form.max_quantity_per_item || '99'}
                onChange={(e) => setKey('max_quantity_per_item', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading" />
            </div>
          </div>
          <div className="pt-2 border-t border-border space-y-3">
            <label className="flex items-center gap-2.5 text-sm font-medium text-heading cursor-pointer">
              <input type="checkbox" checked={form.cod_enabled !== 'false'}
                onChange={(e) => setKey('cod_enabled', e.target.checked ? 'true' : 'false')}
                className="accent-primary w-4 h-4" />
              <span>Accept Cash on Delivery orders</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm font-medium text-heading cursor-pointer">
              <input type="checkbox" checked={form.guest_checkout_enabled !== 'false'}
                onChange={(e) => setKey('guest_checkout_enabled', e.target.checked ? 'true' : 'false')}
                className="accent-primary w-4 h-4" />
              <span>Allow checkout without a customer account</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm font-medium text-heading cursor-pointer">
              <input type="checkbox" checked={form.stock_tracking_enabled !== 'false'}
                onChange={(e) => setKey('stock_tracking_enabled', e.target.checked ? 'true' : 'false')}
                className="accent-primary w-4 h-4" />
              <span>Enforce stock availability and deduct stock when an order is placed</span>
            </label>
            <p className="text-xs text-muted">
              Disabling stock tracking turns on untracked/pre-order behaviour. Do this only when inventory is managed outside the platform.
            </p>
          </div>
        </section>

        {isOwner && (
          <section className="theme-card p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-heading">
              Refund & Shipment Policies
            </h2>
            <p className="text-xs text-muted">
              These owner-only policies are enforced by the server for new customer requests and manual shipment updates.
              Existing approved or paid financial records are never erased when a policy is disabled.
            </p>
            <div className="space-y-3">
              <label className="flex items-center gap-2.5 text-sm font-medium text-heading cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.refunds_enabled !== 'false'}
                  onChange={(e) => setKey('refunds_enabled', e.target.checked ? 'true' : 'false')}
                  className="accent-primary w-4 h-4"
                />
                <span>Accept new customer refund requests</span>
              </label>
              <label className="flex items-center gap-2.5 text-sm font-medium text-heading cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.shipment_tracking_enabled !== 'false'}
                  onChange={(e) => setKey('shipment_tracking_enabled', e.target.checked ? 'true' : 'false')}
                  className="accent-primary w-4 h-4"
                />
                <span>Enable manual shipment creation and tracking updates</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-heading mb-1">Refund request window (days)</label>
                <input
                  type="number" min="1" max="365" step="1"
                  value={form.refund_window_days || '30'}
                  onChange={(e) => setKey('refund_window_days', e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
                <p className="mt-1 text-xs text-muted">Measured from the order creation date; 1–365 days.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">Maximum refund requests per order</label>
                <input
                  type="number" min="1" max="20" step="1"
                  value={form.refund_max_requests_per_order || '5'}
                  onChange={(e) => setKey('refund_max_requests_per_order', e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
                <p className="mt-1 text-xs text-muted">Includes rejected requests; 1–20 requests per order.</p>
              </div>
            </div>
            <div className="border-t border-border pt-4 space-y-3">
              <h3 className="text-sm font-semibold text-heading">Reviews, Support & Disputes</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center gap-2 text-xs font-medium text-heading"><input type="checkbox" checked={form.reviews_enabled !== 'false'} onChange={(e) => setKey('reviews_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary"/> Enable verified-purchase reviews</label>
                <label className="flex items-center gap-2 text-xs font-medium text-heading"><input type="checkbox" checked={form.questions_enabled !== 'false'} onChange={(e) => setKey('questions_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary"/> Enable product questions and answers</label>
                <label className="flex items-center gap-2 text-xs font-medium text-heading"><input type="checkbox" checked={form.product_alerts_enabled !== 'false'} onChange={(e) => setKey('product_alerts_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary"/> Enable product price and stock alerts</label>
                <label className="flex items-center gap-2 text-xs font-medium text-heading"><input type="checkbox" checked={form.wishlists_enabled !== 'false'} onChange={(e) => setKey('wishlists_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary"/> Enable customer wishlists</label>
                <label className="flex items-center gap-2 text-xs font-medium text-heading"><input type="checkbox" checked={form.saved_carts_enabled !== 'false'} onChange={(e) => setKey('saved_carts_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary"/> Enable saved carts</label>
                <label className="flex items-center gap-2 text-xs font-medium text-heading"><input type="checkbox" checked={form.abuse_reports_enabled !== 'false'} onChange={(e) => setKey('abuse_reports_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary"/> Enable marketplace reports</label>
                <div className="max-w-xs"><label className="block text-xs font-medium text-heading mb-1">Saved carts per customer</label><input type="number" min={1} max={50} step={1} value={form.saved_carts_per_customer || '10'} onChange={(e) => setKey('saved_carts_per_customer', e.target.value)} className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"/></div>
                <div className="max-w-xs"><label className="block text-xs font-medium text-heading mb-1">Wishlist items per customer</label><input type="number" min={1} max={1000} step={1} value={form.wishlist_items_per_customer || '200'} onChange={(e) => setKey('wishlist_items_per_customer', e.target.value)} className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"/></div>
                <div className="max-w-xs"><label className="block text-xs font-medium text-heading mb-1">Active product alerts per customer</label><input type="number" min={1} max={200} step={1} value={form.product_alerts_per_customer || '30'} onChange={(e) => setKey('product_alerts_per_customer', e.target.value)} className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"/></div>
                <div className="max-w-xs"><label className="block text-xs font-medium text-heading mb-1">Product questions per customer / day</label><input type="number" min={1} max={50} step={1} value={form.questions_per_customer_daily || '5'} onChange={(e) => setKey('questions_per_customer_daily', e.target.value)} className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"/></div>
                <div className="max-w-xs"><label className="block text-xs font-medium text-heading mb-1">Marketplace reports per customer / day</label><input type="number" min={1} max={100} step={1} value={form.abuse_reports_per_customer_daily || '10'} onChange={(e) => setKey('abuse_reports_per_customer_daily', e.target.value)} className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"/></div>
                <label className="flex items-center gap-2 text-xs font-medium text-heading"><input type="checkbox" checked={form.review_auto_publish === 'true'} onChange={(e) => setKey('review_auto_publish', e.target.checked ? 'true' : 'false')} className="accent-primary"/> Publish new reviews automatically</label>
                <label className="flex items-center gap-2 text-xs font-medium text-heading"><input type="checkbox" checked={form.support_enabled !== 'false'} onChange={(e) => setKey('support_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary"/> Accept customer support tickets</label>
                <label className="flex items-center gap-2 text-xs font-medium text-heading"><input type="checkbox" checked={form.disputes_enabled !== 'false'} onChange={(e) => setKey('disputes_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary"/> Accept customer order disputes</label>
                <label className="flex items-center gap-2 text-xs font-medium text-heading"><input type="checkbox" checked={form.risk_monitoring_enabled !== 'false'} onChange={(e) => setKey('risk_monitoring_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary"/> Enable automated checkout risk signals</label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div><label className="block text-xs font-medium text-heading mb-1">Open tickets per customer</label><input type="number" min="1" max="30" value={form.support_max_open_tickets || '5'} onChange={(e) => setKey('support_max_open_tickets', e.target.value)} className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"/></div>
                <div><label className="block text-xs font-medium text-heading mb-1">Dispute window (days)</label><input type="number" min="1" max="180" value={form.dispute_window_days || '14'} onChange={(e) => setKey('dispute_window_days', e.target.value)} className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"/></div>
                <div><label className="block text-xs font-medium text-heading mb-1">Orders / phone / hour</label><input type="number" min="2" max="100" value={form.risk_orders_per_hour_threshold || '5'} onChange={(e) => setKey('risk_orders_per_hour_threshold', e.target.value)} className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"/></div>
                <div><label className="block text-xs font-medium text-heading mb-1">High-order threshold (minor units)</label><input type="number" min="1" value={form.risk_order_total_threshold_minor || '5000000'} onChange={(e) => setKey('risk_order_total_threshold_minor', e.target.value)} className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"/><p className="text-[10px] text-muted mt-1">Example: 5000000 = ৳50,000.00 for BDT.</p></div>
                <div><label className="block text-xs font-medium text-heading mb-1">Refund requests / customer / 24 hours</label><input type="number" min="2" max="100" step="1" value={form.risk_refund_requests_24h_threshold || '5'} onChange={(e) => setKey('risk_refund_requests_24h_threshold', e.target.value)} className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"/><p className="text-[10px] text-muted mt-1">Creates a review flag; it never blocks a refund.</p></div>
              </div>
              <p className="text-xs text-muted">Automated risk checks create review records only. They never automatically block customers, reject orders or withhold seller funds.</p>
            </div>
          </section>
        )}

        {/* Seller application defaults */}
        <section className="theme-card p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-heading">
            Seller Application Defaults
          </h2>
          <p className="text-xs text-muted">
            These defaults apply to new seller applications. Existing shops keep their current settings.
          </p>
          <label className="flex items-center gap-2.5 text-sm font-medium text-heading cursor-pointer">
            <input
              type="checkbox"
              checked={form.seller_registration_enabled !== 'false'}
              onChange={(e) => setKey('seller_registration_enabled', e.target.checked ? 'true' : 'false')}
              className="accent-primary w-4 h-4"
            />
            <span>Accept new seller applications</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-heading mb-1">Default commission (%)</label>
              <input
                type="number" min="0" max="100" step="0.1"
                value={form.default_seller_commission_rate || '5'}
                onChange={(e) => setKey('default_seller_commission_rate', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">Default handling fee (BDT)</label>
              <input
                type="number" min="0" max="50000" step="1"
                value={form.default_seller_handling_fee || '0'}
                onChange={(e) => setKey('default_seller_handling_fee', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">Default handling fee label</label>
              <input
                maxLength={80}
                value={form.default_seller_handling_fee_label || 'Packaging & Service Fee'}
                onChange={(e) => setKey('default_seller_handling_fee_label', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">Default minimum order (BDT)</label>
              <input
                type="number" min="0" max="500000" step="1"
                value={form.default_seller_min_order_amount || '0'}
                onChange={(e) => setKey('default_seller_min_order_amount', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">Default service coverage</label>
              <Select
                value={form.default_seller_service_scope || 'regional'}
                onChange={(e) => setKey('default_seller_service_scope', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              >
                <option value="local">Local</option>
                <option value="regional">Regional</option>
                <option value="national">National</option>
                <option value="global">Global</option>
              </Select>
            </div>
          </div>
        </section>

        {/* Announcement & Contact */}
        <section className="theme-card p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-heading">
            Announcement Bar & Contact
          </h2>
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-xs font-medium text-heading cursor-pointer">
              <input
                type="checkbox"
                checked={form.announcement_enabled === 'true'}
                onChange={(e) =>
                  setKey('announcement_enabled', e.target.checked ? 'true' : 'false')
                }
                className="accent-primary"
              />
              <span>Show top announcement bar</span>
            </label>
            <input
              value={form.announcement_text || ''}
              onChange={(e) => setKey('announcement_text', e.target.value)}
              placeholder="e.g. Free delivery on orders over ৳1,500 · Cash on Delivery"
              className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Contact Phone
              </label>
              <input
                value={form.contact_phone || ''}
                onChange={(e) => setKey('contact_phone', e.target.value)}
                placeholder="01XXXXXXXXX"
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Contact Email
              </label>
              <input
                value={form.contact_email || ''}
                onChange={(e) => setKey('contact_email', e.target.value)}
                placeholder="info@albazar.com.bd"
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Store Address
              </label>
              <input
                value={form.contact_address || ''}
                onChange={(e) => setKey('contact_address', e.target.value)}
                placeholder="Your shop address here"
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Opening Hours
              </label>
              <input
                value={form.opening_hours || ''}
                onChange={(e) => setKey('opening_hours', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
          </div>
        </section>

        {/* SEO & Legal */}
        <section className="theme-card p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-heading">
            SEO, Footer & Legal Pages
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                SEO Page Title
              </label>
              <input
                value={form.seo_title || ''}
                onChange={(e) => setKey('seo_title', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                SEO Meta Description
              </label>
              <input
                value={form.seo_description || ''}
                onChange={(e) => setKey('seo_description', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Footer Description
            </label>
            <textarea
              rows={2}
              value={form.footer_text || ''}
              onChange={(e) => setKey('footer_text', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Terms of Service Content
            </label>
            <textarea
              rows={4}
              value={form.terms_content || ''}
              onChange={(e) => setKey('terms_content', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Privacy Policy Content
            </label>
            <textarea
              rows={4}
              value={form.privacy_content || ''}
              onChange={(e) => setKey('privacy_content', e.target.value)}
              className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
        </section>

        {isOwner && (
          <section className="theme-card p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-heading">Payments, Webhooks & Notifications</h2>
            <p className="text-xs text-muted">These switches control the normalized integration endpoints. Enabling a webhook also requires its secret to be configured in the server environment; provider accounts and credentials are configured outside this page.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex items-center gap-2.5 text-sm font-medium text-heading"><input type="checkbox" checked={form.bank_transfer_enabled === 'true'} onChange={(e) => setKey('bank_transfer_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary w-4 h-4"/>Enable customer bank transfer</label>
              <label className="flex items-center gap-2.5 text-sm font-medium text-heading"><input type="checkbox" checked={form.payment_webhooks_enabled === 'true'} onChange={(e) => setKey('payment_webhooks_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary w-4 h-4"/>Accept signed payment events</label>
              <label className="flex items-center gap-2.5 text-sm font-medium text-heading"><input type="checkbox" checked={form.shipment_webhooks_enabled === 'true'} onChange={(e) => setKey('shipment_webhooks_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary w-4 h-4"/>Accept signed shipment events</label>
              <label className="flex items-center gap-2.5 text-sm font-medium text-heading"><input type="checkbox" checked={form.notifications_enabled === 'true'} onChange={(e) => setKey('notifications_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary w-4 h-4"/>Enable notification delivery</label>
              <label className="flex items-center gap-2.5 text-sm font-medium text-heading"><input type="checkbox" checked={form.email_notifications_enabled === 'true'} onChange={(e) => setKey('email_notifications_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary w-4 h-4"/>Enable email notifications</label>
              <label className="flex items-center gap-2.5 text-sm font-medium text-heading"><input type="checkbox" checked={form.sms_notifications_enabled === 'true'} onChange={(e) => setKey('sms_notifications_enabled', e.target.checked ? 'true' : 'false')} className="accent-primary w-4 h-4"/>Enable SMS notifications</label>
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">Customer bank-transfer instructions</label>
              <textarea rows={4} maxLength={2000} value={form.bank_transfer_instructions || ''} onChange={(e) => setKey('bank_transfer_instructions', e.target.value)} placeholder="Enter account holder, institution, account or wallet details and the instructions customers should follow. Do not enter passwords or secret API keys." className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"/>
              <p className="text-[10px] text-muted mt-1">These instructions are public to customers who view checkout or a relevant order. Never place secret credentials here.</p>
            </div>
          </section>
        )}

        {isOwner && (
          <section className="theme-card p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-heading">Automatic Backup Policy</h2>
            <p className="text-xs text-muted">These settings control scheduled snapshots and retention. Manual backup creation remains available even when the automatic schedule is disabled.</p>
            <label className="flex items-center gap-2.5 text-sm font-medium text-heading cursor-pointer">
              <input type="checkbox" checked={form.automatic_backups_enabled !== 'false'}
                onChange={(e) => setKey('automatic_backups_enabled', e.target.checked ? 'true' : 'false')}
                className="accent-primary w-4 h-4" />
              <span>Enable automatic database backups</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-heading mb-1">Backup interval (hours)</label>
                <input type="number" min="1" max="168" step="1" value={form.backup_interval_hours || '24'}
                  onChange={(e) => setKey('backup_interval_hours', e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading" />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">Verified snapshots to retain</label>
                <input type="number" min="1" max="90" step="1" value={form.backup_retention_count || '14'}
                  onChange={(e) => setKey('backup_retention_count', e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading" />
              </div>
            </div>
          </section>
        )}
      </form>

      {/* SQLite Backups Section (Primary Owner only) */}
      {isOwner && (
        <section className="theme-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-heading flex items-center gap-2">
                <Database className="w-4 h-4 text-primary" />
                Database Backups
              </h2>
              <p className="text-xs text-muted">
                Automatic snapshots follow the saved interval and retention policy. Manual snapshots can also be created here.
              </p>
            </div>
            <button
              type="button"
              disabled={creatingBackup}
              onClick={handleCreateBackup}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {creatingBackup ? 'Creating...' : 'Create Backup Now'}
            </button>
          </div>

          <div className="rounded-[var(--ab-radius-input)] border border-border p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-heading">
                <ShieldCheck className="w-4 h-4 text-primary" />
                Live Database Integrity
              </div>
              <button type="button" onClick={loadDatabaseHealth} disabled={checkingDatabase}
                className="px-3 py-1.5 text-xs border border-border rounded-[var(--ab-radius-btn)] text-heading hover:bg-surface disabled:opacity-50">
                {checkingDatabase ? 'Checking...' : 'Run Check'}
              </button>
            </div>
            {databaseHealth ? (
              <>
                <p className={`text-xs font-semibold ${databaseHealth.status === 'healthy' ? 'text-primary' : 'text-rose-600'}`}>
                  {databaseHealth.status === 'healthy' ? 'Integrity check passed' : 'Integrity warning — investigate before writing more data'}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-muted">
                  <span>Database: {(databaseHealth.databaseBytes / 1024 / 1024).toFixed(2)} MB</span>
                  <span>Pages: {databaseHealth.pageCount.toLocaleString()}</span>
                  <span>Journal: {databaseHealth.journalMode}</span>
                  <span>Foreign-key issues: {databaseHealth.foreignKeyViolations}</span>
                </div>
                <p className="text-[11px] text-muted">Checked {formatDateTime(databaseHealth.checkedAt)}. This is a read-only diagnostic; it does not repair or modify records.</p>
              </>
            ) : <p className="text-xs text-muted">Database health has not been checked yet.</p>}
          </div>

          {backups.length === 0 ? (
            <p className="text-xs text-muted">No backups saved yet.</p>
          ) : (
            <div className="divide-y divide-border border border-border rounded-[var(--ab-radius-input)]">
              {backups.map((b) => (
                <div
                  key={b.filename}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-heading truncate">
                      {b.filename}
                    </p>
                    <p className="text-muted">
                      {(b.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                      {formatDateTime(b.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => handleVerifyBackup(b.filename)} disabled={verifyingBackup === b.filename}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[var(--ab-radius-btn)] border border-border text-heading font-medium hover:bg-surface disabled:opacity-50 whitespace-nowrap">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {verifyingBackup === b.filename ? 'Verifying...' : 'Verify'}
                    </button>
                    <a
                      href={`/api/admin/backups/${encodeURIComponent(b.filename)}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[var(--ab-radius-btn)] border border-border text-heading font-medium hover:bg-surface whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Change Admin Password */}
      <form onSubmit={handleChangePassword} className="theme-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-heading flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-primary" />
              Change Your Sign-In Password
            </h2>
            <p className="text-xs text-muted">
              Update your signed-in password (minimum 8 characters with letters and numbers).
            </p>
          </div>
          {isOwner && (
            <Link
              to="/admin/staff"
              className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
            >
              Manage Moderators →
            </Link>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            required
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          />
          <input
            required
            type="password"
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 8 chars)"
            className="px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          />
        </div>
        <button
          type="submit"
          disabled={changingPassword}
          className="px-4 py-2 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60"
        >
          {changingPassword ? 'Updating...' : 'Update Password'}
        </button>
      </form>
    </div>
  );
}
