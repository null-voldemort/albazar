// Customers must never see how the platform is wired internally (SMS/email
// providers, gateways, webhooks, admin settings, server flags...). Server errors
// that describe setup or configuration are replaced with a neutral message.
const INTERNAL_PATTERNS: RegExp[] = [
  /not (yet )?(configured|set ?up|enabled)/i,
  /(sms|smtp|notification|shipment|carrier|scanner|webhook|gateway|provider)[^.]*(configur|unavailable|disabled|not (set|enabled))/i,
  /(configur|enable)[^.]*(sms|smtp|gateway|provider|webhook|server)/i,
  /administrative settings|administrator|\badmin\b|control (panel|centre|center)/i,
  /on this server|environment variable|\.env\b|api[_ ]?key|credentials/i,
  /receiver is disabled|provider event|signed payload|signature/i,
  /gateway (returned|is)|HTTP \d{3}/i,
];

export const GENERIC_UNAVAILABLE = 'This service is temporarily unavailable. Please try again later or contact support.';

export function toCustomerMessage(message: string, status: number): string {
  const text = (message || '').trim();
  if (!text) return status >= 500 ? GENERIC_UNAVAILABLE : 'Request failed. Please try again.';
  if (INTERNAL_PATTERNS.some((re) => re.test(text))) return GENERIC_UNAVAILABLE;
  if (status >= 500 && status !== 503) return 'Something went wrong on our side. Please try again in a moment.';
  return text;
}
