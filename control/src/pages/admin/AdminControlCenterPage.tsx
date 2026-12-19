import {
  Activity,
  AlertOctagon,
  Bell,
  CheckCircle2,
  CreditCard,
  Database,
  ExternalLink,
  FileText,
  LifeBuoy,
  LockKeyhole,
  MessageSquare,
  PackageCheck,
  PauseCircle,
  RefreshCw,
  ShieldCheck,
  Store,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {Link} from 'react-router-dom';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';

type Settings = Record<string, string>;
type Control = {
  key: string;
  label: string;
  description: string;
  defaultValue: boolean;
  confirmation?: string;
  warning?: string;
};
type ControlGroup = {
  title: string;
  description: string;
  icon: LucideIcon;
  controls: Control[];
};

const GROUPS: ControlGroup[] = [
  {
    title: 'Platform availability',
    description: 'Control marketplace availability and new account registration.',
    icon: PauseCircle,
    controls: [
      {key: 'platform_maintenance_enabled', label: 'Read-only maintenance mode', description: 'Temporarily pause customer and seller changes while keeping administration available.', defaultValue: false, confirmation: 'Enable read-only maintenance mode? Customer and seller write actions will remain paused until you switch it off.', warning: 'This affects customer and seller actions across the platform.'},
      {key: 'customer_registration_enabled', label: 'Customer registration', description: 'Allow new customer accounts. Existing customers can still sign in when registration is closed.', defaultValue: true},
      {key: 'seller_registration_enabled', label: 'Seller applications', description: 'Allow new merchants to submit seller and shop applications.', defaultValue: true},
      {key: 'accepting_orders', label: 'Accept new orders', description: 'Master order-intake switch. Disabling this blocks checkout on the server, not just the storefront banner.', defaultValue: true, confirmation: 'Stop accepting new orders? Existing orders and fulfillment operations will remain intact.', warning: 'Existing orders are not cancelled or modified.'},
    ],
  },
  {
    title: 'Checkout and fulfilment',
    description: 'Manage checkout methods, inventory rules and delivery scheduling.',
    icon: PackageCheck,
    controls: [
      {key: 'guest_checkout_enabled', label: 'Guest checkout', description: 'Allow customers to place eligible Cash on Delivery orders without an account.', defaultValue: true},
      {key: 'cod_enabled', label: 'Cash on Delivery', description: 'Allow Cash on Delivery as a customer payment method.', defaultValue: true},
      {key: 'bank_transfer_enabled', label: 'Manual bank transfer', description: 'Allow signed-in customers to submit manual bank-transfer payment references for review.', defaultValue: false, warning: 'This switch controls manual bank transfer only.'},
      {key: 'stock_tracking_enabled', label: 'Inventory enforcement', description: 'Validate available stock and reserve/deduct inventory during checkout and order lifecycle transitions.', defaultValue: true, confirmation: 'Disable inventory enforcement? Checkout may accept untracked or pre-order quantities.', warning: 'Only disable this when inventory is managed accurately outside AlBazar.'},
      {key: 'delivery_slots_enabled', label: 'Delivery time slots', description: 'Offer active delivery time slots during checkout.', defaultValue: true},
      {key: 'shipment_tracking_enabled', label: 'Shipment tracking operations', description: 'Allow administrators to create and update shipment tracking records.', defaultValue: true},
    ],
  },
  {
    title: 'Marketplace experience',
    description: 'Enable or disable optional customer-facing marketplace features.',
    icon: Store,
    controls: [
      {key: 'reviews_enabled', label: 'Verified-purchase reviews', description: 'Allow customers to submit eligible product reviews.', defaultValue: true},
      {key: 'review_auto_publish', label: 'Automatic review publication', description: 'Publish eligible new reviews without manual moderation.', defaultValue: false, warning: 'Automatic publication reduces moderation before content becomes visible.'},
      {key: 'questions_enabled', label: 'Product questions and answers', description: 'Allow product questions and seller responses.', defaultValue: true},
      {key: 'wishlists_enabled', label: 'Customer wishlists', description: 'Allow signed-in customers to save products.', defaultValue: true},
      {key: 'saved_carts_enabled', label: 'Saved carts', description: 'Allow customers to save and restore cart snapshots.', defaultValue: true},
      {key: 'product_alerts_enabled', label: 'Price and stock alerts', description: 'Allow customers to subscribe to price and back-in-stock notifications.', defaultValue: true},
      {key: 'abuse_reports_enabled', label: 'Marketplace reports', description: 'Allow customers to report products, shops and other marketplace content.', defaultValue: true},
    ],
  },
  {
    title: 'Trust, support and risk',
    description: 'Govern customer protection workflows and risk-monitoring signals.',
    icon: ShieldCheck,
    controls: [
      {key: 'refunds_enabled', label: 'Customer refund requests', description: 'Accept new customer refund requests. Existing cases and approved financial records remain available.', defaultValue: true},
      {key: 'support_enabled', label: 'Customer support tickets', description: 'Allow customers to open new support tickets.', defaultValue: true},
      {key: 'disputes_enabled', label: 'Order disputes', description: 'Allow eligible customers to open order disputes.', defaultValue: true},
      {key: 'risk_monitoring_enabled', label: 'Automated risk signals', description: 'Create review flags for suspicious order and refund patterns. Signals do not automatically confiscate funds or reject customers.', defaultValue: true},
    ],
  },
  {
    title: 'Messages and payment updates',
    description: 'Manage customer notifications and incoming payment or delivery updates.',
    icon: Bell,
    controls: [
      {key: 'notifications_enabled', label: 'Notification delivery', description: 'Permit queued notification delivery.', defaultValue: false},
      {key: 'email_notifications_enabled', label: 'Email delivery', description: 'Send account and order updates by email when available.', defaultValue: false},
      {key: 'sms_notifications_enabled', label: 'SMS delivery', description: 'Send account and order updates by text message when available.', defaultValue: false},
      {key: 'payment_webhooks_enabled', label: 'Payment status updates', description: 'Allow connected payment services to send payment updates.', defaultValue: false},
      {key: 'shipment_webhooks_enabled', label: 'Delivery status updates', description: 'Allow connected delivery services to send shipment updates.', defaultValue: false},
    ],
  },
  {
    title: 'Data protection',
    description: 'Manage backup scheduling and retention. Manual backups remain available independently.',
    icon: Database,
    controls: [
      {key: 'automatic_backups_enabled', label: 'Automatic database backups', description: 'Schedule verified database backups using the interval and retention settings in Store Settings.', defaultValue: true, confirmation: 'Disable automatic database backups? Manual backups remain available, but scheduled snapshots will stop.', warning: 'Do not disable this without an independent, tested backup process.'},
    ],
  },
];

const SHORTCUTS = [
  {to: '/orders', label: 'Orders', description: 'Review, update and fulfil customer orders.', icon: PackageCheck},
  {to: '/products', label: 'Products & stock', description: 'Manage listings, prices, inventory and product imports.', icon: Store},
  {to: '/categories', label: 'Categories', description: 'Organise the marketplace catalogue.', icon: FileText},
  {to: '/sellers', label: 'Sellers & shops', description: 'Approve merchants and manage marketplace shops.', icon: Users},
  {to: '/delivery', label: 'Delivery', description: 'Manage delivery areas, fees and time slots.', icon: Bell},
  {to: '/customers', label: 'Customers', description: 'Review customer accounts and account activity.', icon: Users},
  {to: '/finance', label: 'Finance & settlements', description: 'Review financial records, refunds and seller payouts.', icon: Wallet},
  {to: '/trust', label: 'Trust & safety', description: 'Handle disputes, reports, moderation and risk reviews.', icon: LifeBuoy},
  {to: '/engagement', label: 'Marketplace engagement', description: 'Manage customer questions, reviews and engagement.', icon: MessageSquare},
  {to: '/banners', label: 'Banners & promotions', description: 'Manage homepage banners and promotional artwork.', icon: Bell},
  {to: '/broadcasts', label: 'Offer broadcasts', description: 'Publish targeted marketplace announcements.', icon: Bell},
  {to: '/coupons', label: 'Coupons', description: 'Create and manage discount campaigns.', icon: CreditCard},
  {to: '/appearance', label: 'Appearance', description: 'Manage themes, colours and storefront presentation.', icon: FileText},
  {to: '/settings', label: 'Store settings', description: 'Manage identity, policies, pricing, limits and legal content.', icon: FileText},
  {to: '/staff', label: 'Team access', description: 'Manage moderator accounts and permissions.', icon: Users},
  {to: '/integrations', label: 'Payments & messages', description: 'Review payment activity and message delivery.', icon: CreditCard},
  {to: '/operations', label: 'Operations', description: 'Review service health, backups and background activity.', icon: Activity},
  {to: '/security', label: 'Security centre', description: 'Review sessions, sign-in activity and account protections.', icon: ShieldCheck},
  {to: '/logs', label: 'Audit log', description: 'Review administrator actions and platform changes.', icon: LockKeyhole},
];

function isEnabled(settings: Settings, control: Control): boolean {
  const stored = settings[control.key];
  return stored === undefined ? control.defaultValue : stored === 'true';
}

function Toggle({checked, disabled, label, onClick}: {checked: boolean; disabled: boolean; label: string; onClick: () => void}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-wait disabled:opacity-60 ${checked ? 'bg-primary border-primary' : 'bg-surface border-border'}`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-5' : 'translate-x-1'}`} />
    </button>
  );
}

export function AdminControlCenterPage() {
  const {addToast} = useStore();
  const [settings, setSettings] = useState<Settings>({});
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pending, setPending] = useState<{control: Control; next: boolean} | null>(null);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [savingMessage, setSavingMessage] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await apiFetch<{settings: Settings}>('/api/admin/settings');
      setSettings(result.settings || {});
      setMaintenanceMessage(result.settings?.platform_maintenance_message || 'The marketplace is temporarily in read-only maintenance mode. Please try again shortly.');
    } catch (error: any) {
      addToast(error?.message || 'Could not load platform controls.', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => { void refresh(); }, [refresh]);

  const controls = useMemo(() => GROUPS.flatMap((group) => group.controls), []);
  const activeCount = controls.filter((control) => isEnabled(settings, control)).length;

  const saveControl = async (control: Control, next: boolean) => {
    setBusyKey(control.key);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({[control.key]: next ? 'true' : 'false'}),
      });
      setSettings((current) => ({...current, [control.key]: next ? 'true' : 'false'}));
      setLastSaved(new Date().toISOString());
      addToast(`${control.label} ${next ? 'enabled' : 'disabled'}.`);
      setPending(null);
    } catch (error: any) {
      addToast(error?.message || `Could not update ${control.label.toLowerCase()}.`, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const requestToggle = (control: Control) => {
    const next = !isEnabled(settings, control);
    if (next && control.confirmation && (control.key === 'platform_maintenance_enabled')) {
      setPending({control, next});
      return;
    }
    if (!next && control.confirmation) {
      setPending({control, next});
      return;
    }
    void saveControl(control, next);
  };

  if (loading) {
    return <div className="theme-card p-8 text-sm text-muted">Loading platform control policies…</div>;
  }

  return (
    <div className="max-w-7xl space-y-7">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            <ShieldCheck className="h-4 w-4" /> Owner control surface
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-heading">Platform Control Center</h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted">A central place to govern platform availability, commerce, customer features, trust policies, communications and data protection. Changes are saved immediately and recorded in the administrator audit log.</p>
        </div>
        <button type="button" onClick={() => void refresh()} className="theme-btn-secondary inline-flex items-center gap-2 px-3 py-2 text-sm">
          <RefreshCw className="h-4 w-4" /> Refresh controls
        </button>
      </header>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3" aria-label="Platform control summary">
        <div className="theme-card p-4 flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center"><CheckCircle2 className="h-5 w-5" /></div>
          <div><p className="text-xs text-muted">Enabled controls</p><p className="text-xl font-bold text-heading tabular-nums">{activeCount}<span className="text-sm font-medium text-muted"> / {controls.length}</span></p></div>
        </div>
        <div className="theme-card p-4 flex items-center gap-3">
          <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${settings.platform_maintenance_enabled === 'true' ? 'bg-amber-100 text-amber-800' : 'bg-primary-soft text-primary'}`}><PauseCircle className="h-5 w-5" /></div>
          <div><p className="text-xs text-muted">Platform write access</p><p className="text-sm font-semibold text-heading">{settings.platform_maintenance_enabled === 'true' ? 'Maintenance / read-only' : 'Normal operation'}</p></div>
        </div>
        <div className="theme-card p-4 flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-surface text-muted flex items-center justify-center"><LockKeyhole className="h-5 w-5" /></div>
          <div><p className="text-xs text-muted">Control access</p><p className="text-sm font-semibold text-heading">Primary administrator only</p></div>
        </div>
      </section>

      {settings.platform_maintenance_enabled === 'true' && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 flex items-start gap-3">
          <AlertOctagon className="h-5 w-5 shrink-0" />
          <div><p className="font-semibold">Read-only maintenance is active.</p><p className="mt-1">Customer and seller write endpoints are paused. Admin operations and signed webhooks remain available. Turn maintenance off here to restore normal actions.</p></div>
        </div>
      )}

      <div className="space-y-5">
        {GROUPS.map((group) => {
          const Icon = group.icon;
          return (
            <section key={group.title} className="theme-card overflow-hidden">
              <div className="flex items-start gap-3 border-b border-border bg-surface/60 px-4 py-4 sm:px-5">
                <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl bg-primary-soft text-primary"><Icon className="h-4.5 w-4.5" /></div>
                <div><h2 className="font-semibold text-heading">{group.title}</h2><p className="mt-1 text-xs leading-relaxed text-muted">{group.description}</p></div>
              </div>
              <div className="divide-y divide-border">
                {group.controls.map((control) => {
                  const enabled = isEnabled(settings, control);
                  const busy = busyKey === control.key;
                  return (
                    <div key={control.key} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-heading">{control.label}</h3>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-surface text-muted'}`}>{enabled ? 'Enabled' : 'Disabled'}</span>
                        </div>
                        <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted">{control.description}</p>
                        {control.warning && <p className="mt-1.5 inline-flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-800"><AlertOctagon className="mt-0.5 h-3 w-3 shrink-0"/>{control.warning}</p>}
                      </div>
                      <div className="flex items-center justify-between gap-3 sm:justify-end sm:pl-4">
                        {busy && <span className="text-[11px] text-muted">Saving…</span>}
                        <Toggle checked={enabled} disabled={busy || pending !== null} label={control.label} onClick={() => requestToggle(control)} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <section className="theme-card p-5 space-y-3">
        <div><h2 className="font-semibold text-heading">Maintenance announcement</h2><p className="mt-1 text-xs text-muted">This message is shown publicly while read-only maintenance mode is active. Do not include operational secrets or private contact information.</p></div>
        <textarea value={maintenanceMessage} onChange={(event) => setMaintenanceMessage(event.target.value)} maxLength={500} rows={3} className="w-full rounded-xl border border-border bg-bg px-3 py-2.5 text-sm text-heading" aria-label="Maintenance announcement" />
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] text-muted">{maintenanceMessage.length}/500 characters</span><button type="button" disabled={savingMessage || maintenanceMessage.trim().length < 10} onClick={async () => { setSavingMessage(true); try { await apiFetch('/api/admin/settings', {method:'PUT', body:JSON.stringify({platform_maintenance_message:maintenanceMessage.trim()})}); setSettings(current=>({...current, platform_maintenance_message:maintenanceMessage.trim()})); setLastSaved(new Date().toISOString()); addToast('Maintenance announcement saved.'); } catch (error:any) { addToast(error?.message || 'Could not save maintenance announcement.', 'error'); } finally { setSavingMessage(false); } }} className="theme-btn-secondary px-3 py-2 text-xs font-semibold disabled:opacity-50">{savingMessage ? 'Saving…' : 'Save announcement'}</button></div>
      </section>

      <section className="space-y-3">
        <div><h2 className="font-display text-lg font-bold text-heading">Detailed administration</h2><p className="text-xs text-muted">Open the dedicated module for detailed records, workflows and operational actions.</p></div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {SHORTCUTS.map(({to, label, description, icon: Icon}) => (
            <Link key={to} to={to} className="theme-card group flex items-start gap-3 p-4 transition-colors hover:border-primary/40 hover:bg-primary-soft/20">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface text-primary"><Icon className="h-4 w-4" /></div>
              <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-heading group-hover:text-primary">{label}</p><p className="mt-1 text-xs leading-relaxed text-muted">{description}</p></div>
              <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-muted" />
            </Link>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-[11px] text-muted">
        <p className="flex items-center gap-1.5"><MessageSquare className="h-3.5 w-3.5"/> Platform changes are recorded in the administrator activity log.</p>
        <p>Last change in this session: {lastSaved ? new Date(lastSaved).toLocaleTimeString() : 'None yet'}</p>
      </div>

      {pending && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPending(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="control-confirm-title" className="w-full max-w-md rounded-2xl border border-border bg-bg p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800"><AlertOctagon className="h-5 w-5"/></div><div><h2 id="control-confirm-title" className="font-semibold text-heading">Confirm platform change</h2><p className="mt-1 text-sm text-muted">{pending.control.confirmation || `Change ${pending.control.label.toLowerCase()}?`}</p></div></div>
            {pending.control.warning && <p className="rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">{pending.control.warning}</p>}
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setPending(null)} className="theme-btn-secondary px-4 py-2 text-sm">Cancel</button><button type="button" disabled={busyKey !== null} onClick={() => void saveControl(pending.control, pending.next)} className="inline-flex items-center gap-2 rounded-btn bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><CheckCircle2 className="h-4 w-4"/> Confirm change</button></div>
          </section>
        </div>
      )}
    </div>
  );
}
