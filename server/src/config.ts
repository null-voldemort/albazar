import crypto from 'crypto';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

function resolveRootDir(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'package.json'))) {
    return cwd;
  }
  return path.resolve(cwd);
}

export const ROOT_DIR = resolveRootDir();

dotenv.config({path: path.join(ROOT_DIR, '.env')});

const nodeEnv = process.env.NODE_ENV || 'development';
if (!['development', 'test', 'production'].includes(nodeEnv)) {
  throw new Error('NODE_ENV must be development, test, or production.');
}
const isProd = nodeEnv === 'production';
const rawJwtSecret = (process.env.JWT_SECRET || '').trim();
const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
const adminPassword = process.env.ADMIN_PASSWORD || '';
const setupToken = process.env.SETUP_TOKEN?.trim() || '';
const rawAdminMfaEncryptionKey = (process.env.ADMIN_MFA_ENCRYPTION_KEY || '').trim();

if (Boolean(adminEmail) !== Boolean(adminPassword)) {
  throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must either both be set or both be empty.');
}
if (adminPassword && (adminPassword.length < 12 || !/[A-Za-z]/.test(adminPassword) || !/\d/.test(adminPassword))) {
  throw new Error('ADMIN_PASSWORD must be at least 12 characters and include a letter and a number.');
}
if (setupToken && Buffer.byteLength(setupToken, 'utf8') < 32) {
  throw new Error('SETUP_TOKEN must contain at least 32 bytes when configured.');
}
if (rawAdminMfaEncryptionKey && !/^[a-fA-F0-9]{64}$/.test(rawAdminMfaEncryptionKey)) {
  throw new Error('ADMIN_MFA_ENCRYPTION_KEY must be exactly 64 hexadecimal characters (32 random bytes).');
}
if (isProd && !rawAdminMfaEncryptionKey) {
  throw new Error('ADMIN_MFA_ENCRYPTION_KEY is required in production to encrypt administrator authenticator secrets.');
}
if (isProd && rawJwtSecret.length < 32) {
  console.error(
    '[FATAL] In production, JWT_SECRET must be set in .env and be at least 32 characters long.'
  );
  process.exit(1);
}

const fallbackDevJwtSecret = crypto.randomBytes(32).toString('hex');
const adminMfaEncryptionKey = rawAdminMfaEncryptionKey
  ? Buffer.from(rawAdminMfaEncryptionKey, 'hex')
  : crypto.createHash('sha256').update(`al-bazar-non-production-mfa:${rawJwtSecret || 'local-development-only'}`).digest();

const rawCookieSecure = (process.env.COOKIE_SECURE || 'auto').trim().toLowerCase();
const cookieSecure: 'auto' | 'true' | 'false' =
  rawCookieSecure === 'true'
    ? 'true'
    : rawCookieSecure === 'false'
    ? 'false'
    : 'auto';

const parsedPort = Number(process.env.PORT || 3000);
if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? '1');
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
  throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 5.');
}
const assetPublicBaseUrl = (process.env.ASSET_PUBLIC_BASE_URL || '').trim().replace(/\/$/, '');
function optionalHttpsUrl(name: string): string {
  const raw = (process.env[name] || '').trim();
  if (!raw) return '';
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new Error(`${name} must be a valid HTTPS URL.`); }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash) {
    if (!isProd && parsed.protocol === 'http:' && parsed.hostname === 'localhost' && !parsed.username && !parsed.password && !parsed.search && !parsed.hash) return raw;
    throw new Error(`${name} must be an HTTPS URL without credentials, query parameters, or fragments.`);
  }
  return raw;
}

function optionalWebhookSecret(name: string): string {
  const raw = (process.env[name] || '').trim();
  if (raw && Buffer.byteLength(raw, 'utf8') < 32) throw new Error(`${name} must contain at least 32 characters when configured.`);
  return raw;
}
const emailApiUrl = optionalHttpsUrl('EMAIL_API_URL');
const smsApiUrl = optionalHttpsUrl('SMS_API_URL');
const paymentWebhookSecret = optionalWebhookSecret('PAYMENT_WEBHOOK_SECRET');
const shipmentWebhookSecret = optionalWebhookSecret('SHIPMENT_WEBHOOK_SECRET');

function optionalExactOrigin(name: string): string {
  const raw = (process.env[name] || '').trim();
  if (!raw) return '';
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new Error(`${name} must be an exact origin URL.`); }
  if (
    !['https:', ...(isProd ? [] : ['http:'])].includes(parsed.protocol) ||
    !parsed.hostname || parsed.username || parsed.password ||
    parsed.pathname !== '/' || parsed.search || parsed.hash ||
    raw !== parsed.origin
  ) {
    throw new Error(`${name} must be an exact ${isProd ? 'HTTPS ' : ''}origin without a path, credentials, query, or fragment.`);
  }
  return parsed.origin;
}

// This is the one dedicated browser origin allowed to call privileged admin APIs.
// Keep it separate from the general public CORS allow-list.
const controlOrigin = optionalExactOrigin('CONTROL_ORIGIN');

function optionalCredential(name: string): string {
  return (process.env[name] || '').replace(/\\n/g, '\n').trim();
}

function optionalGatewayBaseUrl(name: string): string {
  const raw = optionalCredential(name);
  if (!raw) return '';
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new Error(`${name} must be a valid HTTPS URL.`); }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(`${name} must be an HTTPS URL without credentials, query parameters, or fragments.`);
  }
  return raw.replace(/\/$/, '');
}

const evidenceUploadsEnabled = process.env.EVIDENCE_UPLOADS_ENABLED === 'true';
const evidenceClamavHost = (process.env.EVIDENCE_CLAMAV_HOST || '').trim();
const evidenceClamavPort = Number(process.env.EVIDENCE_CLAMAV_PORT || 3310);
const evidenceClamavTimeoutMs = Number(process.env.EVIDENCE_CLAMAV_TIMEOUT_MS || 15000);
const evidenceRetentionDays = Number(process.env.EVIDENCE_RETENTION_DAYS || 365);
if (evidenceClamavHost && (!/^[A-Za-z0-9.-]+$/.test(evidenceClamavHost) || evidenceClamavHost.length > 253)) {
  throw new Error('EVIDENCE_CLAMAV_HOST must be a DNS hostname or IPv4 address without a URL scheme.');
}
if (!Number.isInteger(evidenceClamavPort) || evidenceClamavPort < 1 || evidenceClamavPort > 65535) {
  throw new Error('EVIDENCE_CLAMAV_PORT must be an integer between 1 and 65535.');
}
if (!Number.isInteger(evidenceClamavTimeoutMs) || evidenceClamavTimeoutMs < 1000 || evidenceClamavTimeoutMs > 60000) {
  throw new Error('EVIDENCE_CLAMAV_TIMEOUT_MS must be an integer between 1000 and 60000.');
}
if (!Number.isInteger(evidenceRetentionDays) || evidenceRetentionDays < 30 || evidenceRetentionDays > 3650) {
  throw new Error('EVIDENCE_RETENTION_DAYS must be an integer between 30 and 3650.');
}
if (evidenceUploadsEnabled && !evidenceClamavHost) {
  throw new Error('EVIDENCE_UPLOADS_ENABLED=true requires EVIDENCE_CLAMAV_HOST; unscanned evidence uploads are prohibited.');
}

const paymentGateways = {
  bkash: {
    requestedEnabled: process.env.PAYMENT_BKASH_ENABLED === 'true',
    baseUrl: optionalGatewayBaseUrl('PAYMENT_BKASH_BASE_URL'),
    appKey: optionalCredential('PAYMENT_BKASH_APP_KEY'),
    appSecret: optionalCredential('PAYMENT_BKASH_APP_SECRET'),
    username: optionalCredential('PAYMENT_BKASH_USERNAME'),
    password: optionalCredential('PAYMENT_BKASH_PASSWORD'),
    callbackUrl: optionalHttpsUrl('PAYMENT_BKASH_CALLBACK_URL'),
  },
  nagad: {
    requestedEnabled: process.env.PAYMENT_NAGAD_ENABLED === 'true',
    baseUrl: optionalGatewayBaseUrl('PAYMENT_NAGAD_BASE_URL'),
    merchantId: optionalCredential('PAYMENT_NAGAD_MERCHANT_ID'),
    merchantPrivateKey: optionalCredential('PAYMENT_NAGAD_MERCHANT_PRIVATE_KEY'),
    pgPublicKey: optionalCredential('PAYMENT_NAGAD_PG_PUBLIC_KEY'),
    callbackUrl: optionalHttpsUrl('PAYMENT_NAGAD_CALLBACK_URL'),
  },
};
const smsApiKey = (process.env.SMS_API_KEY || '').trim();
const emailApiKey = (process.env.EMAIL_API_KEY || '').trim();
if (Boolean(emailApiUrl) !== Boolean(emailApiKey)) throw new Error('EMAIL_API_URL and EMAIL_API_KEY must be configured together.');
if (Boolean(smsApiUrl) !== Boolean(smsApiKey)) throw new Error('SMS_API_URL and SMS_API_KEY must be configured together.');

if (assetPublicBaseUrl) {
  let parsedAssetUrl: URL;
  try { parsedAssetUrl = new URL(assetPublicBaseUrl); } catch { throw new Error('ASSET_PUBLIC_BASE_URL must be a valid HTTPS URL.'); }
  if (parsedAssetUrl.protocol !== 'https:' || !parsedAssetUrl.hostname || parsedAssetUrl.username || parsedAssetUrl.password || parsedAssetUrl.search || parsedAssetUrl.hash) {
    throw new Error('ASSET_PUBLIC_BASE_URL must be an HTTPS URL without credentials, query parameters, or fragments.');
  }
}

export const config = {
  port: parsedPort,
  trustProxyHops,
  assetPublicBaseUrl,
  emailApiUrl,
  emailApiKey,
  smsApiUrl,
  smsApiKey,
  smsSenderId: (process.env.SMS_SENDER_ID || 'ALBAZAR').trim().slice(0, 20),
  paymentWebhookSecret,
  shipmentWebhookSecret,
  paymentGateways,
  evidenceUploadsEnabled,
  evidenceClamavHost,
  evidenceClamavPort,
  evidenceClamavTimeoutMs,
  evidenceRetentionDays,
  webhookMaxSkewSeconds: Math.min(900, Math.max(60, Number(process.env.WEBHOOK_MAX_SKEW_SECONDS || 300) || 300)),
  nodeEnv,
  isProd,
  jwtSecret: rawJwtSecret.length >= 16 ? rawJwtSecret : fallbackDevJwtSecret,
  corsOrigin: process.env.CORS_ORIGIN?.trim() || '',
  controlOrigin,
  cookieSecure,
  adminEmail,
  adminPassword,
  setupToken,
  dbPath: process.env.DB_PATH
    ? path.resolve(ROOT_DIR, process.env.DB_PATH)
    : path.join(ROOT_DIR, 'storage', 'data', 'albazar.db'),
  backupsDir: process.env.BACKUPS_DIR ? path.resolve(ROOT_DIR, process.env.BACKUPS_DIR) : path.join(ROOT_DIR, 'storage', 'backups'),
  uploadsDir: process.env.UPLOADS_DIR ? path.resolve(ROOT_DIR, process.env.UPLOADS_DIR) : path.join(ROOT_DIR, 'storage', 'uploads'),
  evidenceDir: process.env.EVIDENCE_PRIVATE_DIR ? path.resolve(ROOT_DIR, process.env.EVIDENCE_PRIVATE_DIR) : path.join(ROOT_DIR, 'storage', 'evidence'),
  clientDir: path.join(ROOT_DIR, 'client'),
  distDir: path.join(ROOT_DIR, 'build', 'client'),
  srcAssetsDir: path.join(ROOT_DIR, 'src', 'assets'),
  customerCookieName: 'albazar_token',
  adminCookieName: 'albazar_admin_token',
  adminMfaChallengeCookieName: 'albazar_admin_mfa_challenge',
  adminMfaEncryptionKey,
  sellerCookieName: 'albazar_seller_token',
};
