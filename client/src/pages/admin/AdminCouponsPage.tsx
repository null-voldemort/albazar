import {Plus, Trash2} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney, formatShortDate} from '../../lib/format';
import {Select} from '../../components/common/Select';
import {DateField} from '../../components/common/DateField';

interface CouponRow {
  id: number;
  code: string;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  min_order_amount: number;
  max_discount: number | null;
  usage_limit: number | null;
  used_count: number;
  expires_at: string | null;
  is_active: number;
}

export function AdminCouponsPage() {
  const {settings, addToast} = useStore();
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);

  const [code, setCode] = useState('');
  const [type, setType] = useState<'percentage' | 'fixed'>('percentage');
  const [value, setValue] = useState('10');
  const [minOrder, setMinOrder] = useState('500');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [isActive, setIsActive] = useState(true);

  const load = async () => {
    const res = await apiFetch<{items: CouponRow[]}>('/api/admin/coupons');
    setCoupons(res.items);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const reset = () => {
    setEditingId(null);
    setCode('');
    setType('percentage');
    setValue('10');
    setMinOrder('500');
    setMaxDiscount('');
    setUsageLimit('');
    setExpiresAt('');
    setIsActive(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      code: code.toUpperCase(),
      discount_type: type,
      discount_value: Number(value),
      min_order_amount: Number(minOrder) || 0,
      max_discount: maxDiscount ? Number(maxDiscount) : null,
      usage_limit: usageLimit ? Number(usageLimit) : null,
      expires_at: expiresAt || null,
      is_active: isActive,
    };
    try {
      if (editingId) {
        await apiFetch(`/api/admin/coupons/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        addToast('Coupon updated.');
      } else {
        await apiFetch('/api/admin/coupons', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast('Coupon created.');
      }
      reset();
      load();
    } catch (err: any) {
      addToast(err?.message || 'Save failed.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    await apiFetch(`/api/admin/coupons/${id}`, {method: 'DELETE'});
    addToast('Coupon deleted.');
    load();
  };

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-heading">
        Coupons & Promo Codes
      </h1>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 theme-card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-surface border-b border-border text-xs text-muted">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Code</th>
                <th className="px-4 py-3 text-left font-medium">Discount</th>
                <th className="px-4 py-3 text-right font-medium">Min Order</th>
                <th className="px-4 py-3 text-right font-medium">Usage</th>
                <th className="px-4 py-3 text-left font-medium">Expiry</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {coupons.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-mono font-bold text-heading">
                    {c.code}
                    {!c.is_active && (
                      <span className="ml-1.5 text-[11px] font-sans font-normal text-muted">
                        · Inactive
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {c.discount_type === 'percentage'
                      ? `${c.discount_value}%`
                      : formatMoney(c.discount_value, settings)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                    {formatMoney(c.min_order_amount, settings)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                    {c.used_count}/{c.usage_limit ?? '∞'}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">
                    {c.expires_at ? formatShortDate(c.expires_at) : 'Never'}
                  </td>
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(c.id);
                        setCode(c.code);
                        setType(c.discount_type);
                        setValue(String(c.discount_value));
                        setMinOrder(String(c.min_order_amount));
                        setMaxDiscount(c.max_discount !== null ? String(c.max_discount) : '');
                        setUsageLimit(c.usage_limit !== null ? String(c.usage_limit) : '');
                        setExpiresAt(c.expires_at ? c.expires_at.slice(0, 10) : '');
                        setIsActive(c.is_active === 1);
                      }}
                      className="text-xs font-medium text-primary hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(c.id)}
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

        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 theme-card p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-heading flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-primary" />
              {editingId ? 'Edit Coupon' : 'New Coupon'}
            </h2>
            {editingId && (
              <button type="button" onClick={reset} className="text-xs text-muted cursor-pointer">
                Cancel
              </button>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Code *
            </label>
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="BAZAR100"
              className="w-full px-3 py-2 text-sm font-mono uppercase border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Discount Type
              </label>
              <Select
                value={type}
                onChange={(e) => setType(e.target.value as 'percentage' | 'fixed')}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              >
                <option value="percentage">Percentage (%)</option>
                <option value="fixed">Fixed Amount (BDT)</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Value *
              </label>
              <input
                required
                type="number"
                step="1"
                min="1"
                value={value}
                onChange={(e) => setValue(e.target.value)}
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
                Max Discount Cap
              </label>
              <input
                type="number"
                step="1"
                min="0"
                placeholder="Optional (e.g. 250)"
                value={maxDiscount}
                onChange={(e) => setMaxDiscount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Usage Limit
              </label>
              <input
                type="number"
                min="1"
                placeholder="Unlimited"
                value={usageLimit}
                onChange={(e) => setUsageLimit(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Expiry Date
              </label>
              <DateField
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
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
            <span>Active coupon</span>
          </label>
          <button
            type="submit"
            className="w-full py-2.5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
          >
            {editingId ? 'Update Coupon' : 'Create Coupon'}
          </button>
        </form>
      </div>
    </div>
  );
}
