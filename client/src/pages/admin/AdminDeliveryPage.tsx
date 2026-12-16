import {Clock, Plus, Trash2} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney} from '../../lib/format';
import type {DeliveryTimeSlot, DeliveryZone} from '../../types';
import {Select} from '../../components/common/Select';
import {DateField} from '../../components/common/DateField';

type ShipmentRow = {
  id: number; order_id: number; order_number: string; customer_name: string; customer_phone: string;
  carrier_name: string; service_name: string; tracking_number: string; tracking_url: string; status: string;
  estimated_delivery_at: string | null; shipping_cost_minor: number; order_status: string;
};

export function AdminDeliveryPage() {
  const {settings, addToast, refreshBootstrap} = useStore();
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [slots, setSlots] = useState<DeliveryTimeSlot[]>([]);
  const [shipments, setShipments] = useState<ShipmentRow[]>([]);
  const [shipmentOrderId, setShipmentOrderId] = useState('');
  const [carrierName, setCarrierName] = useState('');
  const [carrierService, setCarrierService] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingUrl, setTrackingUrl] = useState('');
  const [estimatedDelivery, setEstimatedDelivery] = useState('');
  const [shipmentBusy, setShipmentBusy] = useState(false);
  const [nextShipmentStatus, setNextShipmentStatus] = useState<Record<number, string>>({});
  const [slotsEnabled, setSlotsEnabled] = useState(
    settings.delivery_slots_enabled !== 'false'
  );

  // Zone form state
  const [editingZoneId, setEditingZoneId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [areaCode, setAreaCode] = useState('');
  const [charge, setCharge] = useState('60');
  const [minOrder, setMinOrder] = useState('300');
  const [freeMin, setFreeMin] = useState('');
  const [sortOrder, setSortOrder] = useState('0');
  const [isActive, setIsActive] = useState(true);

  // Time Slot form state
  const [editingSlotId, setEditingSlotId] = useState<number | null>(null);
  const [slotLabel, setSlotLabel] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('12:00');
  const [slotSortOrder, setSlotSortOrder] = useState('1');
  const [slotActive, setSlotActive] = useState(true);

  const load = async () => {
    const [zRes, sRes, shipmentRes] = await Promise.all([
      apiFetch<{items: DeliveryZone[]}>('/api/admin/delivery-zones'),
      apiFetch<{items: DeliveryTimeSlot[]}>('/api/admin/delivery-slots'),
      apiFetch<{items: ShipmentRow[]}>('/api/admin/shipments?page=1&limit=100'),
    ]);
    setZones(zRes.items);
    setSlots(sRes.items);
    setShipments(shipmentRes.items);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  useEffect(() => {
    setSlotsEnabled(settings.delivery_slots_enabled !== 'false');
  }, [settings.delivery_slots_enabled]);

  const resetZone = () => {
    setEditingZoneId(null);
    setName('');
    setAreaCode('');
    setCharge('60');
    setMinOrder('300');
    setFreeMin('');
    setSortOrder('0');
    setIsActive(true);
  };

  const resetSlot = () => {
    setEditingSlotId(null);
    setSlotLabel('');
    setStartTime('09:00');
    setEndTime('12:00');
    setSlotSortOrder('1');
    setSlotActive(true);
  };

  const handleShipmentSave = async (event: React.FormEvent) => {
    event.preventDefault();
    const orderId = Number(shipmentOrderId);
    if (!Number.isSafeInteger(orderId) || orderId <= 0 || carrierName.trim().length < 2) return;
    setShipmentBusy(true);
    try {
      await apiFetch(`/api/admin/orders/${orderId}/shipment`, {
        method: 'PUT',
        body: JSON.stringify({
          carrier_name: carrierName.trim(), service_name: carrierService.trim(),
          tracking_number: trackingNumber.trim(), tracking_url: trackingUrl.trim(),
          estimated_delivery_at: estimatedDelivery ? new Date(estimatedDelivery).toISOString() : null,
          shipping_cost_minor: 0, admin_note: '',
        }),
      });
      addToast('Shipment details saved.');
      setShipmentOrderId(''); setCarrierName(''); setCarrierService(''); setTrackingNumber(''); setTrackingUrl(''); setEstimatedDelivery('');
      await load();
    } catch (err: any) { addToast(err?.message || 'Could not save shipment.', 'error'); }
    finally { setShipmentBusy(false); }
  };

  const handleShipmentEvent = async (shipment: ShipmentRow) => {
    const status = nextShipmentStatus[shipment.id];
    if (!status) return;
    const eventKey = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `shipment-${Date.now()}-${Math.random().toString(36).slice(2, 18)}`;
    const note = window.prompt('Optional tracking update note:') || '';
    setShipmentBusy(true);
    try {
      await apiFetch(`/api/admin/orders/${shipment.order_id}/shipment/events`, {
        method: 'POST', body: JSON.stringify({status, note, event_key: eventKey}),
      });
      addToast('Shipment timeline updated.');
      setNextShipmentStatus(current => ({...current, [shipment.id]: ''}));
      await load();
    } catch (err: any) { addToast(err?.message || 'Could not update shipment status.', 'error'); }
    finally { setShipmentBusy(false); }
  };

  const handleZoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name,
      area_code: areaCode,
      delivery_charge: Number(charge),
      min_order_amount: Number(minOrder) || 0,
      free_delivery_min: freeMin ? Number(freeMin) : null,
      sort_order: Number(sortOrder) || 0,
      is_active: isActive,
    };
    try {
      if (editingZoneId) {
        await apiFetch(`/api/admin/delivery-zones/${editingZoneId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        addToast('Delivery zone updated.');
      } else {
        await apiFetch('/api/admin/delivery-zones', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast('Delivery zone created.');
      }
      resetZone();
      load();
      refreshBootstrap();
    } catch (err: any) {
      addToast(err?.message || 'Save failed.', 'error');
    }
  };

  const handleDeleteZone = async (id: number) => {
    try {
      await apiFetch(`/api/admin/delivery-zones/${id}`, {method: 'DELETE'});
      addToast('Zone deleted.');
      load();
      refreshBootstrap();
    } catch (err: any) {
      addToast(err?.message || 'Delete failed.', 'error');
    }
  };

  const handleToggleSlotsEnabled = async (enabled: boolean) => {
    setSlotsEnabled(enabled);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          delivery_slots_enabled: enabled ? 'true' : 'false',
        }),
      });
      await refreshBootstrap();
      addToast(
        enabled
          ? 'Delivery time slots enabled on checkout.'
          : 'Delivery time slots hidden from checkout.'
      );
    } catch (err: any) {
      addToast(err?.message || 'Could not update setting.', 'error');
    }
  };

  const handleSlotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      label: slotLabel,
      start_time: startTime,
      end_time: endTime,
      sort_order: Number(slotSortOrder) || 0,
      is_active: slotActive,
    };
    try {
      if (editingSlotId) {
        await apiFetch(`/api/admin/delivery-slots/${editingSlotId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        addToast('Delivery time slot updated.');
      } else {
        await apiFetch('/api/admin/delivery-slots', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast('Delivery time slot created.');
      }
      resetSlot();
      load();
      refreshBootstrap();
    } catch (err: any) {
      addToast(err?.message || 'Save failed.', 'error');
    }
  };

  const handleDeleteSlot = async (id: number) => {
    try {
      await apiFetch(`/api/admin/delivery-slots/${id}`, {method: 'DELETE'});
      addToast('Time slot deleted.');
      load();
      refreshBootstrap();
    } catch (err: any) {
      addToast(err?.message || 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-10">
      <section className="theme-card overflow-hidden">
        <div className="p-4 border-b border-border"><h1 className="font-display text-xl font-bold text-heading">Shipment Operations</h1><p className="text-sm text-muted mt-1">Create carrier records and maintain a timestamped tracking timeline. Carrier updates are manual until an approved carrier connection is configured.</p></div>
        {settings.shipment_tracking_enabled === 'false' ? (
          <div className="m-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Manual shipment tracking is disabled by the primary administrator. Existing shipment history remains available and unchanged.
          </div>
        ) : (
          <form onSubmit={handleShipmentSave} className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="text-xs text-muted space-y-1">Order ID<input type="number" min="1" required value={shipmentOrderId} onChange={e => setShipmentOrderId(e.target.value)} className="w-full h-10 rounded-lg border border-border bg-bg px-3 text-sm text-heading" placeholder="Internal order ID"/></label>
            <label className="text-xs text-muted space-y-1">Carrier name<input required minLength={2} maxLength={100} value={carrierName} onChange={e => setCarrierName(e.target.value)} className="w-full h-10 rounded-lg border border-border bg-bg px-3 text-sm text-heading" placeholder="Carrier / delivery service"/></label>
            <label className="text-xs text-muted space-y-1">Service name<input maxLength={100} value={carrierService} onChange={e => setCarrierService(e.target.value)} className="w-full h-10 rounded-lg border border-border bg-bg px-3 text-sm text-heading" placeholder="Standard / express"/></label>
            <label className="text-xs text-muted space-y-1">Tracking number<input maxLength={120} value={trackingNumber} onChange={e => setTrackingNumber(e.target.value)} className="w-full h-10 rounded-lg border border-border bg-bg px-3 text-sm text-heading"/></label>
            <label className="text-xs text-muted space-y-1 lg:col-span-2">Tracking URL<input type="url" maxLength={500} value={trackingUrl} onChange={e => setTrackingUrl(e.target.value)} className="w-full h-10 rounded-lg border border-border bg-bg px-3 text-sm text-heading" placeholder="https://tracking.your-carrier/track/..."/></label>
            <label className="text-xs text-muted space-y-1">Estimated delivery<DateField type="datetime-local" value={estimatedDelivery} onChange={e => setEstimatedDelivery(e.target.value)} className="w-full h-10 rounded-lg border border-border bg-bg px-3 text-sm text-heading"/></label>
            <div className="flex items-end"><button type="submit" disabled={shipmentBusy} className="h-10 w-full rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-50">{shipmentBusy ? 'Saving…' : 'Save shipment'}</button></div>
          </form>
        )}
        <div className="overflow-x-auto border-t border-border"><table className="w-full text-sm"><thead className="bg-surface text-xs text-muted"><tr><th className="px-4 py-3 text-left">Order / Recipient</th><th className="px-4 py-3 text-left">Carrier / Tracking</th><th className="px-4 py-3 text-left">Current status</th><th className="px-4 py-3 text-right">Update status</th></tr></thead><tbody className="divide-y divide-border">{shipments.map(shipment => {
          const choices: Record<string, string[]> = {label_created:['picked_up','cancelled'],picked_up:['in_transit','delivery_failed','returned_to_sender'],in_transit:['out_for_delivery','delivery_failed','returned_to_sender'],out_for_delivery:['delivered','delivery_failed','returned_to_sender'],delivery_failed:['out_for_delivery','in_transit','returned_to_sender'],delivered:[],returned_to_sender:[],cancelled:[]};
          return <tr key={shipment.id}><td className="px-4 py-3"><div className="font-mono text-xs font-semibold">{shipment.order_number}</div><div className="text-xs text-muted">{shipment.customer_name} · {shipment.customer_phone}</div><div className="text-[11px] text-muted capitalize">Order: {shipment.order_status.replaceAll('_',' ')}</div></td><td className="px-4 py-3"><div className="font-medium text-heading">{shipment.carrier_name} {shipment.service_name}</div><div className="font-mono text-xs text-muted">{shipment.tracking_number || 'No tracking number'}</div>{shipment.tracking_url && <a href={shipment.tracking_url} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">Open tracking</a>}</td><td className="px-4 py-3 text-xs font-semibold capitalize">{shipment.status.replaceAll('_',' ')}</td><td className="px-4 py-3"><div className="flex justify-end gap-2"><Select value={nextShipmentStatus[shipment.id] || ''} onChange={e => setNextShipmentStatus(current => ({...current,[shipment.id]:e.target.value}))} className="h-9 max-w-40 rounded-lg border border-border bg-bg px-2 text-xs"><option value="">Choose status</option>{(choices[shipment.status] || []).map(status => <option key={status} value={status}>{status.replaceAll('_',' ')}</option>)}</Select><button type="button" disabled={shipmentBusy || settings.shipment_tracking_enabled === 'false' || !nextShipmentStatus[shipment.id]} onClick={() => void handleShipmentEvent(shipment)} className="h-9 px-3 rounded-lg bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-40">Update</button></div></td></tr>;
        })}{shipments.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-sm text-muted">No shipments have been created yet.</td></tr>}</tbody></table></div>
      </section>

      {/* Delivery Zones */}
      <section className="space-y-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-heading">
            Delivery Zones & Fees
          </h1>
          <p className="text-sm text-muted">
            Global free delivery threshold:{' '}
            <span className="font-mono font-semibold text-heading">
              {formatMoney(settings.free_delivery_global_min || 1500, settings)}
            </span>{' '}
            (configurable in Store Settings)
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 theme-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface border-b border-border text-xs text-muted">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Area / Zone</th>
                    <th className="px-4 py-3 text-right font-medium">Fee</th>
                    <th className="px-4 py-3 text-right font-medium">Min Order</th>
                    <th className="px-4 py-3 text-right font-medium">Free Over</th>
                    <th className="px-4 py-3 text-left font-medium">Status</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {zones.map((z) => (
                    <tr key={z.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-heading">{z.name}</p>
                        <p className="text-xs font-mono text-muted">{z.area_code}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatMoney(z.delivery_charge, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                        {formatMoney(z.min_order_amount, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                        {z.free_delivery_min !== null
                          ? formatMoney(z.free_delivery_min, settings)
                          : 'Global'}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {z.is_active ? (
                          <span className="text-primary font-medium">Active</span>
                        ) : (
                          <span className="text-muted">Disabled</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingZoneId(z.id);
                            setName(z.name);
                            setAreaCode(z.area_code);
                            setCharge(String(z.delivery_charge));
                            setMinOrder(String(z.min_order_amount));
                            setFreeMin(
                              z.free_delivery_min !== null
                                ? String(z.free_delivery_min)
                                : ''
                            );
                            setSortOrder(String(z.sort_order ?? 0));
                            setIsActive(z.is_active === 1);
                          }}
                          className="text-xs font-medium text-primary hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteZone(z.id)}
                          aria-label={`Delete ${z.name}`}
                          className="text-muted hover:text-rose-600 cursor-pointer align-middle"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form
            onSubmit={handleZoneSubmit}
            className="lg:col-span-5 theme-card p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-heading flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-primary" />
                {editingZoneId ? 'Edit Delivery Zone' : 'New Delivery Zone'}
              </h2>
              {editingZoneId && (
                <button
                  type="button"
                  onClick={resetZone}
                  className="text-xs text-muted hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Area / Neighborhood Name *
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Dhaka City"
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Area Code
                </label>
                <input
                  value={areaCode}
                  onChange={(e) => setAreaCode(e.target.value)}
                  placeholder="DHK-CITY"
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Delivery Fee (BDT) *
                </label>
                <input
                  required
                  type="number"
                  step="1"
                  min="0"
                  value={charge}
                  onChange={(e) => setCharge(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Min Order (BDT)
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={minOrder}
                  onChange={(e) => setMinOrder(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Free Delivery Over
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  placeholder="Optional (e.g. 1500)"
                  value={freeMin}
                  onChange={(e) => setFreeMin(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="accent-primary"
              />
              <span>Zone active for checkout</span>
            </label>
            <button
              type="submit"
              className="w-full py-2.5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
            >
              {editingZoneId ? 'Update Zone' : 'Create Zone'}
            </button>
          </form>
        </div>
      </section>

      {/* Delivery Time Slots */}
      <section className="space-y-4 pt-6 border-t border-border">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-heading flex items-center gap-2">
              <Clock className="w-5 h-5 text-primary" />
              Delivery Time Slots
            </h2>
            <p className="text-sm text-muted">
              Let customers pick a preferred delivery window at checkout.
            </p>
          </div>
          <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-semibold text-heading cursor-pointer">
            <input
              type="checkbox"
              checked={slotsEnabled}
              onChange={(e) => handleToggleSlotsEnabled(e.target.checked)}
              className="accent-primary w-4 h-4"
            />
            <span>Enable Time Slot Selection on Checkout</span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 theme-card overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-surface border-b border-border text-xs text-muted">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Slot Label</th>
                  <th className="px-4 py-3 text-left font-medium">Window</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {slots.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-muted text-xs">
                      No delivery slots configured.
                    </td>
                  </tr>
                ) : (
                  slots.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-medium text-heading">
                        {s.label}
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-muted">
                        {s.start_time && s.end_time
                          ? `${s.start_time} – ${s.end_time}`
                          : 'Flexible'}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {s.is_active ? (
                          <span className="text-primary font-medium">Active</span>
                        ) : (
                          <span className="text-muted">Disabled</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSlotId(s.id);
                            setSlotLabel(s.label);
                            setStartTime(s.start_time || '');
                            setEndTime(s.end_time || '');
                            setSlotSortOrder(String(s.sort_order ?? 0));
                            setSlotActive(s.is_active === 1);
                          }}
                          className="text-xs font-medium text-primary hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSlot(s.id)}
                          aria-label={`Delete ${s.label}`}
                          className="text-muted hover:text-rose-600 cursor-pointer align-middle"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={handleSlotSubmit}
            className="lg:col-span-5 theme-card p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-heading flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-primary" />
                {editingSlotId ? 'Edit Time Slot' : 'New Time Slot'}
              </h3>
              {editingSlotId && (
                <button
                  type="button"
                  onClick={resetSlot}
                  className="text-xs text-muted hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Display Label *
              </label>
              <input
                required
                value={slotLabel}
                onChange={(e) => setSlotLabel(e.target.value)}
                placeholder="Morning (9 AM – 12 PM)"
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Start
                </label>
                <input
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  placeholder="09:00"
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  End
                </label>
                <input
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  placeholder="12:00"
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Sort
                </label>
                <input
                  type="number"
                  min="0"
                  value={slotSortOrder}
                  onChange={(e) => setSlotSortOrder(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
              <input
                type="checkbox"
                checked={slotActive}
                onChange={(e) => setSlotActive(e.target.checked)}
                className="accent-primary"
              />
              <span>Slot active for checkout</span>
            </label>
            <button
              type="submit"
              className="w-full py-2.5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
            >
              {editingSlotId ? 'Update Time Slot' : 'Create Time Slot'}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
