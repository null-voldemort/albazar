import {Banknote, Clock, Printer, X} from 'lucide-react';
import {useEffect, useState} from 'react';
import {BrandLogo} from '../../components/common/BrandLogo';
import {Pagination} from '../../components/common/Pagination';
import {SearchInput} from '../../components/common/SearchInput';
import {TableRowsSkeleton} from '../../components/common/Skeleton';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatDateTime, formatMoney, ORDER_STATUS_META} from '../../lib/format';
import type {OrderRecord, OrderStatus, Pagination as PaginationType, Shop} from '../../types';
import {Select} from '../../components/common/Select';
import {DateField} from '../../components/common/DateField';
import {canTransitionOrderStatus} from '../../lib/orderTransitions';

const STATUS_OPTIONS: OrderStatus[] = [
  'pending',
  'confirmed',
  'packed',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
];

function isStatusOptionDisabled(current: OrderStatus, next: OrderStatus, paymentMethod?: string): boolean {
  return !canTransitionOrderStatus(current, next, paymentMethod);
}

function canMarkCashCollected(order: OrderRecord): boolean {
  return order.cash_collected === 1 ||
    (order.payment_method === 'Cash on Delivery' && order.status === 'delivered');
}

export function AdminOrdersPage() {
  const {deliveryZones, settings, addToast} = useStore();

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [pagination, setPagination] = useState<PaginationType>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState('all');
  const [zoneFilter, setZoneFilter] = useState('');
  const [shopFilter, setShopFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [statusNote, setStatusNote] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [editItems, setEditItems] = useState<
    Array<{productId: number; name: string; quantity: number}>
  >([]);

  const fetchOrders = async (searchOverride?: string, pageOverride?: number) => {
    setLoading(true);
    try {
      const qSearch = searchOverride !== undefined ? searchOverride : search;
      const qPage = pageOverride !== undefined ? pageOverride : page;
      const p = new URLSearchParams({
        page: String(qPage),
        limit: '15',
        status: statusFilter,
      });
      if (zoneFilter) p.set('zoneId', zoneFilter);
      if (shopFilter) p.set('shopId', shopFilter);
      if (dateFrom) p.set('dateFrom', dateFrom);
      if (dateTo) p.set('dateTo', dateTo);
      if (qSearch.trim()) p.set('search', qSearch.trim());

      const [res, shopRes] = await Promise.all([
        apiFetch<{
          items: OrderRecord[];
          pagination: PaginationType;
        }>(`/api/admin/orders?${p.toString()}`),
        apiFetch<{items: Shop[]}>('/api/admin/shops').catch(() => ({items: []})),
      ]);
      setOrders(res.items);
      setPagination(res.pagination);
      setShops(shopRes.items);
    } catch (err: any) {
      addToast(err?.message || 'Could not load orders.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [page, statusFilter, zoneFilter, shopFilter, dateFrom, dateTo]);

  const openOrderDetail = async (id: number) => {
    try {
      const res = await apiFetch<{order: OrderRecord}>(`/api/admin/orders/${id}`);
      setSelectedOrder(res.order);
      setAdminNotes(res.order.admin_notes || '');
      setStatusNote('');
      setEditItems(
        (res.order.items || [])
          .filter((i) => i.product_id)
          .map((i) => ({
            productId: i.product_id!,
            name: i.product_name,
            quantity: i.quantity,
          }))
      );
    } catch (err: any) {
      addToast(err?.message || 'Could not open order.', 'error');
    }
  };

  const handleStatusChange = async (newStatus: OrderStatus) => {
    if (!selectedOrder) return;
    try {
      await apiFetch(`/api/admin/orders/${selectedOrder.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({status: newStatus, note: statusNote}),
      });
      addToast(`Order status updated to ${ORDER_STATUS_META[newStatus].label}.`);
      openOrderDetail(selectedOrder.id);
      fetchOrders();
    } catch (err: any) {
      addToast(err?.message || 'Status update failed.', 'error');
    }
  };

  const handleToggleCash = async (order: OrderRecord) => {
    try {
      const next = order.cash_collected !== 1;
      await apiFetch(`/api/admin/orders/${order.id}/cash`, {
        method: 'PATCH',
        body: JSON.stringify({cash_collected: next}),
      });
      addToast(next ? 'Marked cash as collected.' : 'Unmarked cash collection.');
      if (selectedOrder?.id === order.id) openOrderDetail(order.id);
      fetchOrders();
    } catch (err: any) {
      addToast(err?.message || 'Update failed.', 'error');
    }
  };

  const handleSaveOrderEdits = async () => {
    if (!selectedOrder) return;
    try {
      const canEditItems =
        selectedOrder.status !== 'cancelled' &&
        selectedOrder.status !== 'returned' &&
        editItems.length > 0;

      await apiFetch(`/api/admin/orders/${selectedOrder.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          admin_notes: adminNotes,
          items: canEditItems
            ? editItems.map((i) => ({
                productId: i.productId,
                quantity: Math.max(1, i.quantity),
              }))
            : undefined,
        }),
      });
      addToast('Order notes and items updated.');
      openOrderDetail(selectedOrder.id);
      fetchOrders();
    } catch (err: any) {
      addToast(err?.message || 'Could not update order.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print space-y-4">
        <h1 className="font-display text-2xl font-bold text-heading">Orders</h1>

        {/* Filters */}
        <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-center">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              fetchOrders(search, 1);
            }}
            className="lg:col-span-2"
          >
            <SearchInput
              size="sm"
              value={search}
              onChange={setSearch}
              onClear={() => {
                setPage(1);
                fetchOrders('', 1);
              }}
              placeholder="Order #, customer name, or 01XXXXXXXXX"
              ariaLabel="Search orders"
            />
          </form>

          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          >
            <option value="all">All Statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {ORDER_STATUS_META[s].label}
              </option>
            ))}
          </Select>

          <Select
            value={shopFilter}
            onChange={(e) => {
              setShopFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          >
            <option value="">All Shops</option>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.is_official ? `Official: ${s.name}` : s.name}
              </option>
            ))}
          </Select>

          <Select
            value={zoneFilter}
            onChange={(e) => {
              setZoneFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          >
            <option value="">All Areas</option>
            {deliveryZones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </Select>

          <DateField
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            aria-label="Date from" placeholder="From date"
            className="h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          />
          <DateField
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            aria-label="Date to" placeholder="To date"
            className="h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          />
        </div>

        {/* Orders Table */}
        <div className="theme-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface border-b border-border text-xs text-muted">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Order</th>
                  <th className="px-4 py-3 text-left font-medium">Customer</th>
                  <th className="px-4 py-3 text-left font-medium">Area & Slot</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-left font-medium">COD Cash</th>
                  <th className="px-4 py-3 text-right font-medium">Total</th>
                  <th className="px-4 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <TableRowsSkeleton rows={6} cols={7} />
                ) : orders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-muted">
                      No orders match these filters.
                    </td>
                  </tr>
                ) : (
                  orders.map((o) => (
                    <tr key={o.id} className="hover:bg-surface/60">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-bold text-heading">
                          {o.order_number}
                        </p>
                        <p className="text-[11px] text-muted">
                          {formatDateTime(o.created_at)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-heading">
                          {o.customer_name}{' '}
                          <span className="text-xs font-normal text-muted">
                            · {o.is_guest ? 'Guest' : 'Account'}
                          </span>
                        </p>
                        <p className="text-xs font-mono text-muted">
                          {o.customer_phone}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-text">
                        <p className="font-medium text-heading">
                          {o.shop_name || 'Official Store'}
                        </p>
                        <p className="text-[11px] text-muted">
                          {o.delivery_zone_name}
                          {o.delivery_time_slot ? ` · ${o.delivery_time_slot}` : ''}
                        </p>
                      </td>
                      <td
                        className={`px-4 py-3 text-xs font-semibold ${
                          ORDER_STATUS_META[o.status].textClass
                        }`}
                      >
                        {ORDER_STATUS_META[o.status].label}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <button
                          type="button"
                          onClick={() => handleToggleCash(o)}
                          disabled={!canMarkCashCollected(o)}
                          className={`inline-flex items-center gap-1 font-medium cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                            o.cash_collected
                              ? 'text-primary'
                              : 'text-muted hover:text-heading'
                          }`}
                        >
                          <Banknote className="w-3.5 h-3.5" />
                          {o.cash_collected ? 'Collected' : 'Uncollected'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-heading">
                        {formatMoney(o.total_amount, settings)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openOrderDetail(o.id)}
                          className="px-3 py-1.5 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface cursor-pointer whitespace-nowrap"
                        >
                          Manage / Print
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="px-4 pb-4">
            <Pagination pagination={pagination} onPageChange={setPage} />
          </div>
        </div>
      </div>

      {/* Order Detail & Print Slip Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setSelectedOrder(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-bg w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-[var(--ab-radius-card)] border border-border p-6 space-y-6"
          >
            {/* Printable Header */}
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-3">
                  <BrandLogo heightClass="h-11" />
                  <div className="text-xs text-muted">
                    <p className="font-semibold text-heading">
                      {settings.store_name || 'Al Bazar'} Invoice & Delivery Slip
                    </p>
                    <p>
                      {settings.contact_phone} · {settings.contact_address}
                    </p>
                  </div>
                </div>
                <h2 className="font-mono text-xl font-bold text-heading pt-1">
                  {selectedOrder.order_number}
                </h2>
                <p className="text-xs text-muted">
                  Placed {formatDateTime(selectedOrder.created_at)} ·{' '}
                  {selectedOrder.is_guest ? 'Guest Order' : 'Registered Account'}
                </p>
              </div>
              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Slip
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  aria-label="Close modal"
                  className="p-2 text-muted hover:text-heading cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-muted">
                  Customer & Delivery
                </p>
                <p className="font-semibold text-heading">
                  {selectedOrder.customer_name}
                </p>
                <p className="font-mono text-xs text-text">
                  {selectedOrder.customer_phone}
                </p>
                {selectedOrder.customer_email && (
                  <p className="text-xs text-muted">
                    {selectedOrder.customer_email}
                  </p>
                )}
                <p className="text-xs text-text pt-1">
                  {selectedOrder.delivery_address}
                </p>
                <p className="text-xs text-muted">
                  Zone: <span className="font-medium text-heading">{selectedOrder.delivery_zone_name}</span>
                </p>
                {selectedOrder.delivery_time_slot && (
                  <p className="text-xs text-muted inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-primary" />
                    Slot: <span className="font-medium text-heading">{selectedOrder.delivery_time_slot}</span>
                  </p>
                )}
                {selectedOrder.order_note && (
                  <p className="text-xs text-amber-700 pt-1">
                    Customer Note: {selectedOrder.order_note}
                  </p>
                )}
              </div>

              {/* COD Collection Box (Visible on Print & Screen) */}
              <div className="space-y-3">
                <div className="rounded-[var(--ab-radius-card)] border-2 border-heading/20 bg-surface p-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Payment Method: {selectedOrder.payment_method}
                  </p>
                  {selectedOrder.cash_collected ? (
                    <div className="pt-1">
                      <p className="font-display text-lg font-bold text-primary">
                        PAID / CASH COLLECTED
                      </p>
                      <p className="font-mono text-xs text-muted tabular-nums">
                        Amount: {formatMoney(selectedOrder.total_amount, settings)}
                      </p>
                    </div>
                  ) : (
                    <div className="pt-1">
                      <p className="text-xs font-semibold text-heading">
                        CASH TO COLLECT ON DELIVERY:
                      </p>
                      <p className="font-mono text-2xl font-bold text-heading tabular-nums">
                        {formatMoney(selectedOrder.total_amount, settings)}
                      </p>
                    </div>
                  )}
                </div>

                <div className="space-y-2 no-print">
                  <p className="text-xs font-semibold text-muted">
                    Workflow & Cash Status
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Select
                      value={selectedOrder.status}
                      onChange={(e) =>
                        handleStatusChange(e.target.value as OrderStatus)
                      }
                      className="px-3 py-2 text-xs font-semibold border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                    >
                      {STATUS_OPTIONS.map((s) => (
                        <option key={s} value={s} disabled={isStatusOptionDisabled(selectedOrder.status, s, selectedOrder.payment_method)}>
                          {ORDER_STATUS_META[s].label}
                        </option>
                      ))}
                    </Select>
                    <button
                      type="button"
                      onClick={() => handleToggleCash(selectedOrder)}
                      disabled={!canMarkCashCollected(selectedOrder)}
                      className={`px-3 py-2 rounded-[var(--ab-radius-btn)] text-xs font-semibold border cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                        selectedOrder.cash_collected
                          ? 'bg-primary-soft border-primary/30 text-primary'
                          : 'bg-bg border-border text-heading'
                      }`}
                    >
                      {selectedOrder.cash_collected
                        ? 'Cash Collected'
                        : 'Mark Cash Collected'}
                    </button>
                  </div>
                  <input
                    value={statusNote}
                    onChange={(e) => setStatusNote(e.target.value)}
                    placeholder="Optional note for status change"
                    className="w-full px-3 py-1.5 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                  />
                </div>
              </div>
            </div>

            {/* Order Items (printable) */}
            <div className="space-y-3 border-t border-border pt-4">
              <h3 className="text-xs font-semibold text-heading">Order Items</h3>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-muted text-left">
                    <th className="pb-2">Product</th>
                    <th className="pb-2 text-right">Unit Price</th>
                    <th className="pb-2 text-right">Qty</th>
                    <th className="pb-2 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {selectedOrder.items?.map((item, idx) => (
                    <tr key={idx}>
                      <td className="py-2">
                        <p className="font-medium text-heading">
                          {item.product_name}
                        </p>
                        <p className="text-muted font-mono">
                          {item.product_sku} · {item.product_unit}
                        </p>
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">
                        {formatMoney(item.unit_price, settings)}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">
                        {item.quantity}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums font-semibold text-heading">
                        {formatMoney(item.line_total, settings)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="border-t border-border pt-3 space-y-1 text-xs max-w-xs ml-auto">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(selectedOrder.subtotal, settings)}
                  </span>
                </div>
                {selectedOrder.discount_amount > 0 && (
                  <div className="flex justify-between text-primary">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums">
                      −{formatMoney(selectedOrder.discount_amount, settings)}
                    </span>
                  </div>
                )}
                {(selectedOrder.service_fee ?? 0) > 0 && (
                  <div className="flex justify-between">
                    <span>Shop &amp; Service Fees</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(selectedOrder.service_fee || 0, settings)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Delivery</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(selectedOrder.delivery_charge, settings)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-sm text-heading pt-1 border-t border-border">
                  <span>Total (COD)</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(selectedOrder.total_amount, settings)}
                  </span>
                </div>
                {(selectedOrder.platform_commission ?? 0) > 0 && (
                  <div className="flex justify-between text-primary pt-1">
                    <span>Platform Commission</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(selectedOrder.platform_commission || 0, settings)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Admin Edit Quantities & Internal Notes */}
            <div className="border-t border-border pt-4 space-y-3 no-print">
              <h3 className="text-xs font-semibold text-heading">
                Adjust Quantities & Internal Notes
              </h3>
              {editItems.length > 0 &&
                selectedOrder.status !== 'cancelled' &&
                selectedOrder.status !== 'returned' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {editItems.map((ei, idx) => (
                      <div
                        key={ei.productId}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--ab-radius-input)] border border-border text-xs"
                      >
                        <span className="truncate">{ei.name}</span>
                        <input
                          type="number"
                          min={1}
                          value={ei.quantity}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            setEditItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? {...row, quantity: val} : row
                              )
                            );
                          }}
                          className="w-16 px-2 py-1 border border-border rounded font-mono text-right bg-bg text-heading"
                        />
                      </div>
                    ))}
                  </div>
                )}

              <textarea
                rows={2}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Internal staff/courier notes..."
                className="w-full px-3 py-2 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
              <button
                type="button"
                onClick={handleSaveOrderEdits}
                className="px-4 py-2 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
              >
                Save Order Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
