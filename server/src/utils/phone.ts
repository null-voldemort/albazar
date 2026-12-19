/**
 * Normalizes Bangladeshi mobile numbers (013-019) to 11-digit 01XXXXXXXXX format.
 * Accepts: 01XXXXXXXXX, +8801XXXXXXXXX, 8801XXXXXXXXX (with optional spaces/dashes).
 * Returns null if the number is not a valid Bangladeshi mobile number.
 */
export function normalizeBdPhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const cleaned = String(input).replace(/[\s\-()]/g, '').trim();
  const match = cleaned.match(/^(?:\+?88)?(01[3-9]\d{8})$/);
  return match ? match[1] : null;
}

export function isValidBdPhone(input: string | null | undefined): boolean {
  return normalizeBdPhone(input) !== null;
}

/**
 * Normalizes Bangladeshi or international mobile/telephone numbers for global marketplace accounts & orders.
 * Keeps canonical 01XXXXXXXXX for BD numbers, or E.164-like +digits / digits (7-16 digits) for global callers.
 */
export function normalizeMarketplacePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const bd = normalizeBdPhone(input);
  if (bd) return bd;
  const raw = String(input).trim();
  const hasPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return hasPlus ? `+${digits}` : digits;
}
