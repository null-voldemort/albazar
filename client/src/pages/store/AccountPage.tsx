import {Heart, LogOut, MapPin, Package, Plus, RotateCcw, ShieldCheck, Trash2, User} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {Navigate, useNavigate} from 'react-router-dom';
import {Pagination} from '../../components/common/Pagination';
import {useAuth} from '../../context/AuthContext';
import {useCart} from '../../context/CartContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatDateTime, formatMoney, ORDER_STATUS_META} from '../../lib/format';
import {isValidBdPhone, normalizeBdPhone} from '../../lib/phone';
import {AccountTrustTab} from './AccountTrustTab';
import {AccountEngagementTab} from './AccountEngagementTab';
import type {Address, OrderRecord, Pagination as PaginationType} from '../../types';
import {Select} from '../../components/common/Select';

export function AccountPage() {
  const {user, loading: authLoading, logout, refreshUser} = useAuth();
  const {deliveryZones, settings, addToast, lang} = useStore();
  const {reloadCart, openCart} = useCart();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'orders' | 'addresses' | 'profile' | 'trust' | 'engagement'>('orders');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationType>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [selectedShipment, setSelectedShipment] = useState<any>(null);
  const [paymentInfo, setPaymentInfo] = useState<any>(null);
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [refundRequests, setRefundRequests] = useState<any[]>([]);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('quality_issue');
  const [refundNote, setRefundNote] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);
  const [addresses, setAddresses] = useState<Address[]>([]);

  const [profName, setProfName] = useState('');
  const [profEmail, setProfEmail] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrRecipient, setAddrRecipient] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrZoneId, setAddrZoneId] = useState<number>(0);
  const [addrFull, setAddrFull] = useState('');
  const [addrDefault, setAddrDefault] = useState(true);

  const loadOrders = async (page = 1) => {
    try {
      const res = await apiFetch<{
        items: OrderRecord[];
        pagination: PaginationType;
      }>(`/api/account/orders?page=${page}&limit=10`);
      setOrders(res.items);
      setPagination(res.pagination);
    } catch {
      // ignore
    }
  };

  const loadProfile = async () => {
    try {
      const res = await apiFetch<{user: any; addresses: Address[]}>(
        '/api/account/profile'
      );
      setAddresses(res.addresses);
      setProfName(res.user.name || '');
      setProfEmail(res.user.email || '');
      setProfPhone(res.user.phone || '');
      setAddrRecipient((prev) => prev || res.user.name || '');
      setAddrPhone((prev) => prev || res.user.phone || '');
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!user) return;
    loadOrders(1);
    loadProfile();
  }, [user]);

  useEffect(() => {
    if (!addrZoneId && deliveryZones.length > 0) {
      setAddrZoneId(deliveryZones[0].id);
    }
  }, [deliveryZones, addrZoneId]);

  if (authLoading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 text-sm text-muted">
        Loading your account...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login?redirect=/account" replace />;
  }

  const handleOpenOrder = async (orderNumber: string) => {
    try {
      const res = await apiFetch<{order: OrderRecord}>(`/api/account/orders/${encodeURIComponent(orderNumber)}`);
      const isBankTransfer = res.order.payment_method === 'Bank Transfer';
      const [shipmentRes, refundsRes, paymentRes] = await Promise.all([
        apiFetch<{shipment: any}>(`/api/account/orders/${encodeURIComponent(orderNumber)}/shipment`),
        apiFetch<{items: any[]}>(`/api/account/orders/${encodeURIComponent(orderNumber)}/refund-requests`),
        isBankTransfer
          ? apiFetch<{payment: any}>(`/api/account/orders/${encodeURIComponent(orderNumber)}/payment`)
          : Promise.resolve({payment: null}),
      ]);
      setSelectedOrder(res.order);
      setSelectedShipment(shipmentRes.shipment);
      setRefundRequests(refundsRes.items);
      setPaymentInfo(paymentRes.payment);
      setPaymentReference('');
      setPaymentNote('');
      setRefundAmount(''); setRefundNote('');
    } catch (err: any) {
      addToast(err?.message || 'Could not load order details.', 'error');
    }
  };

  const handleSubmitPaymentReference = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedOrder || !paymentReference.trim() || paymentBusy) return;
    setPaymentBusy(true);
    try {
      await apiFetch(`/api/account/orders/${encodeURIComponent(selectedOrder.order_number)}/payment-reference`, {
        method: 'POST',
        body: JSON.stringify({reference: paymentReference.trim(), note: paymentNote.trim()}),
      });
      addToast('Payment reference submitted for verification.');
      await handleOpenOrder(selectedOrder.order_number);
    } catch (err: any) {
      addToast(err?.message || 'Could not submit payment reference.', 'error');
    } finally {
      setPaymentBusy(false);
    }
  };

  const handleCancelOrder = async (orderNumber: string) => {
    try {
      await apiFetch(`/api/account/orders/${encodeURIComponent(orderNumber)}/cancel`, {
        method: 'POST',
      });
      addToast(`Order ${orderNumber} cancelled.`);
      loadOrders(pagination.page);
      if (selectedOrder?.order_number === orderNumber) {
        handleOpenOrder(orderNumber);
      }
    } catch (err: any) {
      addToast(err?.message || 'Could not cancel order.', 'error');
    }
  };

  const handleReorder = async (orderNumber: string) => {
    try {
      const res = await apiFetch<{addedCount: number; skipped: string[]}>(
        `/api/account/orders/${encodeURIComponent(orderNumber)}/reorder`,
        {method: 'POST'}
      );
      await reloadCart();
      if (res.skipped.length > 0) {
        addToast(
          `Added ${res.addedCount} items. Unavailable items skipped: ${res.skipped.join(', ')}`,
          'info'
        );
      } else {
        addToast(`Added ${res.addedCount} items to your cart.`);
      }
      openCart();
    } catch (err: any) {
      addToast(err?.message || 'Could not reorder.', 'error');
    }
  };


  const handleSubmitRefund = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedOrder || refundBusy) return;
    const amount = Number(refundAmount);
    if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100) {
      addToast('Enter a valid refund amount with up to two decimal places.', 'error');
      return;
    }
    const idempotencyKey = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `refund-${Date.now()}-${Math.random().toString(36).slice(2, 18)}`;
    setRefundBusy(true);
    try {
      await apiFetch(`/api/account/orders/${encodeURIComponent(selectedOrder.order_number)}/refund-requests`, {
        method: 'POST',
        headers: {'Idempotency-Key': idempotencyKey},
        body: JSON.stringify({amount, reason_code: refundReason, customer_note: refundNote}),
      });
      addToast('Refund request submitted for review.');
      await handleOpenOrder(selectedOrder.order_number);
    } catch (err: any) {
      addToast(err?.message || 'Could not submit refund request.', 'error');
    } finally {
      setRefundBusy(false);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidBdPhone(addrPhone)) {
      addToast(
        'Please enter a valid 11-digit Bangladeshi mobile number (01XXXXXXXXX).',
        'error'
      );
      return;
    }
    try {
      await apiFetch('/api/account/addresses', {
        method: 'POST',
        body: JSON.stringify({
          label: addrLabel,
          recipient_name: addrRecipient,
          phone: normalizeBdPhone(addrPhone) || addrPhone,
          zone_id: Number(addrZoneId),
          full_address: addrFull,
          is_default: addrDefault,
        }),
      });
      setAddrFull('');
      addToast('Address saved.');
      loadProfile();
    } catch (err: any) {
      addToast(err?.message || 'Could not save address.', 'error');
    }
  };

  const handleDeleteAddress = async (id: number) => {
    try {
      await apiFetch(`/api/account/addresses/${id}`, {method: 'DELETE'});
      addToast('Address removed.');
      loadProfile();
    } catch (err: any) {
      addToast(err?.message || 'Could not delete address.', 'error');
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profPhone.trim() && !isValidBdPhone(profPhone)) {
      addToast(
        'Please enter a valid 11-digit Bangladeshi mobile number (01XXXXXXXXX).',
        'error'
      );
      return;
    }
    try {
      await apiFetch('/api/account/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name: profName,
          email: profEmail,
          phone: profPhone.trim() ? normalizeBdPhone(profPhone) || profPhone : '',
        }),
      });
      await refreshUser();
      addToast('Profile updated.');
    } catch (err: any) {
      addToast(err?.message || 'Could not update profile.', 'error');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/account/password', {
        method: 'PUT',
        body: JSON.stringify({currentPassword, newPassword}),
      });
      setCurrentPassword('');
      setNewPassword('');
      addToast('Password changed successfully.');
    } catch (err: any) {
      addToast(err?.message || 'Could not update password.', 'error');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-heading">
            Welcome, {user.name}
          </h1>
          <p className="text-sm text-muted mt-1">
            {user.phone || user.email}
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            await logout();
            navigate('/');
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-btn border border-border text-sm font-medium text-text hover:bg-surface self-start cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 bg-surface-alt rounded-btn w-fit">
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-btn cursor-pointer ${
            tab === 'orders' ? 'bg-bg text-heading shadow-xs' : 'text-muted'
          }`}
        >
          <Package className="w-3.5 h-3.5" />
          Orders
        </button>
        <button
          type="button"
          onClick={() => setTab('addresses')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-btn cursor-pointer ${
            tab === 'addresses' ? 'bg-bg text-heading shadow-xs' : 'text-muted'
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          Addresses
        </button>
        <button
          type="button"
          onClick={() => setTab('engagement')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-btn cursor-pointer ${
            tab === 'engagement' ? 'bg-bg text-heading shadow-xs' : 'text-muted'
          }`}
        >
          <Heart className="w-3.5 h-3.5" />
          Saved & Alerts
        </button>
        <button
          type="button"
          onClick={() => setTab('trust')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-btn cursor-pointer ${
            tab === 'trust' ? 'bg-bg text-heading shadow-xs' : 'text-muted'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          Reviews & Support
        </button>
        <button
          type="button"
          onClick={() => setTab('profile')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-btn cursor-pointer ${
            tab === 'profile' ? 'bg-bg text-heading shadow-xs' : 'text-muted'
          }`}
        >
          <User className="w-3.5 h-3.5" />
          Profile & Password
        </button>
      </div>

      {tab === 'orders' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-3">
            {orders.length === 0 ? (
              <div className="rounded-card border border-border bg-surface p-10 text-center text-sm text-muted">
                You have not placed any orders yet.
              </div>
            ) : (
              <>
                {orders.map((o) => {
                  const st = ORDER_STATUS_META[o.status];
                  return (
                    <div
                      key={o.id}
                      className={`rounded-card border p-4 bg-bg transition-colors ${
                        selectedOrder?.order_number === o.order_number
                          ? 'border-primary'
                          : 'border-border'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <button
                            type="button"
                            onClick={() => handleOpenOrder(o.order_number)}
                            className="font-mono text-sm font-bold text-heading hover:text-primary cursor-pointer"
                          >
                            {o.order_number}
                          </button>
                          <p className="text-xs text-muted">
                            {formatDateTime(o.created_at)} · {o.delivery_zone_name}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className={`text-xs font-semibold ${st.textClass}`}>
                            {st.label}
                          </p>
                          <p className="font-mono text-sm font-bold tabular-nums text-heading">
                            {formatMoney(o.total_amount, settings, lang)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 mt-3 pt-3 border-t border-border text-xs">
                        <button
                          type="button"
                          onClick={() => handleOpenOrder(o.order_number)}
                          className="font-medium text-text hover:text-primary cursor-pointer"
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReorder(o.order_number)}
                          className="inline-flex items-center gap-1 font-medium text-primary hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reorder
                        </button>
                        {o.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleCancelOrder(o.order_number)}
                            className="font-medium text-rose-600 hover:underline ml-auto cursor-pointer"
                          >
                            Cancel Order
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                <Pagination pagination={pagination} onPageChange={loadOrders} />
              </>
            )}
          </div>

          <div className="lg:col-span-5">
            {selectedOrder ? (
              <div className="theme-card p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-border pb-3">
                  <div>
                    <h2 className="font-mono text-base font-bold text-heading">
                      {selectedOrder.order_number}
                    </h2>
                    <p className="text-xs text-muted">
                      {ORDER_STATUS_META[selectedOrder.status].label} ·{' '}
                      {selectedOrder.payment_method}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleReorder(selectedOrder.order_number)}
                    className="px-3 py-1.5 rounded-btn bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
                  >
                    Reorder All
                  </button>
                </div>

                <div className="text-xs text-muted space-y-1">
                  <p className="font-medium text-heading">
                    {selectedOrder.customer_name} · {selectedOrder.customer_phone}
                  </p>
                  <p>{selectedOrder.delivery_address}</p>
                  <p>Area: {selectedOrder.delivery_zone_name}</p>
                  {selectedOrder.delivery_time_slot && (
                    <p className="text-primary font-medium">
                      Slot: {selectedOrder.delivery_time_slot}
                    </p>
                  )}
                </div>

                <div className="divide-y divide-border border-t border-b border-border py-1">
                  {selectedOrder.items?.map((item, idx) => (
                    <div key={idx} className="py-2 flex justify-between text-xs">
                      <span>
                        {item.product_name} × {item.quantity}
                      </span>
                      <span className="font-mono tabular-nums text-heading">
                        {formatMoney(item.line_total, settings, lang)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="space-y-1 text-xs">
                  <div className="flex justify-between text-muted">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(selectedOrder.subtotal, settings, lang)}
                    </span>
                  </div>
                  {selectedOrder.discount_amount > 0 && (
                    <div className="flex justify-between text-primary">
                      <span>Discount</span>
                      <span className="font-mono tabular-nums">
                        −{formatMoney(selectedOrder.discount_amount, settings, lang)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-muted">
                    <span>Delivery</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(selectedOrder.delivery_charge, settings, lang)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-heading text-sm pt-1">
                    <span>Total</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(selectedOrder.total_amount, settings, lang)}
                    </span>
                  </div>
                </div>

                <section className="rounded-lg border border-border p-3 space-y-2">
                  <h3 className="text-sm font-semibold text-heading">Delivery tracking</h3>
                  {selectedShipment ? <>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="font-medium text-heading">{selectedShipment.carrier_name} {selectedShipment.service_name}</span><span className="rounded-full bg-primary-soft px-2 py-1 text-primary font-semibold capitalize">{String(selectedShipment.status).replaceAll('_', ' ')}</span></div>
                    {selectedShipment.tracking_number && <p className="text-xs text-muted">Tracking: <span className="font-mono text-heading">{selectedShipment.tracking_number}</span></p>}
                    {selectedShipment.tracking_url && <a href={selectedShipment.tracking_url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary hover:underline">Open carrier tracking</a>}
                    {selectedShipment.estimated_delivery_at && <p className="text-xs text-muted">Estimated delivery: {formatDateTime(selectedShipment.estimated_delivery_at)}</p>}
                    <ol className="space-y-2 border-l border-border pl-3 ml-1">{(selectedShipment.events || []).map((event: any) => <li key={event.id} className="text-xs"><div className="font-semibold text-heading capitalize">{String(event.status).replaceAll('_', ' ')}</div><div className="text-muted">{formatDateTime(event.occurred_at)}{event.note ? ` · ${event.note}` : ''}</div></li>)}</ol>
                  </> : <p className="text-xs text-muted">Shipment and carrier tracking details will appear here after dispatch is arranged.</p>}
                </section>

                {selectedOrder.payment_method === 'Bank Transfer' && <section className="rounded-lg border border-border p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-heading">Bank transfer payment</h3><span className="text-[11px] font-semibold rounded-full bg-surface px-2 py-1 text-heading capitalize">{String(paymentInfo?.status || 'awaiting_reference').replaceAll('_', ' ')}</span></div>
                  <p className="text-xs text-muted">{settings.bank_transfer_instructions || 'Follow the payment instructions provided by the store, then submit the transfer reference below.'}</p>
                  {paymentInfo?.customer_reference && <p className="text-xs text-muted">Submitted reference: <span className="font-mono font-semibold text-heading">{paymentInfo.customer_reference}</span></p>}
                  {paymentInfo?.status === 'awaiting_reference' || paymentInfo?.status === 'rejected' ? <form onSubmit={handleSubmitPaymentReference} className="space-y-2 border-t border-border pt-3">
                    {paymentInfo?.status === 'rejected' && <p className="text-xs text-rose-600">The previous reference was not accepted. Check the details and submit a new reference.</p>}
                    <label className="block text-xs text-muted">Transfer reference<input required minLength={4} maxLength={100} value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} className="mt-1 w-full h-9 rounded-lg border border-border bg-bg px-3 text-sm text-heading" placeholder="Enter the transaction/reference ID"/></label>
                    <label className="block text-xs text-muted">Additional note (optional)<textarea rows={2} maxLength={300} value={paymentNote} onChange={(e) => setPaymentNote(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-heading"/></label>
                    <button type="submit" disabled={paymentBusy} className="h-9 px-3 rounded-btn bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-50">{paymentBusy ? 'Submitting…' : 'Submit transfer reference'}</button>
                  </form> : paymentInfo?.status === 'paid' ? <p className="text-xs text-primary font-semibold">Payment verified by the store.</p> : <p className="text-xs text-muted">Your payment reference is under review. You will see the result here after verification.</p>}
                  <p className="text-[11px] text-muted">Order amount: {formatMoney(Number(paymentInfo?.amount_minor || Math.round(selectedOrder.total_amount * 100)) / 100, settings, lang)} · {paymentInfo?.currency_code || settings.currency_code}</p>
                </section>}

                {(selectedOrder.status === 'delivered' || selectedOrder.status === 'returned') && (selectedOrder.cash_collected === 1 || (selectedOrder.payment_method === 'Bank Transfer' && paymentInfo?.status === 'paid')) && <section className="rounded-lg border border-border p-3 space-y-3">
                  <div><h3 className="text-sm font-semibold text-heading">Refunds</h3><p className="text-xs text-muted mt-1">Refund requests are reviewed by the store. A request does not mean a refund has been approved or paid.</p></div>
                  {refundRequests.length > 0 && <div className="space-y-2">{refundRequests.map((refund: any) => <div key={refund.id} className="flex items-center justify-between gap-3 text-xs border-b border-border pb-2"><div><div className="font-semibold text-heading">{refund.refund_number}</div><div className="text-muted capitalize">{String(refund.reason_code).replaceAll('_', ' ')} · {refund.status}</div></div><div className="font-mono font-semibold text-heading">{formatMoney(Number(refund.amount_minor) / 100, settings, lang)}</div></div>)}</div>}
                  {settings.refunds_enabled === 'false' ? <p className="text-xs text-muted border-t border-border pt-3">Customer refund requests are temporarily disabled. Contact support for assistance with this order.</p> : selectedOrder.status === 'delivered' && <form onSubmit={handleSubmitRefund} className="space-y-2 border-t border-border pt-3">
                    <label className="block text-xs text-muted">Requested amount<input type="number" min="0.01" step="0.01" max={selectedOrder.total_amount} required value={refundAmount} onChange={e => setRefundAmount(e.target.value)} className="mt-1 w-full h-9 rounded-lg border border-border bg-bg px-3 text-sm text-heading"/></label>
                    <label className="block text-xs text-muted">Reason<Select value={refundReason} onChange={e => setRefundReason(e.target.value)} className="mt-1 w-full h-9 rounded-lg border border-border bg-bg px-3 text-sm text-heading"><option value="damaged_item">Damaged item</option><option value="missing_item">Missing item</option><option value="wrong_item">Wrong item</option><option value="quality_issue">Quality issue</option><option value="delivery_issue">Delivery issue</option><option value="other">Other</option></Select></label>
                    <label className="block text-xs text-muted">Details<textarea rows={2} maxLength={1000} value={refundNote} onChange={e => setRefundNote(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-heading" placeholder="Describe the issue"/></label>
                    <button type="submit" disabled={refundBusy} className="h-9 px-3 rounded-btn bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-50">{refundBusy ? 'Submitting…' : 'Submit refund request'}</button>
                  </form>}
                </section>}
              </div>
            ) : (
              <div className="rounded-card border border-border bg-surface p-6 text-center text-xs text-muted">
                Select an order to inspect items and status history.
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'addresses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-6 space-y-3">
            <h2 className="font-display text-lg font-semibold text-heading">
              Saved Delivery Addresses
            </h2>
            {addresses.length === 0 ? (
              <p className="text-sm text-muted">No saved addresses yet.</p>
            ) : (
              addresses.map((a) => (
                <div
                  key={a.id}
                  className="theme-card p-4 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 text-sm">
                    <p className="font-semibold text-heading">
                      {a.label}
                      {a.is_default === 1 && (
                        <span className="text-xs font-normal text-primary ml-2">
                          · Default
                        </span>
                      )}
                    </p>
                    <p className="text-text">
                      {a.recipient_name} · {a.phone}
                    </p>
                    <p className="text-xs text-muted">{a.full_address}</p>
                    <p className="text-xs text-muted">
                      Zone: {a.zone_name || 'N/A'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteAddress(a.id)}
                    aria-label="Delete address"
                    className="p-2 text-muted hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleAddAddress}
            className="lg:col-span-6 theme-card p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-semibold text-heading flex items-center gap-2">
              <Plus className="w-4 h-4 text-primary" />
              Add New Address
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-text mb-1">
                  Label
                </label>
                <input
                  required
                  value={addrLabel}
                  onChange={(e) => setAddrLabel(e.target.value)}
                  placeholder="Home / Office"
                  className="w-full px-3 py-2 text-sm border border-border rounded-input bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-text mb-1">
                  Delivery Zone
                </label>
                <Select
                  value={addrZoneId}
                  onChange={(e) => setAddrZoneId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-border rounded-input bg-bg text-heading"
                >
                  {deliveryZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-text mb-1">
                  Recipient Name
                </label>
                <input
                  required
                  value={addrRecipient}
                  onChange={(e) => setAddrRecipient(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-border rounded-input bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-text mb-1">
                  Mobile Number
                </label>
                <input
                  required
                  value={addrPhone}
                  onChange={(e) => setAddrPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full px-3 py-2 text-sm border border-border rounded-input bg-bg text-heading"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Full Street Address
              </label>
              <textarea
                required
                rows={2}
                value={addrFull}
                onChange={(e) => setAddrFull(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-input bg-bg text-heading"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
              <input
                type="checkbox"
                checked={addrDefault}
                onChange={(e) => setAddrDefault(e.target.checked)}
                className="accent-primary"
              />
              Set as default checkout address
            </label>
            <button
              type="submit"
              className="w-full py-2.5 rounded-btn bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover cursor-pointer"
            >
              Save Address
            </button>
          </form>
        </div>
      )}

      {tab === 'trust' && (
        <AccountTrustTab deliveredOrders={orders.filter((order) => order.status === 'delivered').map((order) => ({order_number: order.order_number, status: order.status}))} />
      )}

      {tab === 'engagement' && <AccountEngagementTab />}

      {tab === 'profile' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <form
            onSubmit={handleUpdateProfile}
            className="theme-card p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-semibold text-heading">
              Profile Details
            </h2>
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Full Name
              </label>
              <input
                required
                value={profName}
                onChange={(e) => setProfName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Email Address
              </label>
              <input
                type="email"
                value={profEmail}
                onChange={(e) => setProfEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Bangladeshi Mobile Number
              </label>
              <input
                value={profPhone}
                onChange={(e) => setProfPhone(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading"
              />
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-btn bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover cursor-pointer"
            >
              Save Profile
            </button>
          </form>

          <form
            onSubmit={handleChangePassword}
            className="theme-card p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-semibold text-heading">
              Change Password
            </h2>
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                Current Password
              </label>
              <input
                required
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-text mb-1">
                New Password (min 6 characters)
              </label>
              <input
                required
                type="password"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading"
              />
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-btn border border-border text-heading text-sm font-semibold hover:bg-surface cursor-pointer"
            >
              Update Password
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
