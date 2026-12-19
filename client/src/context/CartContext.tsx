import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {apiFetch} from '../lib/api';
import {getEffectivePrice} from '../lib/format';
import type {CartItem, Product} from '../types';
import {useAuth} from './AuthContext';
import {useStore} from './StoreContext';

const GUEST_CART_KEY = 'albazar_guest_cart_v1';

interface CartContextValue {
  items: CartItem[];
  isOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  addItem: (product: Product, quantity?: number) => Promise<void>;
  updateQuantity: (productId: number, quantity: number) => Promise<void>;
  removeItem: (productId: number) => Promise<void>;
  clearCart: () => Promise<void>;
  reloadCart: () => Promise<void>;
  itemCount: number;
  subtotal: number;
}

const CartContext = createContext<CartContextValue | null>(null);

function readGuestCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(GUEST_CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeGuestCart(items: CartItem[]) {
  try {
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function CartProvider({children}: {children: React.ReactNode}) {
  const {user, loading: authLoading} = useAuth();
  const {addToast, settings} = useStore();
  const [items, setItems] = useState<CartItem[]>(() => readGuestCart());
  const [isOpen, setIsOpen] = useState(false);
  const prevUserIdRef = useRef<number | null>(null);

  const reloadCart = useCallback(async () => {
    if (!user) {
      setItems(readGuestCart());
      return;
    }
    try {
      const data = await apiFetch<{items: CartItem[]}>('/api/cart');
      setItems(data.items);
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    if (authLoading) return;

    if (user && prevUserIdRef.current !== user.id) {
      prevUserIdRef.current = user.id;
      const guestItems = readGuestCart();
      if (guestItems.length > 0) {
        apiFetch<{items: CartItem[]}>('/api/cart/sync', {
          method: 'POST',
          body: JSON.stringify({
            items: guestItems.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
            })),
          }),
        })
          .then((res) => {
            setItems(res.items);
            localStorage.removeItem(GUEST_CART_KEY);
          })
          .catch(() => reloadCart());
      } else {
        reloadCart();
      }
    } else if (!user && prevUserIdRef.current !== null) {
      prevUserIdRef.current = null;
      setItems(readGuestCart());
    }
  }, [user, authLoading, reloadCart]);

  const addItem = useCallback(
    async (product: Product, quantity = 1) => {
      if (settings.platform_maintenance_enabled === 'true') {
        addToast('Cart updates are paused during marketplace maintenance.', 'error');
        return;
      }
      const stockTracking = settings.stock_tracking_enabled !== 'false';
      const maxOrderQuantity = Math.max(1, Math.min(999, Number(settings.max_quantity_per_item) || 99));
      if (stockTracking && product.stock_quantity <= 0) {
        addToast(`"${product.name}" is out of stock.`, 'error');
        return;
      }

      const existing = items.find((i) => i.productId === product.id);
      const targetQty = (existing?.quantity || 0) + quantity;
      if (targetQty > (stockTracking ? Math.min(product.stock_quantity, maxOrderQuantity) : maxOrderQuantity)) {
        addToast(
          `The maximum allowed quantity is ${stockTracking ? Math.min(product.stock_quantity, maxOrderQuantity) : maxOrderQuantity} for "${product.name}".`,
          'error'
        );
        return;
      }

      if (user) {
        try {
          const data = await apiFetch<{items: CartItem[]}>('/api/cart/items', {
            method: 'PUT',
            body: JSON.stringify({productId: product.id, quantity: targetQty}),
          });
          setItems(data.items);
          addToast(`Added ${product.name} to cart.`);
        } catch (err: any) {
          addToast(err?.message || 'Could not update cart.', 'error');
        }
        return;
      }

      const primaryImg =
        product.primary_image || product.images?.[0]?.image_url || '';
      const next: CartItem[] = existing
        ? items.map((i) =>
            i.productId === product.id ? {...i, quantity: targetQty} : i
          )
        : [
            ...items,
            {
              productId: product.id,
              shopId: product.shop_id,
              shopName: product.shop_name || 'Al Bazar Official',
              shopSlug: product.shop_slug || 'al-bazar-official',
              name: product.name,
              slug: product.slug,
              price: product.price,
              discountPrice: product.discount_price,
              extraFee: product.extra_fee || 0,
              unit: product.unit,
              stockQuantity: product.stock_quantity,
              imageUrl: primaryImg,
              quantity: targetQty,
            },
          ];
      setItems(next);
      writeGuestCart(next);
      addToast(`Added ${product.name} to cart.`);
    },
    [items, user, addToast, settings.stock_tracking_enabled, settings.max_quantity_per_item, settings.platform_maintenance_enabled]
  );

  const updateQuantity = useCallback(
    async (productId: number, quantity: number) => {
      if (settings.platform_maintenance_enabled === 'true') {
        addToast('Cart updates are paused during marketplace maintenance.', 'error');
        return;
      }
      const target = items.find((i) => i.productId === productId);
      if (!target) return;

      const stockTracking = settings.stock_tracking_enabled !== 'false';
      const maxOrderQuantity = Math.max(1, Math.min(999, Number(settings.max_quantity_per_item) || 99));
      const permittedQuantity = stockTracking ? Math.min(target.stockQuantity, maxOrderQuantity) : maxOrderQuantity;
      if (quantity > permittedQuantity) {
        addToast(`The maximum allowed quantity is ${permittedQuantity} for "${target.name}".`, 'error');
        return;
      }

      if (user) {
        try {
          const data = await apiFetch<{items: CartItem[]}>('/api/cart/items', {
            method: 'PUT',
            body: JSON.stringify({productId, quantity: Math.max(0, quantity)}),
          });
          setItems(data.items);
        } catch (err: any) {
          addToast(err?.message || 'Could not update quantity.', 'error');
        }
        return;
      }

      const next =
        quantity <= 0
          ? items.filter((i) => i.productId !== productId)
          : items.map((i) =>
              i.productId === productId ? {...i, quantity} : i
            );
      setItems(next);
      writeGuestCart(next);
    },
    [items, user, addToast, settings.stock_tracking_enabled, settings.max_quantity_per_item, settings.platform_maintenance_enabled]
  );

  const removeItem = useCallback(
    async (productId: number) => {
      if (settings.platform_maintenance_enabled === 'true') {
        addToast('Cart updates are paused during marketplace maintenance.', 'error');
        return;
      }
      if (user) {
        try {
          const data = await apiFetch<{items: CartItem[]}>(
            `/api/cart/items/${productId}`,
            {method: 'DELETE'}
          );
          setItems(data.items);
        } catch (err: any) {
          addToast(err?.message || 'Could not remove item.', 'error');
        }
        return;
      }
      const next = items.filter((i) => i.productId !== productId);
      setItems(next);
      writeGuestCart(next);
    },
    [items, user, addToast, settings.platform_maintenance_enabled]
  );

  const clearCart = useCallback(async () => {
    if (user) {
      await apiFetch('/api/cart', {method: 'DELETE'}).catch(() => {});
    }
    setItems([]);
    localStorage.removeItem(GUEST_CART_KEY);
  }, [user]);

  const itemCount = useMemo(
    () => items.reduce((sum, i) => sum + i.quantity, 0),
    [items]
  );

  const subtotal = useMemo(
    () =>
      items.reduce(
        (sum, i) => sum + getEffectivePrice(i.price, i.discountPrice) * i.quantity,
        0
      ),
    [items]
  );

  return (
    <CartContext.Provider
      value={{
        items,
        isOpen,
        openCart: () => setIsOpen(true),
        closeCart: () => setIsOpen(false),
        addItem,
        updateQuantity,
        removeItem,
        clearCart,
        reloadCart,
        itemCount,
        subtotal,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
