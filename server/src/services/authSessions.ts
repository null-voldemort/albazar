import {randomUUID} from 'node:crypto';
import type {Request} from 'express';
import {identityRepository} from '../repositories/index.ts';
import type {AuthAccountType, SecurityEventType} from '../repositories/identityRepository.ts';
import {verifyJwt} from '../utils/crypto.ts';

export const AUTH_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const ADMIN_SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
type RequestMetadata = Pick<Request, 'ip' | 'headers'>;

function getRequestMetadata(req?: RequestMetadata): {ipAddress: string; userAgent: string} {
  const userAgentHeader = req?.headers?.['user-agent'];
  return {
    ipAddress: typeof req?.ip === 'string' ? req.ip.slice(0, 128) : '',
    userAgent: (Array.isArray(userAgentHeader) ? userAgentHeader[0] : userAgentHeader || '').slice(0, 512),
  };
}

export function maskSecurityIdentifier(identifier: string): string {
  const value = identifier.trim().slice(0, 180);
  if (!value) return '';
  const at = value.lastIndexOf('@');
  if (at > 0 && at < value.length - 1) {
    const local = value.slice(0, at);
    const domain = value.slice(at + 1);
    return `${local.slice(0, 1)}${'*'.repeat(Math.min(6, Math.max(3, local.length - 1)))}@${domain}`;
  }
  const digits = value.replace(/\D/g, '');
  if (digits.length >= 7) return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
  return `${value.slice(0, 1)}${'*'.repeat(Math.min(8, Math.max(3, value.length - 1)))}`;
}

export async function createAuthSession(
  accountType: AuthAccountType,
  accountId: number,
  tokenVersion: number,
  req?: RequestMetadata,
  eventType: 'login_success' | 'session_created' | 'password_changed' = 'session_created',
  nowMs = Date.now(),
  ttlMs = AUTH_SESSION_TTL_MS
): Promise<string> {
  const sessionId = randomUUID();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlMs).toISOString();
  const metadata = getRequestMetadata(req);
  await identityRepository.createSession({
    sessionId,
    accountType,
    accountId,
    tokenVersion,
    createdAt,
    expiresAt,
    ...metadata,
    eventType,
  });
  return sessionId;
}

export async function recordAuthSecurityEvent(
  req: RequestMetadata,
  eventType: SecurityEventType,
  accountType: AuthAccountType | null,
  accountId: number | null,
  identifier = '',
  details = ''
): Promise<void> {
  const metadata = getRequestMetadata(req);
  await identityRepository.recordSecurityEvent({
    accountType,
    accountId,
    eventType,
    maskedIdentifier: maskSecurityIdentifier(identifier),
    ...metadata,
    details: details.slice(0, 240),
    createdAt: new Date().toISOString(),
  });
}

export async function revokeAllAuthSessions(
  accountType: AuthAccountType,
  accountId: number,
  reason: string
): Promise<number> {
  return identityRepository.revokeAllSessions(
    accountType,
    accountId,
    reason,
    new Date().toISOString()
  );
}

export async function revokeAuthSessionFromCookie(
  req: Request,
  cookieName: string,
  accountType: AuthAccountType,
  reason: string
): Promise<void> {
  const token = req.cookies?.[cookieName];
  if (!token) return;
  const payload = verifyJwt(token);
  if (!payload?.sid || payload.tokenType !== accountType) return;
  await identityRepository.revokeSession(
    payload.sid,
    accountType,
    payload.sub,
    reason,
    new Date().toISOString()
  );
}
