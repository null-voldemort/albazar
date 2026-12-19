import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import {config} from '../config.ts';
import db from '../db/database.ts';

const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_WINDOW = 1;
const ENROLLMENT_TTL_MS = 10 * 60 * 1000;
const CHALLENGE_TTL = '5m';

export type AdminMfaChallengePurpose = 'verify' | 'enroll';
export interface AdminMfaChallenge {
  uid: number;
  tv: number;
  purpose: AdminMfaChallengePurpose;
  tokenType: 'admin_mfa_challenge';
}

function base32Encode(input: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const normalized = input.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (const char of normalized) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error('Invalid Base32 secret.');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function encryptSecret(secret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', config.adminMfaEncryptionKey, iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

function decryptSecret(value: string): string {
  const [version, ivRaw, tagRaw, ciphertextRaw] = value.split('.');
  if (version !== 'v1' || !ivRaw || !tagRaw || !ciphertextRaw) throw new Error('Invalid encrypted MFA secret.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', config.adminMfaEncryptionKey, Buffer.from(ivRaw, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagRaw, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextRaw, 'base64url')), decipher.final()]).toString('utf8');
}

function totpCodeAtCounter(secret: string, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac('sha1', base32Decode(secret)).update(message).digest();
  const position = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[position] & 0x7f) << 24)
    | ((digest[position + 1] & 0xff) << 16)
    | ((digest[position + 2] & 0xff) << 8)
    | (digest[position + 3] & 0xff);
  return String(binary % (10 ** TOTP_DIGITS)).padStart(TOTP_DIGITS, '0');
}

/** Generate a standard six-digit RFC 6238 TOTP value for test vectors and local verification. */
export function generateAdminTotpCode(secret: string, nowMs = Date.now()): string {
  const counter = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
  return totpCodeAtCounter(secret, counter);
}

function totpCounterForCode(secret: string, code: string, nowMs = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
  for (let offset = -TOTP_WINDOW; offset <= TOTP_WINDOW; offset += 1) {
    const counter = current + offset;
    if (counter < 0) continue;
    const expected = totpCodeAtCounter(secret, counter);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return counter;
  }
  return null;
}

export function signAdminMfaChallenge(userId: number, tokenVersion: number, purpose: AdminMfaChallengePurpose): string {
  return jwt.sign(
    {uid: userId, tv: tokenVersion, purpose, tokenType: 'admin_mfa_challenge'},
    config.jwtSecret,
    {expiresIn: CHALLENGE_TTL, issuer: 'al-bazar-admin-mfa', audience: 'al-bazar-control'}
  );
}

export function verifyAdminMfaChallenge(token: string | undefined): AdminMfaChallenge | null {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, config.jwtSecret, {
      issuer: 'al-bazar-admin-mfa',
      audience: 'al-bazar-control',
    }) as jwt.JwtPayload & Record<string, unknown>;
    if (
      decoded.tokenType !== 'admin_mfa_challenge' ||
      typeof decoded.uid !== 'number' || !Number.isInteger(decoded.uid) || decoded.uid <= 0 ||
      typeof decoded.tv !== 'number' || !Number.isInteger(decoded.tv) || decoded.tv < 1 ||
      (decoded.purpose !== 'verify' && decoded.purpose !== 'enroll')
    ) return null;
    return {
      uid: Number(decoded.uid),
      tv: Number(decoded.tv),
      purpose: decoded.purpose,
      tokenType: 'admin_mfa_challenge',
    };
  } catch {
    return null;
  }
}

export function isAdminMfaEnabled(userId: number): boolean {
  const row = db.prepare('SELECT enabled_at FROM admin_mfa WHERE user_id = ?').get(userId) as {enabled_at: string | null} | undefined;
  return Boolean(row?.enabled_at);
}

export function beginAdminMfaEnrollment(userId: number, nowMs = Date.now()): {secret: string; otpauthUrl: string; expiresAt: string} {
  const account = db.prepare("SELECT email FROM users WHERE id = ? AND role IN ('admin', 'staff') AND is_blocked = 0").get(userId) as {email: string | null} | undefined;
  if (!account) throw new Error('Administrator account is unavailable.');
  if (isAdminMfaEnabled(userId)) throw new Error('Multi-factor authentication is already enabled.');

  const secret = base32Encode(crypto.randomBytes(20));
  const expiresAt = new Date(nowMs + ENROLLMENT_TTL_MS).toISOString();
  db.prepare(
    `INSERT INTO admin_mfa (user_id, pending_secret_enc, pending_expires_at, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       pending_secret_enc = excluded.pending_secret_enc,
       pending_expires_at = excluded.pending_expires_at,
       updated_at = excluded.updated_at`
  ).run(userId, encryptSecret(secret), expiresAt, new Date(nowMs).toISOString());

  const label = `Al Bazar:${account.email || `admin-${userId}`}`;
  const otpauthUrl = `otpauth://totp/${encodeURIComponent(label)}?secret=${secret}&issuer=Al%20Bazar&algorithm=SHA1&digits=6&period=30`;
  return {secret, otpauthUrl, expiresAt};
}

export function verifyAndEnableAdminMfa(userId: number, code: string, nowMs = Date.now()): string[] | null {
  const row = db.prepare(
    `SELECT pending_secret_enc, pending_expires_at
     FROM admin_mfa WHERE user_id = ?`
  ).get(userId) as {pending_secret_enc: string | null; pending_expires_at: string | null} | undefined;
  if (!row?.pending_secret_enc || !row.pending_expires_at || Date.parse(row.pending_expires_at) <= nowMs) return null;

  const secret = decryptSecret(row.pending_secret_enc);
  const counter = totpCounterForCode(secret, code, nowMs);
  if (counter === null) return null;

  const recoveryCodes = Array.from({length: 10}, () => crypto.randomBytes(16).toString('hex').toUpperCase());
  const hashes = recoveryCodes.map((value) => crypto.createHash('sha256').update(value).digest('hex'));
  const enabledAt = new Date(nowMs).toISOString();
  const update = db.prepare(
    `UPDATE admin_mfa
     SET secret_enc = ?, pending_secret_enc = NULL, pending_expires_at = NULL,
         enabled_at = ?, recovery_codes_hashes = ?, last_totp_counter = ?, updated_at = ?
     WHERE user_id = ? AND pending_secret_enc = ? AND pending_expires_at > ? AND enabled_at IS NULL`
  ).run(encryptSecret(secret), enabledAt, JSON.stringify(hashes), counter, enabledAt, userId, row.pending_secret_enc, enabledAt);
  if (update.changes !== 1) return null;
  return recoveryCodes;
}

export function verifyAdminMfaCode(userId: number, code: string, nowMs = Date.now()): 'totp' | 'recovery' | null {
  const row = db.prepare(
    `SELECT secret_enc, recovery_codes_hashes, last_totp_counter, enabled_at
     FROM admin_mfa WHERE user_id = ?`
  ).get(userId) as {secret_enc: string | null; recovery_codes_hashes: string; last_totp_counter: number; enabled_at: string | null} | undefined;
  if (!row?.enabled_at || !row.secret_enc) return null;

  if (/^\d{6}$/.test(code)) {
    const counter = totpCounterForCode(decryptSecret(row.secret_enc), code, nowMs);
    if (counter === null || counter <= row.last_totp_counter) return null;
    const update = db.prepare(
      `UPDATE admin_mfa SET last_totp_counter = ?, updated_at = ?
       WHERE user_id = ? AND enabled_at IS NOT NULL AND last_totp_counter < ?`
    ).run(counter, new Date(nowMs).toISOString(), userId, counter);
    return update.changes === 1 ? 'totp' : null;
  }

  const normalized = code.trim().toUpperCase().replace(/[-\s]/g, '');
  if (!/^[A-F0-9]{32}$/.test(normalized)) return null;
  const candidateHash = crypto.createHash('sha256').update(normalized).digest('hex');
  let hashes: string[];
  try { hashes = JSON.parse(row.recovery_codes_hashes || '[]'); } catch { hashes = []; }
  if (!Array.isArray(hashes)) return null;
  const matchIndex = hashes.findIndex((hash) =>
    typeof hash === 'string' && /^[a-f0-9]{64}$/i.test(hash) &&
    crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidateHash, 'hex'))
  );
  if (matchIndex < 0) return null;
  hashes.splice(matchIndex, 1);
  const update = db.prepare(
    `UPDATE admin_mfa SET recovery_codes_hashes = ?, updated_at = ?
     WHERE user_id = ? AND recovery_codes_hashes = ?`
  ).run(JSON.stringify(hashes), new Date(nowMs).toISOString(), userId, row.recovery_codes_hashes);
  return update.changes === 1 ? 'recovery' : null;
}

export function getAdminMfaRecoveryCount(userId: number): number {
  const row = db.prepare('SELECT recovery_codes_hashes FROM admin_mfa WHERE user_id = ? AND enabled_at IS NOT NULL').get(userId) as {recovery_codes_hashes: string} | undefined;
  if (!row) return 0;
  try {
    const parsed = JSON.parse(row.recovery_codes_hashes || '[]');
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch { return 0; }
}

export function resetAdminMfa(userId: number): boolean {
  const result = db.prepare('DELETE FROM admin_mfa WHERE user_id = ?').run(userId);
  return result.changes > 0;
}
