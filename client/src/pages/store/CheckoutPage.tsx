import {Banknote, CheckCircle2, Clock, Store, Tag, Truck} from 'lucide-react';
import React, {useEffect, useMemo, useState} from 'react';
import {Link, useNavigate} from 'react-router-dom';
import {useAuth} from '../../context/AuthContext';
import {useCart} from '../../context/CartContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney, getEffectivePrice} from '../../lib/format';
import {isValidMarketplacePhone, normalizeMarketplacePhone} from '../../lib/phone';
import type {Address, CartItem, Shop} from '../../types';
import {Select} from '../../components/common/Select';

interface CalculatedShopPreview {
  shopId: number;
  shopName: string;
  shopSlug: string;
  isOfficial: boolean;
  location: {
    id: number | null;
    name: string;
    shippingFee: number;
    estimatedDelivery: string;
  };
  subtotal: number;
  discountAmount: number;
  serviceFee: number;
  serviceFeeBreakdown: Array<{label: string; amount: number}>;
  taxAmount: number;
  deliveryCharge: number;
  totalAmount: number;
}

interface ServerPreview {
  groups: CalculatedShopPreview[];
  subtotal: number;
  discountAmount: number;
  couponCode: string;
  serviceFee: number;
  taxAmount: number;
  deliveryCharge: number;
  totalAmount: number;
}

export function CheckoutPage() {
  const {items, subtotal, clearCart} = useCart();
  const {user} = useAuth();
  const {deliveryZones, deliverySlots, settings, addToast, lang, t} = useStore();
  const navigate = useNavigate();

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<number | ''>('');

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [zoneId, setZoneId] = useState<number | ''>('');
  const [shopMeta, setShopMeta] = useState<Shop[]>([]);
  const [shopLocations, setShopLocations] = useState<Record<string, number>>({});
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryTimeSlot, setDeliveryTimeSlot] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash_on_delivery' | 'bank_transfer'>('cash_on_delivery');

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [couponError, setCouponError] = useState('');

  const [preview, setPreview] = useState<ServerPreview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const slotsEnabled =
    settings.delivery_slots_enabled === 'true' && deliverySlots.length > 0;

  // Group cart items by shopId cleanly
  const cartByShop = useMemo(() => {
    const map = new Map<
      number,
      {shopId: number; shopName: string; shopSlug: string; items: CartItem[]}
    >();
    for (const item of items) {
      const sid = item.shopId || 1;
      let group = map.get(sid);
      if (!group) {
        group = {
          shopId: sid,
          shopName: item.shopName || 'Al Bazar Official',
          shopSlug: item.shopSlug || 'al-bazar-official',
          items: [],
        };
        map.set(sid, group);
      }
      group.items.push(item);
    }
    return Array.from(map.values());
  }, [items]);

  const shopIdsKey = useMemo(
    () => cartByShop.map((g) => g.shopId).sort().join(','),
    [cartByShop]
  );

  useEffect(() => {
    if (!zoneId && deliveryZones.length > 0) {
      setZoneId(deliveryZones[0].id);
    }
  }, [deliveryZones, zoneId]);

  useEffect(() => {
    if (settings.cod_enabled === 'false' && settings.bank_transfer_enabled === 'true' && user) {
      setPaymentMethod('bank_transfer');
    } else if (settings.cod_enabled !== 'false' && paymentMethod === 'bank_transfer' && !user) {
      setPaymentMethod('cash_on_delivery');
    }
  }, [settings.cod_enabled, settings.bank_transfer_enabled, user, paymentMethod]);

  useEffect(() => {
    if (!shopIdsKey) {
      setShopMeta([]);
      return;
    }
    let cancelled = false;
    apiFetch<{shops: Shop[]}>(`/api/store/shop-locations?shopIds=${shopIdsKey}`)
      .then((res) => {
        if (cancelled) return;
        setShopMeta(res.shops);
        setShopLocations((prev) => {
          const next = {...prev};
          for (const s of res.shops) {
            const key = String(s.id);
            const activeLocs = s.locations || [];
            if (
              activeLocs.length > 0 &&
              (!next[key] || !activeLocs.some((l) => l.id === next[key]))
            ) {
              next[key] = activeLocs[0].id;
            }
          }
          return next;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [shopIdsKey]);

  useEffect(() => {
    if (!user) return;
    setCustomerName((prev) => prev || user.name || '');
    setCustomerPhone((prev) => prev || user.phone || '');
    setCustomerEmail((prev) => prev || user.email || '');

    apiFetch<{addresses: Address[]}>('/api/account/profile')
      .then((res) => {
        setAddresses(res.addresses);
        const def =
          res.addresses.find((a) => a.is_default === 1) || res.addresses[0];
        if (def) {
          setSelectedAddressId(def.id);
          setCustomerName(def.recipient_name);
          setCustomerPhone(def.phone);
          setDeliveryAddress(def.full_address);
          if (def.zone_id) setZoneId(def.zone_id);
        }
      })
      .catch(() => {});
  }, [user]);

  const handleSelectAddress = (addrId: number) => {
    setSelectedAddressId(addrId);
    const addr = addresses.find((a) => a.id === addrId);
    if (!addr) return;
    setCustomerName(addr.recipient_name);
    setCustomerPhone(addr.phone);
    setDeliveryAddress(addr.full_address);
    if (addr.zone_id) setZoneId(addr.zone_id);
  };

  useEffect(() => {
    if (items.length === 0) {
      setPreview(null);
      return;
    }
    // Wait until either shopLocations for shops with locations are populated or zoneId exists
    const allNeededSelected = cartByShop.every((g) => {
      const meta = shopMeta.find((s) => s.id === g.shopId);
      if (meta && meta.locations && meta.locations.length > 0) {
        return Boolean(shopLocations[String(g.shopId)]);
      }
      return Boolean(zoneId);
    });
    if (!allNeededSelected) return;

    let cancelled = false;
    setPreviewError('');

    apiFetch<ServerPreview>('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({
        items: items.map((i) => ({productId: i.productId, quantity: i.quantity})),
        zoneId: zoneId ? Number(zoneId) : undefined,
        shopLocations,
        couponCode: appliedCoupon || undefined,
      }),
    })
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(err?.message || 'Unable to calculate order total.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [items, cartByShop, shopMeta, shopLocations, zoneId, appliedCoupon]);

  const handleApplyCoupon = async () => {
    setCouponError('');
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    try {
      await apiFetch('/api/store/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({code, subtotal}),
      });
      setAppliedCoupon(code);
      addToast(`Coupon ${code} applied.`);
    } catch (err: any) {
      setCouponError(err?.message || 'Invalid coupon.');
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidMarketplacePhone(customerPhone)) {
      addToast(
        'Please enter a valid mobile or telephone number (e.g. 01712345678 or +447911123456).',
        'error'
      );
      return;
    }
    const normalizedPhone =
      normalizeMarketplacePhone(customerPhone) || customerPhone.trim();

    setSubmitting(true);
    try {
      const res = await apiFetch<{order: any; orders?: any[]; batchNumber?: string}>(
        '/api/orders',
        {
          method: 'POST',
          headers: {'Idempotency-Key': idempotencyKey},
          body: JSON.stringify({
            items: items.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
            })),
            zoneId: zoneId ? Number(zoneId) : undefined,
            shopLocations,
            customerName,
            customerPhone: normalizedPhone,
            customerEmail,
            deliveryAddress,
            deliveryTimeSlot: slotsEnabled ? deliveryTimeSlot : '',
            orderNote,
            paymentMethod,
            couponCode: appliedCoupon || undefined,
          }),
        }
      );
      await clearCart();
      setIdempotencyKey(crypto.randomUUID());
      navigate(`/order-confirmation/${res.order.orderNumber}`, {
        state: {
          order: res.order,
          orders: res.orders || [res.order],
          batchNumber: res.batchNumber || '',
        },
      });
    } catch (err: any) {
      addToast(err?.message || 'Could not place order.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-heading">
          {t('emptyCart')}
        </h1>
        <p className="text-sm text-muted">{t('emptyCartHint')}</p>
        <Link
          to="/shop"
          className="inline-block px-5 py-2.5 rounded-btn bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover"
        >
          {t('browseProducts')}
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <div className="mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-heading">
            {t('checkout')}
          </h1>
          <p className="text-sm text-muted mt-1">
            {user
              ? `Signed in as ${user.name}`
              : 'Guest checkout enabled — no account required'}
            {cartByShop.length > 1 && ` · ${cartByShop.length} shops in this order`}
          </p>
        </div>
        {!user && (
          <Link
            to="/login?redirect=/checkout"
            className="text-sm font-medium text-primary hover:underline"
          >
            Have an account? Sign in for saved addresses →
          </Link>
        )}
      </div>

      <form
        onSubmit={handlePlaceOrder}
        className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
      >
        <div className="lg:col-span-7 space-y-6">
          {user && addresses.length > 0 && (
            <div className="rounded-card border border-border p-5 space-y-3 bg-surface">
              <label
                htmlFor="saved-address-select"
                className="block text-sm font-semibold text-heading"
              >
                Use a saved address
              </label>
              <Select
                id="saved-address-select"
                value={selectedAddressId}
                onChange={(e) => handleSelectAddress(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none"
              >
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} — {a.full_address} ({a.zone_name || 'Area'})
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="theme-card p-6 space-y-5">
            <h2 className="font-display text-lg font-semibold text-heading">
              Recipient & Delivery Address
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="co-name"
                  className="block text-xs font-medium text-text mb-1.5"
                >
                  Full Name *
                </label>
                <input
                  id="co-name"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nusrat Jahan"
                  className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="co-phone"
                  className="block text-xs font-medium text-text mb-1.5"
                >
                  Contact Phone Number *
                </label>
                <input
                  id="co-phone"
                  required
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="01XXXXXXXXX or +44..."
                  className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none"
                />
                <p className="text-[11px] text-muted mt-1">
                  Accepts Bangladesh (01XXXXXXXXX) or international phone numbers
                </p>
              </div>
            </div>

            <div className={slotsEnabled ? 'grid grid-cols-1 sm:grid-cols-2 gap-4' : ''}>
              <div>
                <label
                  htmlFor="co-email"
                  className="block text-xs font-medium text-text mb-1.5"
                >
                  Email Address (optional)
                </label>
                <input
                  id="co-email"
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none"
                />
              </div>

              {slotsEnabled && (
                <div>
                  <label
                    htmlFor="co-slot"
                    className="flex items-center gap-1.5 text-xs font-medium text-text mb-1.5"
                  >
                    <Clock className="w-3.5 h-3.5 text-primary" />
                    <span>{t('deliverySlot')}</span>
                  </label>
                  <Select
                    id="co-slot"
                    value={deliveryTimeSlot}
                    onChange={(e) => setDeliveryTimeSlot(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none"
                  >
                    <option value="">{t('anyTimeSlot')}</option>
                    {deliverySlots.map((slot) => (
                      <option key={slot.id} value={slot.label}>
                        {slot.label}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="co-address"
                className="block text-xs font-medium text-text mb-1.5"
              >
                Full Street / House / City / Postal Address *
              </label>
              <textarea
                id="co-address"
                required
                rows={3}
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="House 14, Road 6, Floor 3, City & Postal Code"
                className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="co-note"
                className="block text-xs font-medium text-text mb-1.5"
              >
                Delivery Instructions (optional)
              </label>
              <input
                id="co-note"
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="Call upon arrival at gate, packaging preferences..."
                className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          {/* Per-Shop Service Locations & Shipping Selection */}
          <div className="theme-card p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-heading flex items-center gap-2">
              <Truck className="w-4 h-4 text-primary" />
              <span>Service Location per Shop</span>
            </h2>
            <p className="text-xs text-muted">
              Each shop sets its own service areas, shipping rates, and handling fees.
            </p>

            <div className="space-y-4 divide-y divide-border">
              {cartByShop.map((group) => {
                const meta = shopMeta.find((s) => s.id === group.shopId);
                const activeLocs = meta?.locations || [];
                const selectedLocId = shopLocations[String(group.shopId)] || '';

                return (
                  <div key={group.shopId} className="pt-4 first:pt-0 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-heading inline-flex items-center gap-1.5">
                        <Store className="w-3.5 h-3.5 text-primary" />
                        {meta?.name || group.shopName}
                      </span>
                      <span className="text-xs text-muted">
                        {group.items.length} item(s)
                      </span>
                    </div>

                    {activeLocs.length > 0 ? (
                      <Select
                        required
                        aria-label={`Select service location for ${group.shopName}`}
                        value={selectedLocId}
                        onChange={(e) =>
                          setShopLocations((prev) => ({
                            ...prev,
                            [String(group.shopId)]: Number(e.target.value),
                          }))
                        }
                        className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none"
                      >
                        {activeLocs.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.country} · {loc.region_city} —{' '}
                            {formatMoney(loc.shipping_fee, settings, lang)} ({loc.estimated_delivery})
                            {loc.free_shipping_min
                              ? ` · Free above ${formatMoney(loc.free_shipping_min, settings, lang)}`
                              : ''}
                          </option>
                        ))}
                      </Select>
                    ) : meta?.is_official === 1 ? (
                      <Select
                        required
                        aria-label={`Select delivery zone for ${group.shopName}`}
                        value={zoneId}
                        onChange={(e) => setZoneId(Number(e.target.value))}
                        className="w-full px-3.5 py-2.5 text-sm border border-border rounded-input bg-bg text-heading focus:border-primary focus:outline-none"
                      >
                        {deliveryZones.map((z) => (
                          <option key={z.id} value={z.id}>
                            {z.name} — {formatMoney(z.delivery_charge, settings, lang)}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <p className="text-xs text-rose-600">
                        This shop has not enabled any delivery locations yet.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <section className="rounded-card border border-border p-5 space-y-3">
            <h3 className="text-sm font-semibold text-heading">Payment method</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {settings.cod_enabled !== 'false' && <label className={`flex items-center gap-2 rounded-lg border p-3 text-xs cursor-pointer ${paymentMethod === 'cash_on_delivery' ? 'border-primary bg-primary-soft' : 'border-border'}`}>
                <input type="radio" name="paymentMethod" checked={paymentMethod === 'cash_on_delivery'} onChange={() => setPaymentMethod('cash_on_delivery')} className="accent-primary" />
                <span><strong className="block text-heading">Cash on Delivery</strong><span className="text-muted">Pay when your order arrives.</span></span>
              </label>}
              {settings.bank_transfer_enabled === 'true' && user && <label className={`flex items-center gap-2 rounded-lg border p-3 text-xs cursor-pointer ${paymentMethod === 'bank_transfer' ? 'border-primary bg-primary-soft' : 'border-border'}`}>
                <input type="radio" name="paymentMethod" checked={paymentMethod === 'bank_transfer'} onChange={() => setPaymentMethod('bank_transfer')} className="accent-primary" />
                <span><strong className="block text-heading">Bank Transfer</strong><span className="text-muted">Submit the transfer reference after checkout.</span></span>
              </label>}
            </div>
            {paymentMethod === 'cash_on_delivery' ? <div className="flex items-start gap-3 text-xs text-muted"><Banknote className="w-5 h-5 text-primary shrink-0"/><p>Pay in cash ({settings.currency_code || 'BDT'}) upon delivery. All totals and charges are verified by the server before confirmation.</p></div> : <div className="rounded-lg bg-surface p-3 text-xs text-muted whitespace-pre-wrap">{settings.bank_transfer_instructions || 'Bank transfer instructions will be shown by the store. Place the order to receive your payment reference instructions.'}</div>}
            {settings.cod_enabled === 'false' && settings.bank_transfer_enabled !== 'true' && <p className="text-xs text-rose-600">No payment method is currently available. Please contact customer support.</p>}
            {paymentMethod === 'bank_transfer' && !user && <p className="text-xs text-rose-600">Sign in is required for bank transfer.</p>}
          </section>
        </div>

        <aside className="lg:col-span-5 lg:sticky lg:top-24 theme-card p-6 space-y-5">
          <h2 className="font-display text-lg font-semibold text-heading">
            Order Summary
          </h2>

          <div className="divide-y divide-border max-h-64 overflow-y-auto pr-1">
            {items.map((item) => {
              const price = getEffectivePrice(item.price, item.discountPrice);
              return (
                <div
                  key={item.productId}
                  className="py-2.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-heading truncate">{item.name}</p>
                    <p className="text-xs text-muted tabular-nums">
                      {item.shopName || 'Al Bazar'} · {item.quantity} ×{' '}
                      {formatMoney(price, settings, lang)} ({item.unit})
                    </p>
                  </div>
                  <span className="font-mono font-medium tabular-nums text-heading shrink-0">
                    {formatMoney(price * item.quantity, settings, lang)}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-border space-y-2">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  placeholder="Promo code (e.g. FRESH10)"
                  aria-label="Coupon code"
                  className="w-full pl-8 pr-3 py-2 text-sm border border-border rounded-input bg-bg text-heading uppercase focus:border-primary focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={handleApplyCoupon}
                className="px-4 py-2 text-xs font-semibold rounded-btn border border-border text-heading hover:bg-surface cursor-pointer shrink-0"
              >
                Apply
              </button>
            </div>
            {couponError && <p className="text-xs text-rose-600">{couponError}</p>}
            {appliedCoupon && (
              <div className="flex items-center justify-between text-xs text-primary">
                <span className="inline-flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Coupon {appliedCoupon} applied
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCoupon('');
                    setCouponInput('');
                  }}
                  className="underline cursor-pointer"
                >
                  Remove
                </button>
              </div>
            )}
          </div>

          {previewError && (
            <div className="p-3 rounded-btn bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {previewError}
            </div>
          )}

          {preview && preview.groups.length > 1 && (
            <div className="pt-2 border-t border-border space-y-2 text-xs">
              <p className="font-semibold text-heading">Per-Shop Breakdown</p>
              {preview.groups.map((g) => (
                <div
                  key={g.shopId}
                  className="flex items-center justify-between text-muted"
                >
                  <span className="truncate pr-2">
                    {g.shopName} ({g.location.name})
                  </span>
                  <span className="font-mono tabular-nums text-heading shrink-0">
                    {formatMoney(g.totalAmount, settings, lang)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-border space-y-2 text-sm">
            <div className="flex justify-between text-muted">
              <span>{t('subtotal')}</span>
              <span className="font-mono tabular-nums">
                {formatMoney(preview ? preview.subtotal : subtotal, settings, lang)}
              </span>
            </div>
            {preview && preview.discountAmount > 0 && (
              <div className="flex justify-between text-primary">
                <span>
                  {t('discount')} ({preview.couponCode})
                </span>
                <span className="font-mono tabular-nums">
                  −{formatMoney(preview.discountAmount, settings, lang)}
                </span>
              </div>
            )}
            {preview && preview.serviceFee > 0 && (
              <div className="flex justify-between text-muted">
                <span>{t('serviceFees')}</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(preview.serviceFee, settings, lang)}
                </span>
              </div>
            )}
            {preview && preview.taxAmount > 0 && (
              <div className="flex justify-between text-muted">
                <span>Tax / VAT</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(preview.taxAmount, settings, lang)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-muted" />
                {t('deliveryCharge')}
              </span>
              <span className="font-mono tabular-nums">
                {preview
                  ? preview.deliveryCharge === 0
                    ? t('freeDelivery')
                    : formatMoney(preview.deliveryCharge, settings, lang)
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between items-baseline pt-3 border-t border-border text-base font-bold text-heading">
              <span>{t('totalPayable')}</span>
              <span className="font-mono text-lg tabular-nums">
                {preview
                  ? formatMoney(preview.totalAmount, settings, lang)
                  : formatMoney(subtotal, settings, lang)}
              </span>
            </div>
          </div>

          <button
            type="submit"
            disabled={
              submitting ||
              Boolean(previewError) ||
              settings.accepting_orders === 'false' ||
              (paymentMethod === 'cash_on_delivery' && settings.cod_enabled === 'false') ||
              (paymentMethod === 'bank_transfer' && (settings.bank_transfer_enabled !== 'true' || !user)) ||
              (!user && settings.guest_checkout_enabled === 'false')
            }
            className="w-full py-3.5 rounded-btn bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover disabled:bg-surface-alt disabled:text-muted transition-colors cursor-pointer"
          >
            {submitting
              ? 'Confirming Order...'
              : settings.accepting_orders === 'false'
              ? 'Store Temporarily Closed'
              : ((paymentMethod === 'cash_on_delivery' && settings.cod_enabled === 'false') || (paymentMethod === 'bank_transfer' && settings.bank_transfer_enabled !== 'true'))
              ? 'Payment Unavailable'
              : (!user && settings.guest_checkout_enabled === 'false')
              ? 'Sign In Required'
              : paymentMethod === 'bank_transfer' ? 'Place Order — Bank Transfer' : t('placeOrderCod')}
          </button>
        </aside>
      </form>
    </div>
  );
}
