import bcrypt from 'bcrypt';
import type {Request, Response} from 'express';
import {z} from 'zod';
import {config} from '../config.ts';
import db from '../db/database.ts';
import {clearAuthCookie, setAuthCookie} from '../middleware/auth.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {isSmsConfigured, sendSms} from '../services/sms.ts';
import {isEmailConfigured, sendEmail} from '../services/email.ts';
import {generateResetToken, hashToken, signJwt} from '../utils/crypto.ts';
import {normalizeBdPhone} from '../utils/phone.ts';
import {recordFailedLoginAttempt, LOGIN_LOCK_DURATION_MS} from '../services/loginAttempts.ts';
import {identityRepository} from '../repositories/index.ts';
import {createAuthSession, recordAuthSecurityEvent, revokeAllAuthSessions, revokeAuthSessionFromCookie} from '../services/authSessions.ts';

const LOCK_MINUTES = LOGIN_LOCK_DURATION_MS / 60_000;
const strongCustomerPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128)
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
    message: 'Password must include at least one letter and one number.',
  });

const signupSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(100),
    email: z.string().trim().email('Invalid email address.').optional().or(z.literal('')),
    phone: z.string().trim().max(25).optional().or(z.literal('')),
    password: strongCustomerPasswordSchema,
  })
  .refine((data) => Boolean(data.email || data.phone), {
    message: 'Enter your contact details to continue.',
    path: ['phone'],
  });

const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Phone number or email is required.'),
  password: z.string().min(1, 'Password is required.'),
});

const forgotSchema = z.object({
  identifier: z.string().trim().min(3, 'Phone number or email is required.'),
});

const resetSchema = z.object({
  token: z.string().trim().min(10, 'Invalid reset token.'),
  newPassword: strongCustomerPasswordSchema,
});

export async function signup(req: Request, res: Response): Promise<void> {
  const registration = db.prepare("SELECT value FROM settings WHERE key = 'customer_registration_enabled'").get() as {value: string} | undefined;
  if (registration?.value === 'false') {
    throw new HttpError('New customer registrations are temporarily closed.', 503);
  }
  const parsed = signupSchema.parse(req.body);
  const email = parsed.email ? parsed.email.toLowerCase() : null;
  let phone: string | null = null;
  if (parsed.phone && parsed.phone.trim()) {
    phone = normalizeBdPhone(parsed.phone);
    if (!phone) {
      throw new HttpError(
        'Please enter a valid 11-digit Bangladeshi mobile number (e.g. 01712345678).',
        400
      );
    }
  }

  if (email) {
    const existsEmail = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
      .get(email);
    if (existsEmail) {
      throw new HttpError('An account with this email already exists.', 409);
    }
  }

  if (phone) {
    const existsPhone = db
      .prepare('SELECT id FROM users WHERE phone = ?')
      .get(phone);
    if (existsPhone) {
      throw new HttpError('An account with this phone number already exists.', 409);
    }
  }

  const passwordHash = await bcrypt.hash(parsed.password, 12);
  const result = db
    .prepare(
      `INSERT INTO users (name, email, phone, password_hash, role, permissions, token_version, last_active_at, login_count)
       VALUES (?, ?, ?, ?, 'customer', '[]', 1, datetime('now'), 1)`
    )
    .run(parsed.name, email, phone, passwordHash);

  const userId = Number(result.lastInsertRowid);
  const sid = await createAuthSession('customer', userId, 1, req, 'session_created');
  const token = signJwt({
    sub: userId,
    role: 'customer',
    tokenType: 'customer',
    tv: 1,
    sid,
  });
  setAuthCookie(res, req, config.customerCookieName, token);

  res.status(201).json({
    user: {
      id: userId,
      name: parsed.name,
      email,
      phone,
      role: 'customer',
    },
  });
}

export async function login(req: Request, res: Response): Promise<void> {
  const parsed = loginSchema.parse(req.body);
  const rawId = parsed.identifier.trim();
  const normalizedEmail = rawId.toLowerCase();
  const normalizedPhone = normalizeBdPhone(rawId) || '__no_phone__';

  const user = await identityRepository.findCustomerForLogin(normalizedEmail, normalizedPhone);

  if (!user) {
    await recordAuthSecurityEvent(req, 'login_failed', 'customer', null, rawId, 'Unknown customer login identifier.');
    throw new HttpError('Invalid phone/email or password.', 401);
  }

  if (user.is_blocked) {
    await recordAuthSecurityEvent(req, 'account_blocked', 'customer', user.id, rawId, 'Login blocked for disabled customer account.');
    throw new HttpError('This account has been suspended. Please contact support.', 403);
  }

  if (user.locked_until) {
    const unlockMs = new Date(user.locked_until).getTime();
    if (Number.isFinite(unlockMs) && unlockMs > Date.now()) {
      const minsLeft = Math.max(1, Math.ceil((unlockMs - Date.now()) / 60000));
      await recordAuthSecurityEvent(req, 'account_locked', 'customer', user.id, rawId, 'Login attempt while account lockout is active.');
      throw new HttpError(
        `Too many failed login attempts. Try again in ${minsLeft} minute(s).`,
        429
      );
    }
  }

  const ok = await bcrypt.compare(parsed.password, user.password_hash ?? '');
  if (!ok) {
    const failure = await recordFailedLoginAttempt('customer', user.id);
    await recordAuthSecurityEvent(req, 'login_failed', 'customer', user.id, rawId, `Failed login attempt ${failure.attempts}/5.`);
    if (failure.newlyLocked) await recordAuthSecurityEvent(req, 'account_locked', 'customer', user.id, rawId, 'Account locked after repeated failed sign-ins.');
    if (failure.lockedUntil) {
      throw new HttpError(
        `Too many failed attempts. Account locked for ${LOCK_MINUTES} minutes.`,
        429
      );
    }
    throw new HttpError('Invalid phone/email or password.', 401);
  }

  const tokenVersion = await identityRepository.recordSuccessfulLogin('customer', user.id);
  if (!tokenVersion) throw new HttpError('Account could not be authenticated.', 401);
  const sid = await createAuthSession('customer', user.id, tokenVersion, req, 'login_success');
  const token = signJwt({
    sub: user.id,
    role: 'customer',
    tokenType: 'customer',
    tv: tokenVersion,
    sid,
  });
  setAuthCookie(res, req, config.customerCookieName, token);

  res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
    },
  });
}

export async function logout(req: Request, res: Response): Promise<void> {
  await revokeAuthSessionFromCookie(req, config.customerCookieName, 'customer', 'logout');
  clearAuthCookie(res, req, config.customerCookieName);
  res.json({ok: true});
}

export function me(req: Request, res: Response): void {
  if (!req.customerUser) {
    res.json({user: null});
    return;
  }
  const {id, name, email, phone, role} = req.customerUser;
  res.json({user: {id, name, email, phone, role}});
}

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  const parsed = forgotSchema.parse(req.body);
  const rawId = parsed.identifier.trim();
  const normalizedPhone = normalizeBdPhone(rawId) || '__no_phone__';

  const user = db
    .prepare(
      `SELECT id, email, phone FROM users
       WHERE role = 'customer' AND (LOWER(email) = ? OR phone = ?)`
    )
    .get(rawId.toLowerCase(), normalizedPhone) as
    | {id: number; email: string | null; phone: string | null}
    | undefined;

  const smsReady = isSmsConfigured();
  const emailReady = isEmailConfigured();

  // Per-account throttle on top of the per-IP limiter: stops repeated recovery
  // requests regardless of whether the account is reached by email or phone.
  const resetThrottle = user
    ? db.prepare(
        `SELECT SUM(CASE WHEN created_at > datetime('now', '-60 seconds') THEN 1 ELSE 0 END) AS last_minute,
                COUNT(*) AS last_hour
         FROM password_resets WHERE user_id = ? AND created_at > datetime('now', '-1 hour')`
      ).get(user.id) as {last_minute: number | null; last_hour: number}
    : null;
  const throttled = Boolean(resetThrottle && (Number(resetThrottle.last_minute || 0) > 0 || resetThrottle.last_hour >= 5));

  if (user && !throttled) {
    const requestedEmail = rawId.includes('@');
    const deliveryChannel = requestedEmail && user.email && emailReady
      ? 'email'
      : user.phone && smsReady
        ? 'sms'
        : user.email && emailReady
          ? 'email'
          : null;

    if (deliveryChannel) {
      const {raw, hash} = generateResetToken();
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      db.prepare(
        'INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)'
      ).run(user.id, hash, expiresAt);
      const message = `Al Bazar password reset code: ${raw}. Valid for 60 minutes. Do not share this code.`;
      if (deliveryChannel === 'email' && user.email) {
        await sendEmail(user.email, 'Your Al Bazar password reset code', message);
      } else if (user.phone) {
        await sendSms(user.phone, message);
      }
    }
  }

  res.json({
    message: 'If your account can receive recovery instructions, they will be sent to your registered contact. Otherwise, please contact store support.',
  });
}

export async function resetPassword(req: Request, res: Response): Promise<void> {
  const parsed = resetSchema.parse(req.body);
  const tokenHash = hashToken(parsed.token);

  const resetRow = db
    .prepare(
      `SELECT id, user_id, expires_at, used_at
       FROM password_resets
       WHERE token_hash = ?`
    )
    .get(tokenHash) as
    | {id: number; user_id: number; expires_at: string; used_at: string | null}
    | undefined;

  if (!resetRow || resetRow.used_at) {
    throw new HttpError('This reset token is invalid or has already been used.', 400);
  }

  if (new Date(resetRow.expires_at).getTime() < Date.now()) {
    throw new HttpError('This reset token has expired.', 400);
  }

  const newHash = await bcrypt.hash(parsed.newPassword, 12);
  const tx = db.transaction(() => {
    // Claim the reset token exactly once; concurrent submissions cannot reuse it.
    const claimed = db.prepare(
      `UPDATE password_resets
       SET used_at = datetime('now')
       WHERE id = ? AND used_at IS NULL AND expires_at > ?`
    ).run(resetRow.id, new Date().toISOString());
    if (claimed.changes !== 1) {
      throw new HttpError('This reset token is invalid, expired, or already used.', 400);
    }

    const updated = db.prepare(
      `UPDATE users
       SET password_hash = ?,
           failed_login_attempts = 0,
           locked_until = NULL,
           token_version = COALESCE(token_version, 1) + 1,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(newHash, resetRow.user_id);
    if (updated.changes !== 1) throw new HttpError('Account no longer exists.', 404);
  });
  tx.immediate();
  await revokeAllAuthSessions('customer', resetRow.user_id, 'password_reset');

  res.json({message: 'Your password has been updated. You can now sign in.'});
}
