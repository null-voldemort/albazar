import bcrypt from 'bcrypt';
import type {Request, Response} from 'express';
import {z} from 'zod';
import {config} from '../config.ts';
import db from '../db/database.ts';
import {clearAuthCookie, clearAdminMfaChallengeCookie, setAuthCookie, setAdminMfaChallengeCookie} from '../middleware/auth.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {parsePositiveIntId, signJwt, timingSafeMatch} from '../utils/crypto.ts';
import {recordFailedLoginAttempt, MAX_FAILED_LOGIN_ATTEMPTS, LOGIN_LOCK_DURATION_MS} from '../services/loginAttempts.ts';
import {identityRepository} from '../repositories/index.ts';
import type {IdentityMutationFailure} from '../repositories/identityRepository.ts';
import {ADMIN_SESSION_TTL_MS, createAuthSession, recordAuthSecurityEvent, revokeAllAuthSessions, revokeAuthSessionFromCookie} from '../services/authSessions.ts';
import {beginAdminMfaEnrollment, getAdminMfaRecoveryCount, isAdminMfaEnabled, resetAdminMfa, signAdminMfaChallenge, verifyAdminMfaChallenge, verifyAdminMfaCode, verifyAndEnableAdminMfa} from '../services/adminMfa.ts';

const MAX_FAILED_LOGINS = MAX_FAILED_LOGIN_ATTEMPTS;
const LOCK_MINUTES = LOGIN_LOCK_DURATION_MS / 60_000;

export const ALLOWED_MODERATOR_PERMISSIONS = [
  'dashboard',
  'orders',
  'products',
  'categories',
  'sellers',
  'delivery',
  'customers',
  'banners',
  'coupons',
  'settings',
  'logs',
  'finance',
  'trust',
] as const;

const MODERATOR_PERM_SET = new Set<string>(ALLOWED_MODERATOR_PERMISSIONS);

function sanitizeModeratorPermissions(perms: string[]): string[] {
  return Array.from(new Set(perms.filter((p) => MODERATOR_PERM_SET.has(p))));
}

const strongPasswordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters.')
  .max(128)
  .refine((val) => /[A-Za-z]/.test(val) && /\d/.test(val), {
    message: 'Password must include at least one letter and one number.',
  });

function throwIdentityMutationFailure(reason: IdentityMutationFailure): never {
  const messages: Record<IdentityMutationFailure, {message: string; status: number}> = {
    not_found: {message: 'Account not found.', status: 404},
    duplicate_email: {message: 'An account with this email already exists.', status: 409},
    last_active_admin: {message: 'Cannot remove or disable the only active administrator.', status: 409},
    self_disable: {message: 'You cannot disable your own active administrator account.', status: 400},
    self_downgrade: {message: 'You cannot downgrade your own administrator role.', status: 400},
    self_delete: {message: 'You cannot delete your own active account.', status: 400},
  };
  const failure = messages[reason];
  throw new HttpError(failure.message, failure.status);
}

export function logAdminAction(
  admin: {id: number; name: string} | undefined,
  action: string,
  entityType: string,
  entityId: string | number,
  details: string
): void {
  db.prepare(
    `INSERT INTO admin_logs (admin_user_id, admin_name, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    admin?.id ?? null,
    admin?.name ?? 'System',
    action,
    entityType,
    String(entityId),
    details
  );
}

export function getSetupStatus(_req: Request, res: Response): void {
  const adminCount = (
    db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as {c: number}
  ).c;
  const envSeeded = Boolean(config.adminEmail && config.adminPassword);
  const needsSetup = adminCount === 0 && !envSeeded;
  const setupAllowed = needsSetup && (!config.isProd || config.setupToken.length >= 32);
  res.json({
    needsSetup,
    requiresSetupToken: setupAllowed && Boolean(config.setupToken),
    setupAllowed,
  });
}

const setupInitialSchema = z.object({
  setupToken: z.string().trim().optional().default(''),
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(100).default('Store Owner'),
  email: z.string().trim().email('Valid admin email is required.'),
  password: strongPasswordSchema,
});

export async function setupInitialAdmin(req: Request, res: Response): Promise<void> {
  if (config.adminEmail && config.adminPassword) {
    throw new HttpError(
      'Initial setup is managed by server environment configuration.',
      403
    );
  }
  if (config.isProd && config.setupToken.length < 32) {
    throw new HttpError('Initial administrator provisioning is currently unavailable.', 503);
  }

  const parsed = setupInitialSchema.parse(req.body);
  if (config.setupToken) {
    if (!parsed.setupToken || !timingSafeMatch(parsed.setupToken, config.setupToken)) {
      throw new HttpError('Invalid setup token.', 403);
    }
  }

  const email = parsed.email.toLowerCase();
  const passwordHash = await bcrypt.hash(parsed.password, 12);

  // Atomic transaction ensures only a single caller can claim the first admin account
  const tx = db.transaction(() => {
    const adminCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'")
        .get() as {c: number}
    ).c;
    if (adminCount > 0) {
      throw new HttpError('Primary administrator account has already been created.', 403);
    }

    const existingUser = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
      .get(email);
    if (existingUser) {
      throw new HttpError('Email is already registered.', 409);
    }

    const insert = db
      .prepare(
        `INSERT INTO users (name, email, phone, password_hash, role, permissions, token_version, last_active_at, login_count)
         VALUES (?, ?, NULL, ?, 'admin', '["*"]', 1, datetime('now'), 1)`
      )
      .run(parsed.name, email, passwordHash);

    return Number(insert.lastInsertRowid);
  });

  const created = tx.immediate();
  setAdminMfaChallengeCookie(res, req, signAdminMfaChallenge(created, 1, 'enroll'));
  clearAuthCookie(res, req, config.adminCookieName);

  logAdminAction(
    {id: created, name: parsed.name},
    'ADMIN_INITIAL_SETUP',
    'user',
    created,
    `Primary admin account created (${email}); authenticator enrollment required`
  );

  res.status(201).json({mfaEnrollmentRequired: true});
}

const adminLoginSchema = z.object({
  email: z.string().trim().email('Valid email is required.'),
  password: z.string().min(1, 'Password is required.'),
});

export async function adminLogin(req: Request, res: Response): Promise<void> {
  const parsed = adminLoginSchema.parse(req.body);
  const email = parsed.email.toLowerCase();

  const user = await identityRepository.findAdminForLogin(email);

  if (!user) {
    await recordAuthSecurityEvent(req, 'login_failed', 'admin', null, email, 'Unknown administrator login identifier.');
    throw new HttpError('Invalid administrator or moderator credentials.', 401);
  }
  if (user.is_blocked) {
    await recordAuthSecurityEvent(req, 'account_blocked', 'admin', user.id, email, 'Login blocked for disabled administrator account.');
    throw new HttpError('This account is disabled. Contact the primary administrator.', 403);
  }

  if (user.locked_until) {
    const unlockMs = new Date(user.locked_until).getTime();
    if (Number.isFinite(unlockMs) && unlockMs > Date.now()) {
      const minsLeft = Math.max(1, Math.ceil((unlockMs - Date.now()) / 60000));
      await recordAuthSecurityEvent(req, 'account_locked', 'admin', user.id, email, 'Login attempt while account lockout is active.');
      throw new HttpError(
        `Account temporarily locked due to failed sign-in attempts. Try again in ${minsLeft} minute(s).`,
        429
      );
    }
  }

  const ok = await bcrypt.compare(parsed.password, user.password_hash ?? '');
  if (!ok) {
    const failure = await recordFailedLoginAttempt('admin', user.id);
    await recordAuthSecurityEvent(req, 'login_failed', 'admin', user.id, email, `Failed login attempt ${failure.attempts}/${MAX_FAILED_LOGINS}.`);
    if (failure.newlyLocked) await recordAuthSecurityEvent(req, 'account_locked', 'admin', user.id, email, 'Account locked after repeated failed sign-ins.');
    if (failure.lockedUntil) {
      if (failure.newlyLocked) {
        logAdminAction(
          {id: user.id, name: user.name},
          'ADMIN_LOGIN_LOCKED',
          'user',
          user.id,
          `Locked ${user.email} after ${failure.attempts} failed login attempts`
        );
      }
      throw new HttpError(
        `Too many failed attempts. Account locked for ${LOCK_MINUTES} minutes.`,
        429
      );
    }
    logAdminAction(
      {id: user.id, name: user.name},
      'ADMIN_LOGIN_FAILED',
      'user',
      user.id,
      `Failed sign-in attempt (${failure.attempts}/${MAX_FAILED_LOGINS}) for ${user.email}`
    );
    throw new HttpError('Invalid administrator or moderator credentials.', 401);
  }

  const tokenVersion = user.token_version ?? 1;
  const mfaEnabled = isAdminMfaEnabled(user.id);
  setAdminMfaChallengeCookie(
    res,
    req,
    signAdminMfaChallenge(user.id, tokenVersion, mfaEnabled ? 'verify' : 'enroll')
  );
  clearAuthCookie(res, req, config.adminCookieName);
  res.json(mfaEnabled ? {mfaRequired: true} : {mfaEnrollmentRequired: true});
}

async function getChallengeAccount(req: Request, res: Response, purpose: 'verify' | 'enroll') {
  const challenge = verifyAdminMfaChallenge(req.cookies?.[config.adminMfaChallengeCookieName]);
  if (!challenge || challenge.purpose !== purpose) {
    clearAdminMfaChallengeCookie(res, req);
    throw new HttpError('Authentication challenge expired. Please sign in again.', 401);
  }
  const account = await identityRepository.findUserById(challenge.uid);
  if (
    !account ||
    (account.role !== 'admin' && account.role !== 'staff') ||
    account.is_blocked ||
    (account.token_version ?? 1) !== challenge.tv
  ) {
    clearAdminMfaChallengeCookie(res, req);
    throw new HttpError('Authentication challenge is no longer valid. Please sign in again.', 401);
  }
  if (account.locked_until) {
    const unlockMs = Date.parse(account.locked_until);
    if (Number.isFinite(unlockMs) && unlockMs > Date.now()) {
      const minsLeft = Math.max(1, Math.ceil((unlockMs - Date.now()) / 60_000));
      clearAdminMfaChallengeCookie(res, req);
      await recordAuthSecurityEvent(req, 'account_locked', 'admin', account.id, account.email || '', 'MFA challenge rejected while account lockout is active.');
      throw new HttpError(`Account temporarily locked. Try again in ${minsLeft} minute(s).`, 429);
    }
  }
  return {challenge, account};
}

function parseAdminPermissions(raw: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'string') : [];
  } catch { return []; }
}

async function finishAdminMfaLogin(
  req: Request,
  res: Response,
  account: {id: number; name: string; email: string | null; role: string; permissions: string},
  recoveryCodes?: string[]
): Promise<void> {
  const tokenVersion = await identityRepository.recordSuccessfulLogin('admin', account.id);
  if (!tokenVersion) throw new HttpError('Administrator account could not be authenticated.', 401);
  const sid = await createAuthSession('admin', account.id, tokenVersion, req, 'login_success', Date.now(), ADMIN_SESSION_TTL_MS);
  const token = signJwt({
    sub: account.id,
    role: account.role as 'admin' | 'staff',
    tokenType: 'admin',
    tv: tokenVersion,
    sid,
  }, '12h');
  setAuthCookie(res, req, config.adminCookieName, token, ADMIN_SESSION_TTL_MS / 1000);
  clearAdminMfaChallengeCookie(res, req);
  logAdminAction(
    {id: account.id, name: account.name},
    'ADMIN_LOGIN',
    'user',
    account.id,
    `${account.email || 'Administrator'} (${account.role === 'admin' ? 'Owner' : 'Moderator'}) completed MFA sign-in`
  );
  res.json({
    user: {
      id: account.id,
      name: account.name,
      email: account.email,
      role: account.role,
      permissions: parseAdminPermissions(account.permissions),
      mfaEnabled: true,
      recoveryCodesRemaining: getAdminMfaRecoveryCount(account.id),
    },
    ...(recoveryCodes ? {recoveryCodes} : {}),
  });
}

const mfaCodeSchema = z.object({code: z.string().trim().min(6).max(64)});

export async function startAdminMfaEnrollment(req: Request, res: Response): Promise<void> {
  const {account} = await getChallengeAccount(req, res, 'enroll');
  if (isAdminMfaEnabled(account.id)) throw new HttpError('Multi-factor authentication is already enabled.', 409);
  const enrollment = beginAdminMfaEnrollment(account.id);
  res.setHeader('Cache-Control', 'no-store');
  res.json(enrollment);
}

export async function completeAdminMfaEnrollment(req: Request, res: Response): Promise<void> {
  const {account} = await getChallengeAccount(req, res, 'enroll');
  const parsed = mfaCodeSchema.parse(req.body);
  const recoveryCodes = verifyAndEnableAdminMfa(account.id, parsed.code);
  if (!recoveryCodes) {
    const failure = await recordFailedLoginAttempt('admin', account.id);
    await recordAuthSecurityEvent(req, 'login_failed', 'admin', account.id, account.email || '', `Invalid authenticator enrollment code (${failure.attempts}/${MAX_FAILED_LOGINS}).`);
    if (failure.lockedUntil) {
      if (failure.newlyLocked) {
        await recordAuthSecurityEvent(req, 'account_locked', 'admin', account.id, account.email || '', 'Account locked after repeated authenticator enrollment failures.');
        logAdminAction({id: account.id, name: account.name}, 'ADMIN_MFA_ENROLLMENT_LOCKED', 'user', account.id, `Locked ${account.email || account.name} after repeated MFA enrollment failures.`);
      }
      clearAdminMfaChallengeCookie(res, req);
      throw new HttpError('Too many verification attempts. The account has been temporarily locked.', 429);
    }
    throw new HttpError('The verification code is incorrect or has expired. Try the current code from your authenticator.', 400);
  }
  logAdminAction({id: account.id, name: account.name}, 'ADMIN_MFA_ENABLED', 'user', account.id, 'Authenticator-based multi-factor authentication enabled.');
  await finishAdminMfaLogin(req, res, {
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
    permissions: account.permissions,
  }, recoveryCodes);
}

export async function verifyAdminMfaLogin(req: Request, res: Response): Promise<void> {
  const {account} = await getChallengeAccount(req, res, 'verify');
  const parsed = mfaCodeSchema.parse(req.body);
  const method = verifyAdminMfaCode(account.id, parsed.code);
  if (!method) {
    const failure = await recordFailedLoginAttempt('admin', account.id);
    await recordAuthSecurityEvent(req, 'login_failed', 'admin', account.id, account.email || '', `Invalid second factor (${failure.attempts}/${MAX_FAILED_LOGINS}).`);
    if (failure.lockedUntil) {
      if (failure.newlyLocked) {
        await recordAuthSecurityEvent(req, 'account_locked', 'admin', account.id, account.email || '', 'Account locked after repeated second-factor failures.');
        logAdminAction({id: account.id, name: account.name}, 'ADMIN_MFA_LOGIN_LOCKED', 'user', account.id, `Locked ${account.email || account.name} after repeated MFA verification failures.`);
      }
      clearAdminMfaChallengeCookie(res, req);
      throw new HttpError('Too many failed attempts. The account has been temporarily locked.', 429);
    }
    throw new HttpError('The verification code is incorrect or has already been used.', 401);
  }
  if (method === 'recovery') {
    logAdminAction({id: account.id, name: account.name}, 'ADMIN_MFA_RECOVERY_USED', 'user', account.id, 'A one-time recovery code was used.');
  }
  await finishAdminMfaLogin(req, res, {
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
    permissions: account.permissions,
  });
}

export async function resetStaffAdminMfa(req: Request, res: Response): Promise<void> {
  const targetId = parsePositiveIntId(req.params.id);
  if (!targetId) throw new HttpError('Invalid account ID.', 400);
  const target = await identityRepository.findUserById(targetId);
  if (!target || (target.role !== 'staff' && target.role !== 'admin') || targetId === req.adminUser!.id) {
    throw new HttpError('Another administrator or staff account could not be found.', 404);
  }
  // Rotate token_version as well as deleting the factor: this invalidates any
  // outstanding pre-authentication MFA challenge cookies, not just live sessions.
  const resetFactorAndChallenges = db.transaction(() => {
    resetAdminMfa(targetId);
    db.prepare(
      `UPDATE users
       SET token_version = COALESCE(token_version, 1) + 1, updated_at = datetime('now')
       WHERE id = ? AND role IN ('admin', 'staff')`
    ).run(targetId);
  });
  resetFactorAndChallenges.immediate();
  const revokedSessions = await revokeAllAuthSessions('admin', targetId, 'administrator_mfa_reset');
  logAdminAction(req.adminUser, 'ADMIN_MFA_RESET', 'user', targetId, `Reset MFA for ${target.email || target.name}; invalidated pending challenges and revoked ${revokedSessions} active session(s).`);
  res.json({ok: true, revokedSessions});
}

export async function adminLogout(req: Request, res: Response): Promise<void> {
  await revokeAuthSessionFromCookie(req, config.adminCookieName, 'admin', 'logout');
  clearAuthCookie(res, req, config.adminCookieName);
  clearAdminMfaChallengeCookie(res, req);
  res.json({ok: true});
}

export function adminMe(req: Request, res: Response): void {
  const u = req.adminUser!;
  res.json({
    user: {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      permissions: u.permissions,
      mfaEnabled: isAdminMfaEnabled(u.id),
      recoveryCodesRemaining: getAdminMfaRecoveryCount(u.id),
    },
  });
}

const changeOwnPasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: strongPasswordSchema,
});

export async function changeOwnAdminPassword(
  req: Request,
  res: Response
): Promise<void> {
  const parsed = changeOwnPasswordSchema.parse(req.body);
  const admin = req.adminUser!;
  const row = db
    .prepare('SELECT password_hash, COALESCE(token_version, 1) as token_version FROM users WHERE id = ?')
    .get(admin.id) as {password_hash: string; token_version: number};

  const valid = await bcrypt.compare(parsed.currentPassword, row.password_hash);
  if (!valid) {
    throw new HttpError('Current password is incorrect.', 400);
  }

  const nextVersion = row.token_version + 1;
  const hash = await bcrypt.hash(parsed.newPassword, 12);
  db.prepare(
    "UPDATE users SET password_hash = ?, token_version = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(hash, nextVersion, admin.id);

  // Re-issue current session cookie with new token_version so current session stays active while others are invalidated
  await revokeAllAuthSessions('admin', admin.id, 'password_change');
  const sid = await createAuthSession('admin', admin.id, nextVersion, req, 'password_changed', Date.now(), ADMIN_SESSION_TTL_MS);
  const token = signJwt({
    sub: admin.id,
    role: admin.role,
    tokenType: 'admin',
    tv: nextVersion,
    sid,
  }, '12h');
  setAuthCookie(res, req, config.adminCookieName, token, ADMIN_SESSION_TTL_MS / 1000);

  logAdminAction(
    admin,
    'CHANGE_OWN_PASSWORD',
    'user',
    admin.id,
    'Updated password and rotated active sessions'
  );
  res.json({message: 'Password updated and other sessions revoked.'});
}

export async function listStaff(_req: Request, res: Response): Promise<void> {
  const items = await identityRepository.listAdminStaff();
  res.json({items: items.map((item) => ({
    ...item,
    mfa_enabled: isAdminMfaEnabled(item.id),
    recovery_codes_remaining: getAdminMfaRecoveryCount(item.id),
  }))});
}

const staffCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  password: strongPasswordSchema,
  role: z.enum(['admin', 'staff']).default('staff'),
  permissions: z.array(z.string()).default(['orders']),
});

export async function createStaff(req: Request, res: Response): Promise<void> {
  const parsed = staffCreateSchema.parse(req.body);
  const email = parsed.email.toLowerCase();
  const perms = parsed.role === 'admin' ? ['*'] : sanitizeModeratorPermissions(parsed.permissions);
  const hash = await bcrypt.hash(parsed.password, 12);
  const result = await identityRepository.createStaffAccount({
    name: parsed.name,
    email,
    passwordHash: hash,
    role: parsed.role,
    permissions: perms,
    actor: {id: req.adminUser!.id, name: req.adminUser!.name},
    now: new Date().toISOString(),
  });
  if (!result.ok) throwIdentityMutationFailure(result.reason);
  res.status(201).json({id: result.id});
}

const staffUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  role: z.enum(['admin', 'staff']),
  permissions: z.array(z.string()),
  is_blocked: z.boolean(),
  password: strongPasswordSchema.optional().or(z.literal('')),
});

export async function updateStaff(req: Request, res: Response): Promise<void> {
  const targetId = parsePositiveIntId(req.params.id);
  if (!targetId) throw new HttpError('Invalid account ID.', 400);
  const parsed = staffUpdateSchema.parse(req.body);
  const permissions = parsed.role === 'admin' ? ['*'] : sanitizeModeratorPermissions(parsed.permissions);
  const passwordHash = parsed.password ? await bcrypt.hash(parsed.password, 12) : undefined;
  const result = await identityRepository.updateStaffAccount({
    id: targetId,
    name: parsed.name,
    role: parsed.role,
    permissions,
    isBlocked: parsed.is_blocked,
    passwordHash,
    actor: {id: req.adminUser!.id, name: req.adminUser!.name},
    now: new Date().toISOString(),
  });
  if (!result.ok) throwIdentityMutationFailure(result.reason);
  res.json({ok: true, revokedSessions: result.revokedSessions || 0});
}

export async function revokeStaffSessions(req: Request, res: Response): Promise<void> {
  const targetId = parsePositiveIntId(req.params.id);
  if (!targetId) throw new HttpError('Invalid account ID.', 400);
  const result = await identityRepository.revokeStaffAccountSessions({
    id: targetId,
    actor: {id: req.adminUser!.id, name: req.adminUser!.name},
    now: new Date().toISOString(),
  });
  if (!result.ok) throwIdentityMutationFailure(result.reason);
  res.json({ok: true, revokedSessions: result.revokedSessions || 0});
}

export async function deleteStaff(req: Request, res: Response): Promise<void> {
  const targetId = parsePositiveIntId(req.params.id);
  if (!targetId) throw new HttpError('Invalid account ID.', 400);
  const result = await identityRepository.deleteStaffAccount({
    id: targetId,
    actor: {id: req.adminUser!.id, name: req.adminUser!.name},
    now: new Date().toISOString(),
  });
  if (!result.ok) throwIdentityMutationFailure(result.reason);
  res.json({ok: true, revokedSessions: result.revokedSessions || 0});
}
