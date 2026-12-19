import {config} from '../config.ts';

export function isSmsConfigured(): boolean {
  return Boolean(config.smsApiUrl && config.smsApiKey);
}

export async function sendSms(phone: string, message: string): Promise<boolean> {
  if (!isSmsConfigured() || !/^\+?[0-9]{7,18}$/.test(phone.replace(/[\s()-]/g, ''))) return false;
  try {
    const response = await fetch(config.smsApiUrl, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Authorization: `Bearer ${config.smsApiKey}`},
      body: JSON.stringify({to: phone.startsWith('+') ? phone : `88${phone}`, message: message.slice(0, 1000), sender_id: config.smsSenderId}),
      signal: AbortSignal.timeout(12_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
