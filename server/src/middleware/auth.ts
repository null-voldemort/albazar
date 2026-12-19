import type {NextFunction, Request, RequestHandler, Response} from 'express';
import {config} from '../config.ts';
import {identityRepository} from '../repositories/index.ts';
import {isAdminMfaEnabled} from '../services/adminMfa.ts';
import {ADMIN_SESSION_IDLE_TIMEOUT_MS} from '../services/authSessions.ts';
import type {IdentitySellerRecord, IdentitySellerShopRecord, IdentityUserRecord} from '../repositories/identityRepository.ts';
import {verifyJwt} from '../utils/crypto.ts';

export interface AuthUser {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  role: 'customer' | 'admin' | 'staff';
  permissions: string[];
  is_blocked: number;
  token_version: number;
}

export interface AuthSellerShop {
  id: number;
  seller_id: number | null;
  is_official: number;
  is_verified: number;
  name: string;
  slug: string;
  tagline: string;
  description: string;
  logo_url: string;
  banner_url: string;
  country: string;
  city: string;
  address: string;
  support_email: string;
  support_phone: string;
  currency_code: string;
  currency_symbol: string;
  commission_rate: number;
  handling_fee: number;
  handling_fee_label: string;
  min_order_amount: number;
  free_delivery_min: number | null;
  service_scope: string;
  status: 'pending' | 'active' | 'paused' | 'suspended';
}

export interface AuthSeller {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  country: string;
  city: string;
  business_type: string;
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  rejection_reason: string;
  is_blocked: number;
  token_version: number;
}

declare global {
  namespace Express {
    interface Request {
      customerUser?: AuthUser;
      adminUser?: AuthUser;
      sellerUser?: AuthSeller;
      sellerShop?: AuthSellerShop;
    }
  }
}

function shouldUseSecureCookie(req: Request): boolean {
  if (config.cookieSecure === 'true') return true;
  if (config.cookieSecure === 'false') return false;
  // Express derives req.secure from the configured trusted-proxy policy. Do not
  // inspect X-Forwarded-Proto directly because an untrusted client can spoof it.
  return req.secure || req.protocol === 'https';
}

export function setAuthCookie(
  res: Response,
  req: Request,
  cookieName: string,
  token: string,
  maxAgeSec = 7 * 24 * 60 * 60
): void {
  const parts = [
    `${cookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
  ];
  if (shouldUseSecureCookie(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function setAdminMfaChallengeCookie(res: Response, req: Request, token: string): void {
  const parts = [
    `${config.adminMfaChallengeCookieName}=${encodeURIComponent(token)}`,
    'Path=/api/admin/auth',
    'Max-Age=300',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (shouldUseSecureCookie(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearAdminMfaChallengeCookie(res: Response, req: Request): void {
  const parts = [
    `${config.adminMfaChallengeCookieName}=`,
    'Path=/api/admin/auth',
    'Max-Age=0',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (shouldUseSecureCookie(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearAuthCookie(
  res: Response,
  req: Request,
  cookieName: string
): void {
  const parts = [`${cookieName}=`, 'Path=/', 'Max-Age=0', 'HttpOnly'];
  if (shouldUseSecureCookie(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function toAuthUser(row: IdentityUserRecord): AuthUser {
  let permissions: string[] = [];
  try {
    permissions = JSON.parse(row.permissions || '[]');
  } catch {
    permissions = [];
  }
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    permissions: Array.isArray(permissions) ? permissions : [],
    is_blocked: row.is_blocked,
    token_version: row.token_version ?? 1,
  };
}

function toAuthSeller(row: IdentitySellerRecord): AuthSeller {
  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    phone: row.phone,
    country: row.country,
    city: row.city,
    business_type: row.business_type,
    status: row.status,
    rejection_reason: row.rejection_reason || '',
    is_blocked: row.is_blocked,
    token_version: row.token_version ?? 1,
  };
}

function asyncAuthMiddleware(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    void handler(req, res, next).catch(next);
  };
}

function isAdminApiRequest(req: Request): boolean {
  const pathname = new URL(req.originalUrl, 'http://localhost').pathname;
  return /^\/api\/admin(?:\/|$)/.test(pathname);
}

function isAllowedOriginUrl(rawUrl: string, req: Request): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = req.get('host');
    const sameOrigin = Boolean(
      host && parsed.host.toLowerCase() === host.toLowerCase() && parsed.protocol === `${req.protocol}:`
    );
    if (sameOrigin) return true;

    // Privileged endpoints recognize only the dedicated Control origin (plus
    // same-origin legacy admin during the migration window). The broad public
    // CORS list must never grant a third-party website admin write access.
    if (isAdminApiRequest(req)) {
      return Boolean(config.controlOrigin && parsed.origin === config.controlOrigin);
    }

    const allowed = config.corsOrigin.split(',').map((value) => value.trim()).filter(Boolean);
    return allowed.includes(parsed.origin);
  } catch {
    return false;
  }
}

export function verifyCsrf(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  const fetchSite = (req.get('sec-fetch-site') || '').trim().toLowerCase();
  if (fetchSite === 'cross-site') {
    res.status(403).json({error: 'Cross-site request rejected.'});
    return;
  }

  // Compare against Express's request authority; do not trust raw forwarded-host headers.
  const origin = req.get('origin');
  const referer = req.get('referer');

  // If Origin header is present, it MUST match same host or configured CORS origin
  if (origin) {
    if (isAllowedOriginUrl(origin, req)) {
      next();
      return;
    }
    res.status(403).json({error: 'CSRF origin verification failed.'});
    return;
  }

  // If Origin is absent but Referer is present, validate Referer host
  if (referer) {
    if (isAllowedOriginUrl(referer, req)) {
      next();
      return;
    }
    res.status(403).json({error: 'CSRF referer verification failed.'});
    return;
  }

  // Neither Origin nor Referer present (e.g. non-browser API client): require custom header
  if (req.get('x-requested-with') === 'XMLHttpRequest') {
    next();
    return;
  }

  res.status(403).json({error: 'CSRF verification failed.'});
}

export function setAdminNoStoreHeaders(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
}

export const optionalCustomerAuth = asyncAuthMiddleware(async (req, _res, next) => {
  const token = req.cookies?.[config.customerCookieName];
  if (!token) {
    next();
    return;
  }
  const payload = verifyJwt(token);
  if (!payload || payload.tokenType !== 'customer') {
    next();
    return;
  }
  const row = await identityRepository.findUserById(payload.sub);
  if (!row || row.role !== 'customer' || row.is_blocked || row.token_version !== payload.tv) {
    next();
    return;
  }
  const active = await identityRepository.isSessionActive(
    payload.sid, 'customer', row.id, payload.tv, new Date().toISOString()
  );
  if (active) req.customerUser = toAuthUser(row);
  next();
});

export const requireCustomerAuth = asyncAuthMiddleware(async (req, res, next) => {
  const token = req.cookies?.[config.customerCookieName];
  if (!token) {
    res.status(401).json({error: 'Authentication required. Please sign in.'});
    return;
  }
  const payload = verifyJwt(token);
  if (!payload || payload.tokenType !== 'customer') {
    res.status(401).json({error: 'Session expired. Please sign in again.'});
    return;
  }
  const row = await identityRepository.findUserById(payload.sub);
  if (!row || row.role !== 'customer') {
    res.status(401).json({error: 'Account not found.'});
    return;
  }
  if (row.token_version !== payload.tv) {
    res.status(401).json({error: 'Session revoked. Please sign in again.'});
    return;
  }
  if (row.is_blocked) {
    res.status(403).json({error: 'Your account has been suspended. Contact support.'});
    return;
  }
  const active = await identityRepository.isSessionActive(
    payload.sid, 'customer', row.id, payload.tv, new Date().toISOString()
  );
  if (!active) {
    res.status(401).json({error: 'Session expired or revoked. Please sign in again.'});
    return;
  }
  req.customerUser = toAuthUser(row);
  next();
});

export const requireAdminAuth = asyncAuthMiddleware(async (req, res, next) => {
  const token = req.cookies?.[config.adminCookieName];
  if (!token) {
    res.status(401).json({error: 'Admin authentication required.'});
    return;
  }
  const payload = verifyJwt(token);
  if (!payload || payload.tokenType !== 'admin') {
    res.status(401).json({error: 'Invalid or expired admin session.'});
    return;
  }
  const row = await identityRepository.findUserById(payload.sub);
  if (!row || (row.role !== 'admin' && row.role !== 'staff')) {
    res.status(403).json({error: 'Admin access denied.'});
    return;
  }
  if (row.token_version !== payload.tv) {
    res.status(401).json({error: 'Admin session expired or revoked. Please sign in again.'});
    return;
  }
  if (row.is_blocked) {
    res.status(403).json({error: 'This moderator/admin account has been disabled.'});
    return;
  }
  const mfa = isAdminMfaEnabled(row.id);
  if (!mfa) {
    clearAuthCookie(res, req, config.adminCookieName);
    res.status(403).json({error: 'Multi-factor authentication setup is required. Please sign in again.'});
    return;
  }
  const active = await identityRepository.isSessionActive(
    payload.sid, 'admin', row.id, payload.tv, new Date().toISOString(), ADMIN_SESSION_IDLE_TIMEOUT_MS
  );
  if (!active) {
    res.status(401).json({error: 'Admin session expired or revoked. Please sign in again.'});
    return;
  }
  req.adminUser = toAuthUser(row);
  next();
});

export function requireSuperAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const admin = req.adminUser;
  if (!admin) {
    res.status(401).json({error: 'Admin authentication required.'});
    return;
  }
  if (admin.role !== 'admin') {
    res.status(403).json({
      error: 'Only primary administrators can manage moderator accounts and system backups.',
    });
    return;
  }
  next();
}

export function requirePermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const admin = req.adminUser;
    if (!admin) {
      res.status(401).json({error: 'Admin authentication required.'});
      return;
    }
    if (
      admin.role === 'admin' ||
      admin.permissions.includes('*') ||
      admin.permissions.includes(permission)
    ) {
      next();
      return;
    }
    res.status(403).json({
      error: `Insufficient permission: requires "${permission}" access.`,
    });
  };
}

export function requireAnyPermission(permissions: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const admin = req.adminUser;
    if (!admin) {
      res.status(401).json({error: 'Admin authentication required.'});
      return;
    }
    if (
      admin.role === 'admin' ||
      admin.permissions.includes('*') ||
      permissions.some((p) => admin.permissions.includes(p))
    ) {
      next();
      return;
    }
    res.status(403).json({
      error: 'Insufficient permissions for this resource.',
    });
  };
}

export const requireSellerAuth = asyncAuthMiddleware(async (req, res, next) => {
  const token = req.cookies?.[config.sellerCookieName];
  if (!token) {
    res.status(401).json({error: 'Seller authentication required.'});
    return;
  }
  const payload = verifyJwt(token);
  if (!payload || payload.tokenType !== 'seller') {
    res.status(401).json({error: 'Invalid or expired seller session.'});
    return;
  }
  const row = await identityRepository.findSellerById(payload.sub);
  if (!row) {
    res.status(401).json({error: 'Seller account not found.'});
    return;
  }
  if (row.token_version !== payload.tv) {
    res.status(401).json({error: 'Seller session revoked. Please sign in again.'});
    return;
  }
  if (row.is_blocked || row.status === 'suspended') {
    res.status(403).json({
      error: 'Your seller account has been suspended. Contact Al Bazar administration.',
    });
    return;
  }
  const active = await identityRepository.isSessionActive(
    payload.sid, 'seller', row.id, payload.tv, new Date().toISOString()
  );
  if (!active) {
    res.status(401).json({error: 'Seller session expired or revoked. Please sign in again.'});
    return;
  }
  req.sellerUser = toAuthSeller(row);
  const shop = await identityRepository.findSellerShopBySellerId(row.id);
  if (shop) req.sellerShop = shop as IdentitySellerShopRecord;
  next();
});

export function requireApprovedSeller(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const seller = req.sellerUser;
  if (!seller) {
    res.status(401).json({error: 'Seller authentication required.'});
    return;
  }
  if (seller.status !== 'approved') {
    res.status(403).json({
      error:
        seller.status === 'pending'
          ? 'Your seller application is pending administrator approval.'
          : seller.status === 'rejected'
          ? `Your seller application was declined${seller.rejection_reason ? `: ${seller.rejection_reason}` : '.'}`
          : 'Your seller account is not active.',
    });
    return;
  }
  if (!req.sellerShop) {
    res.status(403).json({
      error: 'No shop profile is linked to this seller account yet.',
    });
    return;
  }
  if (req.sellerShop.status === 'suspended') {
    res.status(403).json({error: 'This shop is currently suspended by administration.'});
    return;
  }
  next();
}
