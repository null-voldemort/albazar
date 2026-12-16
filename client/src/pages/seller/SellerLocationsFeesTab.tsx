import {Globe2, MapPin, Plus, Receipt, Trash2} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney} from '../../lib/format';
import type {ShopFee, ShopServiceLocation} from '../../types';
import {Select} from '../../components/common/Select';

export function SellerLocationsFeesTab() {
  const {settings, addToast} = useStore();
  const [locations, setLocations] = useState<ShopServiceLocation[]>([]);
  const [fees, setFees] = useState<ShopFee[]>([]);
  const [loading, setLoading] = useState(true);

  // Location form
  const [editingLocId, setEditingLocId] = useState<number | null>(null);
  const [country, setCountry] = useState('Bangladesh');
  const [regionCity, setRegionCity] = useState('');
  const [areaCode, setAreaCode] = useState('');
  const [shippingFee, setShippingFee] = useState('80');
  const [minOrder, setMinOrder] = useState('300');
  const [freeShippingMin, setFreeShippingMin] = useState('');
  const [eta, setEta] = useState('1-3 business days');
  const [locActive, setLocActive] = useState(true);

  // Fee form
  const [editingFeeId, setEditingFeeId] = useState<number | null>(null);
  const [feeName, setFeeName] = useState('');
  const [feeType, setFeeType] = useState<'fixed' | 'percentage'>('fixed');
  const [feeAmount, setFeeAmount] = useState('20');
  const [feeActive, setFeeActive] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [locRes, feeRes] = await Promise.all([
        apiFetch<{items: ShopServiceLocation[]}>('/api/seller/locations'),
        apiFetch<{items: ShopFee[]}>('/api/seller/fees'),
      ]);
      setLocations(locRes.items);
      setFees(feeRes.items);
    } catch (err: any) {
      addToast(err?.message || 'Could not load service locations.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const resetLocForm = () => {
    setEditingLocId(null);
    setCountry('Bangladesh');
    setRegionCity('');
    setAreaCode('');
    setShippingFee('80');
    setMinOrder('300');
    setFreeShippingMin('');
    setEta('1-3 business days');
    setLocActive(true);
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      country,
      region_city: regionCity,
      area_code: areaCode,
      shipping_fee: Number(shippingFee) || 0,
      min_order_amount: Number(minOrder) || 0,
      free_shipping_min: freeShippingMin.trim() ? Number(freeShippingMin) : null,
      estimated_delivery: eta || '1-3 business days',
      is_active: locActive,
    };
    try {
      if (editingLocId) {
        await apiFetch(`/api/seller/locations/${editingLocId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        addToast('Service location updated.');
      } else {
        await apiFetch('/api/seller/locations', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast('Service location added.');
      }
      resetLocForm();
      loadAll();
    } catch (err: any) {
      addToast(err?.message || 'Save failed.', 'error');
    }
  };

  const handleDeleteLocation = async (id: number) => {
    try {
      await apiFetch(`/api/seller/locations/${id}`, {method: 'DELETE'});
      addToast('Service location removed.');
      loadAll();
    } catch (err: any) {
      addToast(err?.message || 'Delete failed.', 'error');
    }
  };

  const resetFeeForm = () => {
    setEditingFeeId(null);
    setFeeName('');
    setFeeType('fixed');
    setFeeAmount('20');
    setFeeActive(true);
  };

  const handleSaveFee = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name: feeName,
      fee_type: feeType,
      amount: Number(feeAmount) || 0,
      is_active: feeActive,
    };
    try {
      if (editingFeeId) {
        await apiFetch(`/api/seller/fees/${editingFeeId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        addToast('Shop fee updated.');
      } else {
        await apiFetch('/api/seller/fees', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast('Shop fee added.');
      }
      resetFeeForm();
      loadAll();
    } catch (err: any) {
      addToast(err?.message || 'Could not save fee.', 'error');
    }
  };

  const handleDeleteFee = async (id: number) => {
    try {
      await apiFetch(`/api/seller/fees/${id}`, {method: 'DELETE'});
      addToast('Fee removed.');
      loadAll();
    } catch (err: any) {
      addToast(err?.message || 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-heading">
          Service Locations &amp; Shop Fees
        </h1>
        <p className="text-sm text-muted">
          Define every country, city, or region your shop delivers to, shipping fees, and transparent order handling or service fees.
        </p>
      </div>

      {/* SERVICE LOCATIONS */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-primary" />
              <h2 className="font-display text-base font-semibold text-heading">
                Active Delivery &amp; Service Areas
              </h2>
            </div>
            <span className="font-mono text-xs text-muted tabular-nums">
              {locations.length} configured
            </span>
          </div>
          {loading ? (
            <div className="p-8 text-center text-sm text-muted">Loading locations...</div>
          ) : locations.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <MapPin className="w-6 h-6 text-amber-600 mx-auto" />
              <p className="text-sm font-medium text-heading">
                No service locations yet
              </p>
              <p className="text-xs text-muted max-w-sm mx-auto">
                Add at least one delivery country &amp; region using the form so customers can select your shop at checkout.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface border-b border-border text-muted">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Location</th>
                    <th className="px-4 py-3 text-right font-medium">Shipping</th>
                    <th className="px-4 py-3 text-right font-medium">Min Order</th>
                    <th className="px-4 py-3 text-right font-medium">Free Above</th>
                    <th className="px-4 py-3 text-left font-medium">Status</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {locations.map((loc) => (
                    <tr key={loc.id} className="hover:bg-surface/60">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-heading">
                          {loc.region_city}, {loc.country}
                        </p>
                        <p className="text-[11px] text-muted">
                          {loc.area_code ? `${loc.area_code} · ` : ''}
                          ETA: {loc.estimated_delivery}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-heading">
                        {formatMoney(loc.shipping_fee, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-muted">
                        {formatMoney(loc.min_order_amount, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-muted">
                        {loc.free_shipping_min
                          ? formatMoney(loc.free_shipping_min, settings)
                          : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            loc.is_active ? 'text-primary font-semibold' : 'text-muted'
                          }
                        >
                          {loc.is_active ? 'Active' : 'Paused'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLocId(loc.id);
                            setCountry(loc.country);
                            setRegionCity(loc.region_city);
                            setAreaCode(loc.area_code || '');
                            setShippingFee(String(loc.shipping_fee));
                            setMinOrder(String(loc.min_order_amount));
                            setFreeShippingMin(
                              loc.free_shipping_min !== null
                                ? String(loc.free_shipping_min)
                                : ''
                            );
                            setEta(loc.estimated_delivery || '1-3 business days');
                            setLocActive(loc.is_active === 1);
                          }}
                          className="text-primary font-medium hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLocation(loc.id)}
                          aria-label={`Delete ${loc.region_city}`}
                          className="text-muted hover:text-rose-600 cursor-pointer align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <form
          onSubmit={handleSaveLocation}
          className="xl:col-span-5 bg-bg border border-border rounded-[var(--ab-radius-card)] p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-heading flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-primary" />
              {editingLocId ? 'Edit Service Location' : 'Add Service Location'}
            </h2>
            {editingLocId && (
              <button
                type="button"
                onClick={resetLocForm}
                className="text-xs text-muted hover:underline cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Country *
              </label>
              <input
                required
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Bangladesh"
                className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                City / Region / Zone *
              </label>
              <input
                required
                value={regionCity}
                onChange={(e) => setRegionCity(e.target.value)}
                placeholder="Dhaka North / Worldwide"
                className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Area Code
              </label>
              <input
                value={areaCode}
                onChange={(e) => setAreaCode(e.target.value)}
                placeholder="DHK-N"
                className="w-full h-9 px-3 text-sm font-mono uppercase border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Shipping Fee *
              </label>
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={shippingFee}
                onChange={(e) => setShippingFee(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Min Order Amount
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={minOrder}
                onChange={(e) => setMinOrder(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Free Shipping Above
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={freeShippingMin}
                onChange={(e) => setFreeShippingMin(e.target.value)}
                placeholder="Optional"
                className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Estimated Delivery Time
            </label>
            <input
              value={eta}
              onChange={(e) => setEta(e.target.value)}
              placeholder="Same day · 2-4 hours / 3-5 days"
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
            <input
              type="checkbox"
              checked={locActive}
              onChange={(e) => setLocActive(e.target.checked)}
              className="accent-primary"
            />
            <span>Available at customer checkout</span>
          </label>

          <button
            type="submit"
            className="w-full h-9 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
          >
            {editingLocId ? 'Update Location' : 'Save Service Location'}
          </button>
        </form>
      </div>

      {/* CUSTOM SHOP FEES */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-primary" />
              <div>
                <h2 className="font-display text-base font-semibold text-heading">
                  Custom Shop Service &amp; Packaging Fees
                </h2>
                <p className="text-xs text-muted">
                  Added automatically during checkout alongside your Shop Settings handling fee.
                </p>
              </div>
            </div>
            <span className="font-mono text-xs text-muted tabular-nums">
              {fees.length} rules
            </span>
          </div>
          {fees.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted">
              No extra shop fees configured. Only item prices and shipping rates apply unless you add a fee rule.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface border-b border-border text-muted">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Fee Name</th>
                    <th className="px-4 py-3 text-left font-medium">Type</th>
                    <th className="px-4 py-3 text-right font-medium">Amount</th>
                    <th className="px-4 py-3 text-left font-medium">Status</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {fees.map((f) => (
                    <tr key={f.id} className="hover:bg-surface/60">
                      <td className="px-4 py-3 font-medium text-heading">{f.name}</td>
                      <td className="px-4 py-3 text-muted capitalize">{f.fee_type}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-heading">
                        {f.fee_type === 'percentage'
                          ? `${f.amount}%`
                          : formatMoney(f.amount, settings)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            f.is_active ? 'text-primary font-semibold' : 'text-muted'
                          }
                        >
                          {f.is_active ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFeeId(f.id);
                            setFeeName(f.name);
                            setFeeType(f.fee_type);
                            setFeeAmount(String(f.amount));
                            setFeeActive(f.is_active === 1);
                          }}
                          className="text-primary font-medium hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteFee(f.id)}
                          aria-label={`Delete ${f.name}`}
                          className="text-muted hover:text-rose-600 cursor-pointer align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <form
          onSubmit={handleSaveFee}
          className="xl:col-span-5 bg-bg border border-border rounded-[var(--ab-radius-card)] p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-heading flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-primary" />
              {editingFeeId ? 'Edit Custom Fee' : 'Add Custom Shop Fee'}
            </h2>
            {editingFeeId && (
              <button
                type="button"
                onClick={resetFeeForm}
                className="text-xs text-muted hover:underline cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Fee Label *
            </label>
            <input
              required
              value={feeName}
              onChange={(e) => setFeeName(e.target.value)}
              placeholder="e.g. Cold-Chain Packaging Fee"
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Calculation Type
              </label>
              <Select
                value={feeType}
                onChange={(e) =>
                  setFeeType(e.target.value as 'fixed' | 'percentage')
                }
                className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              >
                <option value="fixed">Fixed Flat Amount</option>
                <option value="percentage">Percentage of Subtotal (%)</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                {feeType === 'percentage' ? 'Percentage (%)' : 'Amount'} *
              </label>
              <input
                required
                type="number"
                min="0"
                max={feeType === 'percentage' ? 100 : 50000}
                step="0.01"
                value={feeAmount}
                onChange={(e) => setFeeAmount(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
            <input
              type="checkbox"
              checked={feeActive}
              onChange={(e) => setFeeActive(e.target.checked)}
              className="accent-primary"
            />
            <span>Apply this fee to checkout totals</span>
          </label>
          <button
            type="submit"
            className="w-full h-9 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
          >
            {editingFeeId ? 'Update Fee' : 'Add Fee Rule'}
          </button>
        </form>
      </div>
    </div>
  );
}
