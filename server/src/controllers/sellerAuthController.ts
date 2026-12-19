import bcrypt from 'bcrypt';
import type {Request, Response} from 'express';
import {z} from 'zod';
import {config} from '../config.ts';
import db from '../db/database.ts';
import {clearAuthCookie, setAuthCookie} from '../middleware/auth.ts';
import {HttpError} from '../middleware/errorHandler.ts';
import {signJwt} from '../utils/crypto.ts';
import {normalizeMarketplacePhone} from '../utils/phone.ts';
import {getSettingMap} from '../utils/orderCalc.ts';
import {recordFailedLoginAttempt, LOGIN_LOCK_DURATION_MS} from '../services/loginAttempts.ts';
import {identityRepository} from '../repositories/index.ts';
import {createAuthSession, recordAuthSecurityEvent, revokeAllAuthSessions, revokeAuthSessionFromCookie} from '../services/authSessions.ts';

const LOCK_MINUTES = LOGIN_LOCK_DURATION_MS / 60_000;

function slugify(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128)
  .refine((val) => /[A-Za-z]/.test(val) && /\d/.test(val), {
    message: 'Password must include at least one letter and one number.',
  });

const registerSellerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required.').max(100),
  email: z.string().trim().email('Valid business email is required.'),
  phone: z.string().trim().min(6, 'Valid phone number is required.').max(25),
  country: z.string().trim().min(2, 'Country is required.').max(80),
  city: z.string().trim().min(2, 'City is required.').max(80),
  businessType: z.string().trim().min(2).max(80).default('Retail & Grocery'),
  shopName: z.string().trim().min(2, 'Shop name is required.').max(120),
  shopTagline: z.string().trim().max(180).optional().default(''),
  notes: z.string().trim().max(1000).optional().default(''),
  password: strongPasswordSchema,
});

function formatSellerSession(seller: any, shop: any) {
  return {
    seller: {
      id: seller.id,
      full_name: seller.full_name,
      email: seller.email,
      phone: seller.phone,
      country: seller.country,
      city: seller.city,
      business_type: seller.business_type,
      status: seller.status,
      rejection_reason: seller.rejection_reason || '',
      created_at: seller.created_at,
    },
    shop: shop || null,
  };
}

export async function registerSeller(req: Request, res: Response): Promise<void> {
  const settings = getSettingMap();
  if (settings.seller_registration_enabled === 'false') {
    throw new HttpError('Seller applications are temporarily closed.', 503);
  }
  const parsed = registerSellerSchema.parse(req.body);
  const email = parsed.email.toLowerCase();
  const phone = normalizeMarketplacePhone(parsed.phone);
  if (!phone) {
    throw new HttpError('Please enter a valid mobile or telephone number.', 400);
  }

  const existing = db
    .prepare('SELECT id FROM sellers WHERE LOWER(email) = ?')
    .get(email);
  if (existing) {
    throw new HttpError('A seller account with this email already exists.', 409);
  }

  const passwordHash = await bcrypt.hash(parsed.password, 12);
  const rawCommission = Number(settings.default_seller_commission_rate ?? 5);
  const defaultCommission = Number.isFinite(rawCommission)
    ? Math.max(0, Math.min(100, rawCommission))
    : 5;
  const rawHandlingFee = Number(settings.default_seller_handling_fee ?? 0);
  const defaultHandlingFee = Number.isFinite(rawHandlingFee)
    ? Math.max(0, Math.min(50000, rawHandlingFee))
    : 0;
  const rawMinOrder = Number(settings.default_seller_min_order_amount ?? 0);
  const defaultMinOrder = Number.isFinite(rawMinOrder)
    ? Math.max(0, Math.min(500000, rawMinOrder))
    : 0;
  const rawServiceScope = settings.default_seller_service_scope || 'regional';
  const serviceScope = ['local', 'national', 'regional', 'global'].includes(
    rawServiceScope
  ) ? rawServiceScope : 'regional';

  const created = db.transaction(() => {
    const sellerInsert = db
      .prepare(
        `INSERT INTO sellers (
          full_name, email, phone, country, city, business_type, notes,
          password_hash, status, token_version, last_active_at, login_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, datetime('now'), 1)`
      )
      .run(
        parsed.fullName,
        email,
        phone,
        parsed.country,
        parsed.city,
        parsed.businessType,
        parsed.notes,
        passwordHash
      );

    const sellerId = Number(sellerInsert.lastInsertRowid);

    let baseSlug = slugify(parsed.shopName) || `shop-${sellerId}`;
    let slug = baseSlug;
    let counter = 1;
    while (db.prepare('SELECT id FROM shops WHERE slug = ?').get(slug)) {
      slug = `${baseSlug}-${counter++}`;
    }

    const shopInsert = db
      .prepare(
        `INSERT INTO shops (
          seller_id, is_official, is_verified, name, slug, tagline, country, city,
          support_email, support_phone, currency_code, currency_symbol,
          commission_rate, handling_fee, handling_fee_label, min_order_amount, service_scope, status
        ) VALUES (?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
      )
      .run(
        sellerId,
        parsed.shopName,
        slug,
        parsed.shopTagline || `${parsed.businessType} · ${parsed.city}, ${parsed.country}`,
        parsed.country,
        parsed.city,
        email,
        phone,
        (settings.currency_code || 'BDT').toUpperCase(),
        settings.currency_symbol || '৳',
        defaultCommission,
        defaultHandlingFee,
        settings.default_seller_handling_fee_label || 'Packaging & Service Fee',
        defaultMinOrder,
        serviceScope
      );

    const shopId = Number(shopInsert.lastInsertRowid);
    const seller = db.prepare('SELECT * FROM sellers WHERE id = ?').get(sellerId) as any;
    const shop = db.prepare('SELECT * FROM shops WHERE id = ?').get(shopId) as any;
    return {seller, shop};
  })();

  const sessionVersion = Number(created.seller.token_version) || 1;
  const sid = await createAuthSession('seller', created.seller.id, sessionVersion, req, 'session_created');
  const token = signJwt({
    sub: created.seller.id,
    role: 'seller',
    tokenType: 'seller',
    tv: sessionVersion,
    sid,
  });
  setAuthCookie(res, req, config.sellerCookieName, token);

  res.status(201).json(formatSellerSession(created.seller, created.shop));
}

const sellerLoginSchema = z.object({
  email: z.string().trim().email('Valid email is required.'),
  password: z.string().min(1, 'Password is required.'),
});

export async function sellerLogin(req: Request, res: Response): Promise<void> {
  const parsed = sellerLoginSchema.parse(req.body);
  const email = parsed.email.toLowerCase();

  const seller = await identityRepository.findSellerForLogin(email);

  if (!seller) {
    await recordAuthSecurityEvent(req, 'login_failed', 'seller', null, email, 'Unknown seller login identifier.');
    throw new HttpError('Invalid seller email or password.', 401);
  }
  if (seller.is_blocked || seller.status === 'suspended') {
    await recordAuthSecurityEvent(req, 'account_blocked', 'seller', seller.id, email, 'Login blocked for suspended seller account.');
    throw new HttpError(
      'This seller account has been suspended. Contact Al Bazar administration.',
      403
    );
  }

  if (seller.locked_until) {
    const unlockMs = new Date(seller.locked_until).getTime();
    if (Number.isFinite(unlockMs) && unlockMs > Date.now()) {
      const minsLeft = Math.max(1, Math.ceil((unlockMs - Date.now()) / 60000));
      await recordAuthSecurityEvent(req, 'account_locked', 'seller', seller.id, email, 'Login attempt while account lockout is active.');
      throw new HttpError(
        `Account temporarily locked after failed sign-in attempts. Try again in ${minsLeft} minute(s).`,
        429
      );
    }
  }

  const ok = await bcrypt.compare(parsed.password, seller.password_hash ?? '');
  if (!ok) {
    const failure = await recordFailedLoginAttempt('seller', seller.id);
    await recordAuthSecurityEvent(req, 'login_failed', 'seller', seller.id, email, `Failed login attempt ${failure.attempts}/5.`);
    if (failure.newlyLocked) await recordAuthSecurityEvent(req, 'account_locked', 'seller', seller.id, email, 'Account locked after repeated failed sign-ins.');
    if (failure.lockedUntil) {
      throw new HttpError(
        `Too many failed attempts. Seller account locked for ${LOCK_MINUTES} minutes.`,
        429
      );
    }
    throw new HttpError('Invalid seller email or password.', 401);
  }

  const tokenVersion = await identityRepository.recordSuccessfulLogin('seller', seller.id);
  if (!tokenVersion) throw new HttpError('Seller account could not be authenticated.', 401);
  const shop = await identityRepository.findSellerShopBySellerId(seller.id);
  const sid = await createAuthSession('seller', seller.id, tokenVersion, req, 'login_success');

  const token = signJwt({
    sub: seller.id,
    role: 'seller',
    tokenType: 'seller',
    tv: tokenVersion,
    sid,
  });
  setAuthCookie(res, req, config.sellerCookieName, token);

  res.json(formatSellerSession(seller, shop));
}

export async function sellerLogout(req: Request, res: Response): Promise<void> {
  await revokeAuthSessionFromCookie(req, config.sellerCookieName, 'seller', 'logout');
  clearAuthCookie(res, req, config.sellerCookieName);
  res.json({ok: true});
}

export function sellerMe(req: Request, res: Response): void {
  res.json(formatSellerSession(req.sellerUser!, req.sellerShop || null));
}

const changeSellerPasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: strongPasswordSchema,
});

export async function changeSellerPassword(
  req: Request,
  res: Response
): Promise<void> {
  const parsed = changeSellerPasswordSchema.parse(req.body);
  const seller = req.sellerUser!;
  const row = db
    .prepare(
      'SELECT password_hash, COALESCE(token_version, 1) as token_version FROM sellers WHERE id = ?'
    )
    .get(seller.id) as {password_hash: string; token_version: number};

  const valid = await bcrypt.compare(parsed.currentPassword, row.password_hash);
  if (!valid) {
    throw new HttpError('Current password is incorrect.', 400);
  }

  const nextVersion = row.token_version + 1;
  const hash = await bcrypt.hash(parsed.newPassword, 12);
  db.prepare(
    "UPDATE sellers SET password_hash = ?, token_version = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(hash, nextVersion, seller.id);

  await revokeAllAuthSessions('seller', seller.id, 'password_change');
  const sid = await createAuthSession('seller', seller.id, nextVersion, req, 'password_changed');
  const token = signJwt({
    sub: seller.id,
    role: 'seller',
    tokenType: 'seller',
    tv: nextVersion,
    sid,
  });
  setAuthCookie(res, req, config.sellerCookieName, token);

  res.json({message: 'Password updated and other sessions revoked.'});
}
