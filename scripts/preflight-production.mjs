#!/usr/bin/env node
/**
 * Fail-closed production deployment preflight.
 * This validates release artifacts, environment settings and persistent storage
 * without opening the database or making any provider/network requests.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import dotenv from 'dotenv';
import {isSupportedProductionNodeVersion} from './runtime-policy.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.NODE_ENV = 'production';
dotenv.config({path: path.join(ROOT_DIR, '.env')});

const errors = [];
const warnings = [];
const info = [];
const fail = (message) => errors.push(message);
const warn = (message) => warnings.push(message);
const env = (name) => String(process.env[name] ?? '').trim();
const isTruthy = (value) => ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
const isWithin = (candidate, parent) => {
  const relative = path.relative(parent, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

function resolveConfiguredPath(name, fallback) {
  const raw = env(name) || fallback;
  return path.resolve(ROOT_DIR, raw);
}

function validateHttpsUrl(value, label, {allowPath = false} = {}) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash) {
      fail(`${label} must be an HTTPS URL without credentials, query parameters or fragments.`);
      return null;
    }
    if (!allowPath && parsed.pathname !== '/') {
      fail(`${label} must be an origin only; remove its path.`);
      return null;
    }
    return parsed;
  } catch {
    fail(`${label} must be a valid HTTPS URL.`);
    return null;
  }
}

function checkWritableDirectory(directory, label) {
  try {
    fs.mkdirSync(directory, {recursive: true, mode: 0o700});
    fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK);
    const probe = path.join(directory, `.albazar-preflight-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
    fs.writeFileSync(probe, 'ok', {flag: 'wx', mode: 0o600});
    fs.unlinkSync(probe);
    try { fs.chmodSync(directory, 0o700); } catch { /* Windows and some managed hosts do not support POSIX modes. */ }
    info.push(`${label}: writable`);
    return fs.realpathSync(directory);
  } catch (error) {
    fail(`${label} is not writable (${String(error?.message || error).slice(0, 180)}).`);
    return path.resolve(directory);
  }
}

function checkPrivateFilePath(filePath, label) {
  const directory = checkWritableDirectory(path.dirname(filePath), `${label} directory`);
  if (fs.existsSync(filePath)) {
    try {
      const stat = fs.lstatSync(filePath);
      if (!stat.isFile() || stat.isSymbolicLink()) fail(`${label} must be a regular file, not a directory or symbolic link.`);
      fs.accessSync(filePath, fs.constants.R_OK | fs.constants.W_OK);
      try { fs.chmodSync(filePath, 0o600); } catch { /* Best effort on non-POSIX hosts. */ }
    } catch (error) {
      fail(`${label} cannot be accessed (${String(error?.message || error).slice(0, 180)}).`);
    }
  }
  return {path: filePath, directory};
}

// Runtime and bootstrap secrets.
if (!isSupportedProductionNodeVersion(process.versions.node)) {
  // Explicit, exact-version override for hosts (e.g. cPanel) that have not yet shipped the
  // December 2026 patched Node releases. It only applies to the exact version named, so it
  // stops working automatically as soon as the host upgrades Node.
  if (env('ALLOW_UNPATCHED_NODE') === process.versions.node) {
    warn(`Running on Node.js ${process.versions.node}, which is older than the patched floors (22.24.0+, 24.24.0+, 26.15.0+). ALLOW_UNPATCHED_NODE is set; upgrade Node as soon as your host offers it.`);
  } else {
    fail(`Use a patched supported Node.js LTS release: 22.24.0+, 24.24.0+, or 26.15.0+. Found ${process.versions.node}. (Hosts without a patched release yet can set ALLOW_UNPATCHED_NODE=${process.versions.node} as a temporary override.)`);
  }
}
if (env('NODE_ENV') && env('NODE_ENV') !== 'production') fail('NODE_ENV must be production when starting the production release.');

const jwtSecret = env('JWT_SECRET');
if (Buffer.byteLength(jwtSecret, 'utf8') < 32 || /^(change.?me|your.?secret|secret|password|example)/i.test(jwtSecret)) {
  fail('JWT_SECRET must be a unique, random secret containing at least 32 bytes.');
}

const adminEmail = env('ADMIN_EMAIL');
const adminPassword = String(process.env.ADMIN_PASSWORD ?? '');
const setupToken = env('SETUP_TOKEN');
if (Boolean(adminEmail) !== Boolean(adminPassword)) fail('ADMIN_EMAIL and ADMIN_PASSWORD must either both be set or both be empty.');
if (adminEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) fail('ADMIN_EMAIL must be a valid email address.');
if (adminPassword && (adminPassword.length < 12 || !/[A-Za-z]/.test(adminPassword) || !/\d/.test(adminPassword))) {
  fail('ADMIN_PASSWORD must be at least 12 characters and include a letter and a number.');
}
if (setupToken && Buffer.byteLength(setupToken, 'utf8') < 32) fail('SETUP_TOKEN must contain at least 32 bytes when configured.');
const adminMfaEncryptionKey = env('ADMIN_MFA_ENCRYPTION_KEY');
if (!/^[a-fA-F0-9]{64}$/.test(adminMfaEncryptionKey)) fail('ADMIN_MFA_ENCRYPTION_KEY must be exactly 64 hexadecimal characters (32 random bytes).');

const cookieSecure = (env('COOKIE_SECURE') || 'auto').toLowerCase();
if (!['auto', 'true', 'false'].includes(cookieSecure)) fail('COOKIE_SECURE must be auto, true or false.');
if (cookieSecure === 'false') fail('COOKIE_SECURE=false is not allowed in production. Use true or auto behind a correctly configured HTTPS proxy.');

const port = Number(env('PORT') || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) fail('PORT must be an integer between 1 and 65535.');
const proxyHops = Number(env('TRUST_PROXY_HOPS') || 1);
if (!Number.isInteger(proxyHops) || proxyHops < 0 || proxyHops > 5) fail('TRUST_PROXY_HOPS must be an integer between 0 and 5.');

// Exact allowed origins only: a path, wildcard or insecure origin is not accepted.
const corsOrigins = env('CORS_ORIGIN').split(',').map((value) => value.trim()).filter(Boolean);
for (const origin of corsOrigins) {
  const parsedOrigin = validateHttpsUrl(origin, 'Each CORS_ORIGIN entry');
  if (parsedOrigin && origin !== parsedOrigin.origin) fail('Each CORS_ORIGIN entry must be an exact origin without a trailing slash or path.');
}
if (new Set(corsOrigins).size !== corsOrigins.length) fail('CORS_ORIGIN contains duplicate entries.');

// The Control frontend is a separate production origin. Refuse to start with
// an absent, wildcard, HTTP, or path-bearing origin so admin CORS/CSRF cannot
// silently become misconfigured during a cPanel release.
const controlOrigin = env('CONTROL_ORIGIN');
const parsedControlOrigin = validateHttpsUrl(controlOrigin, 'CONTROL_ORIGIN');
if (parsedControlOrigin && controlOrigin !== parsedControlOrigin.origin) {
  fail('CONTROL_ORIGIN must be an exact HTTPS origin without a trailing slash or path.');
}

// Optional outbound integrations must be configured in pairs.
for (const [urlName, keyName] of [['EMAIL_API_URL', 'EMAIL_API_KEY'], ['SMS_API_URL', 'SMS_API_KEY']]) {
  const url = env(urlName);
  const key = env(keyName);
  if (Boolean(url) !== Boolean(key)) fail(`${urlName} and ${keyName} must be configured together.`);
  if (url) validateHttpsUrl(url, urlName, {allowPath: true});
}
for (const secretName of ['PAYMENT_WEBHOOK_SECRET', 'SHIPMENT_WEBHOOK_SECRET']) {
  const value = env(secretName);
  if (value && Buffer.byteLength(value, 'utf8') < 32) fail(`${secretName} must contain at least 32 bytes when configured.`);
}

// Wallet slots are intentionally disabled until native provider adapters and the full
// checkout/callback/ledger flow have passed merchant sandbox verification.
for (const gateway of ['BKASH', 'NAGAD']) {
  if (isTruthy(env(`PAYMENT_${gateway}_ENABLED`))) {
    fail(`PAYMENT_${gateway}_ENABLED cannot be true: its provider-native checkout and settlement flow is not production-integrated yet.`);
  }
}

const dbPath = resolveConfiguredPath('DB_PATH', path.join('storage', 'data', 'albazar.db'));
const backupsDir = resolveConfiguredPath('BACKUPS_DIR', path.join('storage', 'backups'));
const uploadsDir = resolveConfiguredPath('UPLOADS_DIR', path.join('storage', 'uploads'));
const evidenceDir = resolveConfiguredPath('EVIDENCE_PRIVATE_DIR', path.join('storage', 'evidence'));
const distDir = path.join(ROOT_DIR, 'build', 'client');
const serverDistDir = path.join(ROOT_DIR, 'build', 'server');
const publicDir = path.join(ROOT_DIR, 'public');
const sourceAssetsDir = path.join(ROOT_DIR, 'src', 'assets');
const storageDriver = (env('STORAGE_DRIVER') || 'local').toLowerCase();
if (storageDriver !== 'local') fail(`STORAGE_DRIVER '${storageDriver}' is not installed; configure 'local' until a reviewed object-storage adapter is added.`);
const publicBaseUrl = env('ASSET_PUBLIC_BASE_URL');
if (publicBaseUrl) validateHttpsUrl(publicBaseUrl, 'ASSET_PUBLIC_BASE_URL', {allowPath: true});

const dbLocation = checkPrivateFilePath(dbPath, 'DB_PATH');
const dbPhysicalPath = path.join(dbLocation.directory, path.basename(dbLocation.path));
const hasBootstrapCredentials = Boolean(adminEmail && adminPassword);
const hasSetupToken = Buffer.byteLength(setupToken, 'utf8') >= 32;
if (!hasBootstrapCredentials && !hasSetupToken) {
  if (!fs.existsSync(dbPath)) {
    fail('No existing database or administrator bootstrap credentials found. Configure ADMIN_EMAIL + ADMIN_PASSWORD or SETUP_TOKEN before first production startup.');
  } else {
    warn('No bootstrap token is configured. Startup will proceed only if the existing database already contains a primary administrator; the database bootstrap guard enforces this after migrations.');
  }
}
const backupsReal = checkWritableDirectory(backupsDir, 'BACKUPS_DIR');
const uploadsReal = checkWritableDirectory(uploadsDir, 'UPLOADS_DIR');
const evidenceEnabled = env('EVIDENCE_UPLOADS_ENABLED') === 'true';
const evidenceReal = checkWritableDirectory(evidenceDir, 'EVIDENCE_PRIVATE_DIR');
if (evidenceEnabled) {
  const clamavHost = env('EVIDENCE_CLAMAV_HOST');
  const clamavPort = Number(env('EVIDENCE_CLAMAV_PORT') || 3310);
  const clamavTimeout = Number(env('EVIDENCE_CLAMAV_TIMEOUT_MS') || 15000);
  if (!/^[A-Za-z0-9.-]{1,253}$/.test(clamavHost)) fail('EVIDENCE_UPLOADS_ENABLED=true requires EVIDENCE_CLAMAV_HOST to be a DNS hostname or IPv4 address.');
  if (!Number.isInteger(clamavPort) || clamavPort < 1 || clamavPort > 65535) fail('EVIDENCE_CLAMAV_PORT must be an integer between 1 and 65535.');
  if (!Number.isInteger(clamavTimeout) || clamavTimeout < 1000 || clamavTimeout > 60000) fail('EVIDENCE_CLAMAV_TIMEOUT_MS must be between 1000 and 60000.');
}
const evidenceRetention = Number(env('EVIDENCE_RETENTION_DAYS') || 365);
if (!Number.isInteger(evidenceRetention) || evidenceRetention < 30 || evidenceRetention > 3650) fail('EVIDENCE_RETENTION_DAYS must be an integer between 30 and 3650.');

// Database and backups are private data. They must never overlap the files served
// by Express or the public upload mount.
for (const [label, target] of [['DB_PATH', dbPhysicalPath], ['BACKUPS_DIR', backupsReal]]) {
  if (isWithin(target, distDir) || isWithin(target, publicDir) || isWithin(target, sourceAssetsDir) || isWithin(target, uploadsReal)) {
    fail(`${label} resolves inside a public/static directory. Move private database and backup data outside build/, public/, src/assets/ and UPLOADS_DIR.`);
  }
}
if (isWithin(evidenceReal, uploadsReal) || isWithin(uploadsReal, evidenceReal) || isWithin(evidenceReal, distDir) || isWithin(evidenceReal, publicDir) || isWithin(evidenceReal, sourceAssetsDir)) {
  fail('EVIDENCE_PRIVATE_DIR must be private and separate from UPLOADS_DIR, build/, public/ and src/assets/.');
}
if (isWithin(evidenceReal, backupsReal) || isWithin(backupsReal, evidenceReal)) {
  fail('EVIDENCE_PRIVATE_DIR and BACKUPS_DIR must be separate storage locations.');
}
if (isWithin(evidenceReal, dbLocation.directory) || isWithin(dbLocation.directory, evidenceReal)) {
  warn('EVIDENCE_PRIVATE_DIR and DB_PATH share a parent storage area; ensure they are backed up and restored together.');
}
if (isWithin(dbPhysicalPath, backupsReal)) {
  fail('DB_PATH must not be stored inside BACKUPS_DIR. Keep the live database and verified backup snapshots separate.');
}
if (isWithin(uploadsReal, distDir) || isWithin(uploadsReal, publicDir) || isWithin(uploadsReal, sourceAssetsDir)) {
  fail('UPLOADS_DIR must be outside build/, public/ and src/assets/ so new builds cannot expose or delete uploaded files.');
}

// Both outputs are required because the production process does not compile on startup.
for (const artifact of [path.join(distDir, 'index.html'), path.join(serverDistDir, 'index.js')]) {
  if (!fs.existsSync(artifact) || !fs.statSync(artifact).isFile()) fail(`Required production build artifact is missing: ${path.relative(ROOT_DIR, artifact)}. Run npm run build first.`);
}

const envFile = path.join(ROOT_DIR, '.env');
if (fs.existsSync(envFile)) {
  try {
    const mode = fs.statSync(envFile).mode & 0o777;
    if (process.platform !== 'win32' && (mode & 0o077) !== 0) warn('.env is readable by group/other users; restrict it to the application owner (chmod 600 .env).');
  } catch { /* Do not block startup for an unavailable mode query. */ }
}

for (const warning of warnings) console.warn(`WARN  ${warning}`);
if (errors.length) {
  for (const error of errors) console.error(`FAIL  ${error}`);
  console.error(`\nProduction preflight failed with ${errors.length} error(s). No server was started.`);
  process.exit(1);
}

console.log('Al Bazar production preflight passed.');
console.log(`Node.js ${process.versions.node} · port ${port} · trusted proxy hops ${proxyHops} · cookie security ${cookieSecure}`);
for (const line of info) console.log(`OK    ${line}`);
console.log('OK    build artifacts present');
console.log('OK    payment wallet gateways remain disabled until provider-native integration is verified');
console.log(`OK    private trust evidence uploads ${evidenceEnabled ? 'enabled with ClamAV configured' : 'disabled until ClamAV is configured'}`);
