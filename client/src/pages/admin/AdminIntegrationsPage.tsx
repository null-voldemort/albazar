import {Activity, AlertCircle, Bell, CheckCircle2, CreditCard, RefreshCw, Truck, XCircle} from 'lucide-react';
import React, {useCallback, useEffect, useState} from 'react';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatDateTime, formatMoney} from '../../lib/format';

interface Readiness {
  payments: {bankTransferEnabled: boolean; webhookEnabled: boolean; webhookSecretConfigured: boolean; pendingReviewCount: number; gateways: Array<{code: string; displayName: string; requestedEnabled: boolean; credentialsConfigured: boolean; adapterImplemented: boolean; checkoutFlowIntegrated: boolean; ready: boolean; checkoutAvailable: boolean; state: string}>};
  shipments: {webhookEnabled: boolean; webhookSecretConfigured: boolean};
  notifications: {enabled: boolean; emailEnabled: boolean; smsEnabled: boolean; emailConfigured: boolean; smsConfigured: boolean};
}
interface PaymentIntent {
  id: number; intent_number: string; order_number: string; order_status: string; customer_name: string;
  customer_phone: string; amount_minor: number; currency_code: string; status: string;
  customer_reference: string; customer_note: string; admin_note: string; submitted_at: string | null;
}
interface NotificationItem {
  id: number; channel: string; recipient: string; subject: string; template_code: string; status: string;
  attempts: number; provider_reference: string; last_error: string; created_at: string; sent_at: string | null;
}

function Status({ok, children}: {ok: boolean; children: React.ReactNode}) {
  return <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${ok ? 'text-primary' : 'text-amber-700'}`}>
    {ok ? <CheckCircle2 className="w-3.5 h-3.5"/> : <AlertCircle className="w-3.5 h-3.5"/>}{children}
  </span>;
}

export function AdminIntegrationsPage() {
  const {addToast} = useStore();
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [payments, setPayments] = useState<PaymentIntent[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});

  const reload = useCallback(async () => {
    const [r, p, n] = await Promise.all([
      apiFetch<Readiness>('/api/admin/integrations/overview'),
      apiFetch<{items: PaymentIntent[]}>('/api/admin/payments/intents?status=review_required&limit=50'),
      apiFetch<{items: NotificationItem[]}>('/api/admin/notifications/outbox?limit=30'),
    ]);
    setReadiness(r);
    setPayments(p.items || []);
    setNotifications(n.items || []);
  }, []);

  useEffect(() => {
    reload().catch((err: any) => addToast(err?.message || 'Could not load integration status.', 'error')).finally(() => setLoading(false));
  }, [reload, addToast]);

  const review = async (id: number, action: 'verify' | 'reject') => {
    setBusyId(id);
    try {
      await apiFetch(`/api/admin/payments/intents/${id}`, {
        method: 'PATCH', body: JSON.stringify({action, note: notes[id] || ''}),
      });
      addToast(action === 'verify' ? 'Payment verified and receipt journal posted.' : 'Payment reference rejected.');
      await reload();
    } catch (err: any) {
      addToast(err?.message || 'Payment review failed.', 'error');
    } finally { setBusyId(null); }
  };

  const retry = async (id: number) => {
    setBusyId(id);
    try {
      await apiFetch(`/api/admin/notifications/outbox/${id}/retry`, {method: 'POST'});
      addToast('Notification queued for another delivery attempt.');
      await reload();
    } catch (err: any) { addToast(err?.message || 'Could not retry notification.', 'error'); }
    finally { setBusyId(null); }
  };

  if (loading) return <p className="text-sm text-muted">Loading integration status...</p>;

  return <div className="max-w-6xl space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="font-display text-2xl font-bold text-heading">Integrations & Payment Operations</h1>
        <p className="text-sm text-muted">Payment and shipment integrations, wallet gateway readiness, manual transfer verification and notification delivery status.</p></div>
      <button type="button" onClick={() => reload().catch((err: any) => addToast(err?.message || 'Refresh failed.', 'error'))} className="inline-flex items-center gap-2 px-3 py-2 border border-border rounded-btn text-xs font-semibold text-heading hover:bg-surface"><RefreshCw className="w-3.5 h-3.5"/> Refresh</button>
    </div>

    {readiness && <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      <section className="theme-card p-4 space-y-2"><div className="flex items-center gap-2 text-sm font-semibold text-heading"><CreditCard className="w-4 h-4 text-primary"/> Payments</div>
        <Status ok={readiness.payments.bankTransferEnabled}>Bank transfer {readiness.payments.bankTransferEnabled ? 'enabled' : 'disabled'}</Status>
        <Status ok={readiness.payments.webhookEnabled && readiness.payments.webhookSecretConfigured}>Signed event receiver {readiness.payments.webhookEnabled && readiness.payments.webhookSecretConfigured ? 'ready' : 'not ready'}</Status>
        <p className="text-xs text-muted">{readiness.payments.pendingReviewCount} payment references awaiting review</p>
      </section>
      <section className="theme-card p-4 space-y-2"><div className="flex items-center gap-2 text-sm font-semibold text-heading"><Truck className="w-4 h-4 text-primary"/> Shipment events</div>
        <Status ok={readiness.shipments.webhookEnabled && readiness.shipments.webhookSecretConfigured}>Signed event receiver {readiness.shipments.webhookEnabled && readiness.shipments.webhookSecretConfigured ? 'ready' : 'not ready'}</Status>
        <p className="text-xs text-muted">Carrier credentials and normalized event mapping must be configured before enabling live events.</p>
      </section>
      <section className="theme-card p-4 space-y-2"><div className="flex items-center gap-2 text-sm font-semibold text-heading"><Bell className="w-4 h-4 text-primary"/> Notifications</div>
        <Status ok={readiness.notifications.enabled}>Outbox {readiness.notifications.enabled ? 'enabled' : 'disabled'}</Status>
        <Status ok={readiness.notifications.emailEnabled && readiness.notifications.emailConfigured}>Email channel {readiness.notifications.emailConfigured ? 'configured' : 'not configured'}</Status>
        <Status ok={readiness.notifications.smsEnabled && readiness.notifications.smsConfigured}>SMS channel {readiness.notifications.smsConfigured ? 'configured' : 'not configured'}</Status>
      </section>
    </div>}

    {readiness && <section className="theme-card p-5 space-y-4">
      <div><h2 className="font-display text-base font-semibold text-heading">Mobile wallet gateway slots</h2><p className="text-xs text-muted">Provider credentials are server-side only. Checkout remains disabled until credentials, a provider-native adapter and verified callback mapping are all ready.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        {(readiness.payments.gateways || []).map((gateway) => <article key={gateway.code} className="rounded-lg border border-border p-4 space-y-2">
          <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-heading">{gateway.displayName}</h3><Status ok={gateway.checkoutAvailable}>{gateway.checkoutAvailable ? 'Ready for checkout' : gateway.state === 'adapter_required' ? 'Adapter required' : gateway.state === 'credentials_incomplete' ? 'Credentials incomplete' : gateway.state === 'checkout_integration_required' ? 'Checkout integration required' : 'Disabled'}</Status></div>
          <div className="space-y-1 text-xs text-muted">
            <p>Environment switch: {gateway.requestedEnabled ? 'On' : 'Off'}</p>
            <p>Merchant credentials: {gateway.credentialsConfigured ? 'Complete' : 'Not complete'}</p>
            <p>Provider adapter: {gateway.adapterImplemented ? 'Installed' : 'Integration shell only'}</p>
            <p>Checkout flow: {gateway.checkoutFlowIntegrated ? 'Connected' : 'Not wired yet'}</p>
          </div>
          {(!gateway.adapterImplemented || !gateway.checkoutFlowIntegrated) && <p className="text-[11px] text-muted">This slot is intentionally fail-closed. Credentials and a provider adapter are not enough: the checkout, verified callback and ledger settlement paths must also be implemented.</p>}
        </article>)}
      </div>
    </section>}

    <section className="theme-card p-5 space-y-4">
      <div className="flex items-center justify-between gap-2"><div><h2 className="font-display text-base font-semibold text-heading">Bank transfer review queue</h2><p className="text-xs text-muted">Verify transfers against the actual account statement before approving.</p></div><span className="text-xs font-mono text-muted">{payments.length} awaiting review</span></div>
      {payments.length === 0 ? <p className="text-sm text-muted">No payment references are waiting for review.</p> : <div className="space-y-3">
        {payments.map((payment) => <article key={payment.id} className="rounded-lg border border-border p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-mono text-sm font-bold text-heading">{payment.order_number}</p><p className="text-xs text-muted">{payment.customer_name} · {payment.customer_phone}</p><p className="text-[11px] text-muted">{payment.intent_number} · Submitted {payment.submitted_at ? formatDateTime(payment.submitted_at) : 'date unavailable'}</p></div><div className="text-right"><p className="font-mono font-bold text-heading">{formatMoney(payment.amount_minor / 100, {currency_code: payment.currency_code} as any)}</p><span className="text-[11px] text-amber-700 font-semibold">Review required</span></div></div>
          <div className="rounded-md bg-surface p-3 space-y-1 text-xs"><p className="text-muted">Customer transfer reference</p><p className="font-mono font-semibold text-heading break-all">{payment.customer_reference}</p>{payment.customer_note && <p className="text-muted whitespace-pre-wrap">{payment.customer_note}</p>}</div>
          <label className="block text-xs text-muted">Verification note (optional)<textarea rows={2} maxLength={500} value={notes[payment.id] || ''} onChange={(e) => setNotes((prev) => ({...prev, [payment.id]: e.target.value}))} className="mt-1 w-full rounded-md border border-border bg-bg p-2 text-sm text-heading"/></label>
          <div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={busyId === payment.id} onClick={() => review(payment.id, 'reject')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-btn border border-rose-200 text-rose-700 text-xs font-semibold disabled:opacity-50"><XCircle className="w-3.5 h-3.5"/> Reject</button><button type="button" disabled={busyId === payment.id} onClick={() => review(payment.id, 'verify')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-btn bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-50"><CheckCircle2 className="w-3.5 h-3.5"/> Verify payment</button></div>
        </article>)}
      </div>}
    </section>

    <section className="theme-card p-5 space-y-4">
      <div><h2 className="font-display text-base font-semibold text-heading">Notification delivery outbox</h2><p className="text-xs text-muted">Only queued or failed messages can be retried. Suppressed messages were stopped because the customer opted out before delivery.</p></div>
      {notifications.length === 0 ? <p className="text-sm text-muted">No notifications have been queued.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b border-border text-muted"><th className="py-2 pr-3">Channel</th><th className="py-2 pr-3">Recipient</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Created</th><th className="py-2 text-right">Action</th></tr></thead><tbody>{notifications.map((item) => <tr key={item.id} className="border-b border-border/70"><td className="py-2 pr-3 uppercase">{item.channel}</td><td className="py-2 pr-3 font-mono">{item.recipient}</td><td className="py-2 pr-3">{item.template_code || item.subject}</td><td className="py-2 pr-3"><span className="capitalize">{item.status.replaceAll('_', ' ')}</span>{item.last_error && <p className="max-w-64 truncate text-rose-600" title={item.last_error}>{item.last_error}</p>}</td><td className="py-2 pr-3 whitespace-nowrap">{formatDateTime(item.created_at)}</td><td className="py-2 text-right">{['failed','queued'].includes(item.status) && <button type="button" disabled={busyId === item.id} onClick={() => retry(item.id)} className="inline-flex items-center gap-1 text-primary font-semibold disabled:opacity-50"><RefreshCw className="w-3 h-3"/> Retry</button>}</td></tr>)}</tbody></table></div>}
    </section>
    <p className="inline-flex items-center gap-2 text-[11px] text-muted"><Activity className="w-3.5 h-3.5"/>Provider URLs, access keys and webhook secrets are loaded from server environment variables and are never displayed here.</p>
  </div>;
}
