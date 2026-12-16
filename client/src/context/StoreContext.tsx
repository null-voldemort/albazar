import React, {createContext, useCallback, useContext, useEffect, useState} from 'react';
import {
  translate,
  type StoreLanguage,
  type TranslationKey,
} from '../i18n/translations';
import {apiFetch} from '../lib/api';
import {
  applyThemeToDocument,
  DEFAULT_THEME_CONFIG,
  parseThemeConfig,
  type ThemeConfig,
} from '../lib/themes';
import type {
  Banner,
  Category,
  DeliveryTimeSlot,
  DeliveryZone,
  Shop,
  StoreSettings,
} from '../types';

export interface ToastItem {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

interface StoreContextValue {
  settings: StoreSettings;
  shops: Shop[];
  categories: Category[];
  deliveryZones: DeliveryZone[];
  deliverySlots: DeliveryTimeSlot[];
  banners: Banner[];
  smsConfigured: boolean;
  loading: boolean;
  refreshBootstrap: () => Promise<void>;
  themeConfig: ThemeConfig;
  previewTheme: (config: ThemeConfig) => void;
  lang: StoreLanguage;
  setLang: (lang: StoreLanguage) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  toasts: ToastItem[];
  addToast: (message: string, type?: ToastItem['type']) => void;
  removeToast: (id: number) => void;
}

const DEFAULT_SETTINGS: StoreSettings = {
  store_name: 'Al Bazar',
  store_tagline: 'Fresh Groceries & Daily Essentials',
  logo_url: '/logo.png',
  favicon_url: '/logo.png',
  contact_phone: '01XXXXXXXXX',
  contact_email: 'info@albazar.com.bd',
  contact_address: 'Your shop address here',
  currency_symbol: '৳',
  currency_code: 'BDT',
  currency_position: 'before',
  currency_show_decimals: 'false',
  tax_rate: '0',
  free_delivery_global_min: '1500',
  delivery_slots_enabled: 'true',
  opening_hours: 'Daily 8:00 AM – 10:00 PM',
  accepting_orders: 'true',
  platform_maintenance_enabled: 'false',
  platform_maintenance_message: 'The marketplace is temporarily in read-only maintenance mode. Please try again shortly.',
  customer_registration_enabled: 'true',
  closed_message: '',
  footer_text: '',
  seo_title: 'Al Bazar — Fresh Groceries & Daily Essentials',
  seo_description: '',
  announcement_text: '',
  announcement_enabled: 'false',
  seller_registration_enabled: 'true',
  cod_enabled: 'true',
  guest_checkout_enabled: 'true',
  stock_tracking_enabled: 'true',
  order_minimum_subtotal: '0',
  order_maximum_total: '1000000',
  max_distinct_items_per_order: '50',
  max_quantity_per_item: '99',
  theme_config: JSON.stringify(DEFAULT_THEME_CONFIG),
  terms_content: '',
  privacy_content: '',
};

const LANG_STORAGE_KEY = 'albazar_lang';

const StoreContext = createContext<StoreContextValue | null>(null);

export function StoreProvider({children}: {children: React.ReactNode}) {
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [shops, setShops] = useState<Shop[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [deliveryZones, setDeliveryZones] = useState<DeliveryZone[]>([]);
  const [deliverySlots, setDeliverySlots] = useState<DeliveryTimeSlot[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [smsConfigured, setSmsConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [themeConfig, setThemeConfig] = useState<ThemeConfig>(DEFAULT_THEME_CONFIG);
  const [lang, setLangState] = useState<StoreLanguage>(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      return saved === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const setLang = useCallback((next: StoreLanguage) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) =>
      translate(lang, key, vars),
    [lang]
  );

  const previewTheme = useCallback((cfg: ThemeConfig) => {
    setThemeConfig(cfg);
    applyThemeToDocument(cfg, false);
  }, []);

  const removeToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((tItem) => tItem.id !== id));
  }, []);

  const addToast = useCallback(
    (message: string, type: ToastItem['type'] = 'success') => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-3), {id, message, type}]);
      setTimeout(() => removeToast(id), 3800);
    },
    [removeToast]
  );

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch<{
        settings: StoreSettings;
        shops?: Shop[];
        categories: Category[];
        deliveryZones: DeliveryZone[];
        deliverySlots?: DeliveryTimeSlot[];
        banners: Banner[];
        smsConfigured?: boolean;
      }>('/api/store/bootstrap');

      const merged = {...DEFAULT_SETTINGS, ...data.settings};
      setSettings(merged);
      setShops(data.shops || []);
      setCategories(data.categories);
      setDeliveryZones(data.deliveryZones);
      setDeliverySlots(data.deliverySlots || []);
      setBanners(data.banners);
      setSmsConfigured(Boolean(data.smsConfigured));

      const parsedTheme = parseThemeConfig(merged.theme_config);
      setThemeConfig(parsedTheme);
      applyThemeToDocument(parsedTheme, true);

      if (merged.seo_title) {
        document.title = merged.seo_title;
      }
      if (merged.favicon_url) {
        let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
        if (!link) {
          link = document.createElement('link');
          link.rel = 'icon';
          document.head.appendChild(link);
        }
        link.href = merged.favicon_url;
      }
    } catch {
      applyThemeToDocument(DEFAULT_THEME_CONFIG, false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshBootstrap();
  }, [refreshBootstrap]);

  return (
    <StoreContext.Provider
      value={{
        settings,
        shops,
        categories,
        deliveryZones,
        deliverySlots,
        banners,
        smsConfigured,
        loading,
        refreshBootstrap,
        themeConfig,
        previewTheme,
        lang,
        setLang,
        t,
        toasts,
        addToast,
        removeToast,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
