import {config} from '../config.ts';

export function isEmailConfigured(): boolean {
  return Boolean(config.emailApiUrl && config.emailApiKey);
}

/** Send an account-security email through the configured transactional gateway. */
export async function sendEmail(to: string, subject: string, message: string): Promise<boolean> {
  if (!isEmailConfigured() || !to.trim() || !message.trim()) return false;
  try {
    const response = await fetch(config.emailApiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.emailApiKey}`,
      },
      body: JSON.stringify({to: to.trim(), subject: subject.slice(0, 180), text: message.slice(0, 5000)}),
      signal: AbortSignal.timeout(12_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
