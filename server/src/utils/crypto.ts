import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import {config} from '../config.ts';

export interface AuthJwtPayload {
  sub: number;
  role: 'customer' | 'admin' | 'staff' | 'seller';
  tokenType: 'customer' | 'admin' | 'seller';
  tv: number;
  sid: string;
}

export function signJwt(payload: AuthJwtPayload, expiresIn: string = '7d'): string {
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function verifyJwt(token: string): AuthJwtPayload | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as unknown as AuthJwtPayload;
    if (
      !decoded ||
      typeof decoded.sub !== 'number' ||
      !decoded.tokenType ||
      typeof decoded.tv !== 'number' ||
      typeof decoded.sid !== 'string' ||
      decoded.sid.length < 20 ||
      decoded.sid.length > 80
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateResetToken(): {raw: string; hash: string} {
  const raw = crypto.randomBytes(24).toString('hex');
  return {raw, hash: hashToken(raw)};
}

export function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function parsePositiveIntId(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}
