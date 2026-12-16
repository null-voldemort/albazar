import {toBanglaDigits, type StoreLanguage} from '../i18n/translations';
import type {OrderStatus, StoreSettings} from '../types';

export function formatMoney(
  amount: number | string | null | undefined,
  settings?: Partial<StoreSettings>,
  lang?: StoreLanguage
): string {
  const rawNum = Number(amount || 0);
  const symbol = settings?.currency_symbol || '৳';
  const pos = settings?.currency_position || 'before';
  const showDecimals = settings?.currency_show_decimals === 'true';

  const value = showDecimals ? rawNum : Math.round(rawNum);
  const formatted = new Intl.NumberFormat('en-BD', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(value);

  const output = pos === 'after' ? `${formatted} ${symbol}` : `${symbol}${formatted}`;
  return lang === 'bn' ? toBanglaDigits(output) : output;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  {label: string; textClass: string}
> = {
  pending: {label: 'Pending', textClass: 'text-amber-600'},
  confirmed: {label: 'Confirmed', textClass: 'text-sky-600'},
  packed: {label: 'Packed', textClass: 'text-indigo-600'},
  out_for_delivery: {label: 'Out for Delivery', textClass: 'text-primary'},
  delivered: {label: 'Delivered', textClass: 'text-primary'},
  cancelled: {label: 'Cancelled', textClass: 'text-rose-600'},
  returned: {label: 'Returned', textClass: 'text-muted'},
};

export function getEffectivePrice(price: number, discountPrice: number | null): number {
  if (discountPrice !== null && discountPrice < price) return discountPrice;
  return price;
}
