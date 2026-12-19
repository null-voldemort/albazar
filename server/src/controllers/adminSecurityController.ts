import type {Request, Response} from 'express';
import {z} from 'zod';
import {config} from '../config.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {identityRepository} from '../repositories/index.ts';
import type {AuthAccountType, SecurityEventType} from '../repositories/identityRepository.ts';
import {logAdminAction} from './adminAuthController.ts';
import {parsePositiveIntId, verifyJwt} from '../utils/crypto.ts';

const accountTypeSchema = z.enum(['customer', 'admin', 'seller']);
const eventTypeSchema = z.enum([
  'login_success', 'login_failed', 'account_locked', 'account_blocked',
  'session_created', 'session_revoked', 'sessions_revoked',
  'password_changed', 'account_unlocked',
]);

function currentAdminSessionId(req: Request): string | undefined {
  const token = req.cookies?.[config.adminCookieName];
  const payload = token ? verifyJwt(token) : null;
  return payload?.tokenType === 'admin' && typeof payload.sid === 'string'
    ? payload.sid
    : undefined;
}

function requiredActor(req: Request): {id: number; name: string} {
  const admin = req.adminUser;
  if (!admin || admin.role !== 'admin') throw new HttpError('Primary administrator access is required.', 403);
  return {id: admin.id, name: admin.name};
}

export async function getAdminSecurityOverview(_req: Request, res: Response): Promise<void> {
  const now = new Date();
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const overview = await identityRepository.getSecurityOverview(now.toISOString(), since.toISOString());
  res.json({overview, lockedAccounts: overview.lockedAccounts, capturedAt: now.toISOString()});
}

const sessionQuerySchema = z.object({
  status: z.enum(['active', 'revoked', 'expired', 'all']).default('active'),
  accountType: accountTypeSchema.optional(),
  q: z.string().trim().max(100).optional().default(''),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});

export async function listAdminSecuritySessions(req: Request, res: Response): Promise<void> {
  const query = sessionQuerySchema.parse(req.query);
  const result = await identityRepository.listAdminSessions({
    status: query.status,
    accountType: query.accountType,
    query: query.q || undefined,
    limit: query.limit,
    offset: query.offset,
    now: new Date().toISOString(),
  });
  res.json({...result, limit: query.limit, offset: query.offset});
}

const eventQuerySchema = z.object({
  eventType: eventTypeSchema.optional(),
  accountType: accountTypeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});

export async function listAdminSecurityEvents(req: Request, res: Response): Promise<void> {
  const query = eventQuerySchema.parse(req.query);
  const result = await identityRepository.listAdminSecurityEvents({
    eventType: query.eventType as SecurityEventType | undefined,
    accountType: query.accountType as AuthAccountType | undefined,
    limit: query.limit,
    offset: query.offset,
  });
  res.json({...result, limit: query.limit, offset: query.offset});
}

export async function listAdminLockedAccounts(_req: Request, res: Response): Promise<void> {
  const items = await identityRepository.listLockedIdentities(new Date().toISOString());
  res.json({items});
}

const revokeSessionSchema = z.object({reason: z.string().trim().min(3).max(120).default('administrator_revocation')});
export async function revokeAdminSecuritySession(req: Request, res: Response): Promise<void> {
  const actor = requiredActor(req);
  const parsedId = z.string().uuid().safeParse(req.params.sessionId);
  if (!parsedId.success) throw new HttpError('Invalid session identifier.', 400);
  const parsed = revokeSessionSchema.parse(req.body || {});
  const currentSessionId = currentAdminSessionId(req);
  if (parsedId.data === currentSessionId) {
    throw new HttpError('You cannot revoke the administrator session currently in use. Use logout instead.', 409);
  }
  const result = await identityRepository.revokeAdminSession(
    parsedId.data,
    parsed.reason,
    new Date().toISOString(),
    actor
  );
  if (!result) throw new HttpError('Session record was not found.', 404);
  logAdminAction(req.adminUser, 'SECURITY_REVOKE_SESSION', 'auth_session', parsedId.data,
    `Revoked ${result.account_type} session for account #${result.account_id}.`);
  res.json({ok: true, session: result});
}

const accountPathSchema = z.object({
  accountType: accountTypeSchema,
  accountId: z.string().regex(/^\d+$/),
});
const revokeAccountSchema = z.object({reason: z.string().trim().min(3).max(120).default('administrator_account_revocation')});
export async function revokeAccountSecuritySessions(req: Request, res: Response): Promise<void> {
  const actor = requiredActor(req);
  const path = accountPathSchema.parse(req.params);
  const accountId = parsePositiveIntId(path.accountId);
  if (!accountId) throw new HttpError('Invalid account ID.', 400);
  const body = revokeAccountSchema.parse(req.body || {});
  const exceptCurrent = path.accountType === 'admin' && accountId === actor.id
    ? currentAdminSessionId(req)
    : undefined;
  const revoked = await identityRepository.revokeAccountSessions(
    path.accountType as AuthAccountType,
    accountId,
    body.reason,
    new Date().toISOString(),
    exceptCurrent,
    actor
  );
  logAdminAction(req.adminUser, 'SECURITY_REVOKE_ACCOUNT_SESSIONS', 'identity', `${path.accountType}:${accountId}`,
    `Revoked ${revoked} session(s) for ${path.accountType} account #${accountId}.`);
  res.json({ok: true, revoked, currentAdminSessionPreserved: Boolean(exceptCurrent)});
}

export async function unlockAdminSecurityAccount(req: Request, res: Response): Promise<void> {
  const actor = requiredActor(req);
  const path = accountPathSchema.parse(req.params);
  const accountId = parsePositiveIntId(path.accountId);
  if (!accountId) throw new HttpError('Invalid account ID.', 400);
  const unlocked = await identityRepository.clearAccountLockout(
    path.accountType as AuthAccountType,
    accountId,
    new Date().toISOString(),
    actor
  );
  if (!unlocked) throw new HttpError('The account is not currently locked or does not exist.', 409);
  logAdminAction(req.adminUser, 'SECURITY_CLEAR_LOCKOUT', 'identity', `${path.accountType}:${accountId}`,
    `Cleared sign-in lockout for ${path.accountType} account #${accountId}.`);
  res.json({ok: true});
}

const identityTimelineSchema = z.object({
  accountType: z.enum(['customer', 'seller', 'staff']),
  accountId: z.string().regex(/^\d+$/),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Owner-only cross-domain activity timeline for one customer, seller or staff identity. */
export async function getAdminIdentityTimeline(req: Request, res: Response): Promise<void> {
  requiredActor(req);
  const parsed = identityTimelineSchema.parse({...req.params, limit: req.query.limit});
  const accountId = parsePositiveIntId(parsed.accountId);
  if (!accountId) throw new HttpError('Invalid account ID.', 400);
  const result = await identityRepository.getAdminIdentityTimeline(parsed.accountType, accountId, parsed.limit);
  if (!result) throw new HttpError('Account not found.', 404);
  logAdminAction(req.adminUser, 'VIEW_IDENTITY_TIMELINE', 'identity', `${parsed.accountType}:${accountId}`, `Viewed activity timeline for ${parsed.accountType} account #${accountId}.`);
  res.json(result);
}

