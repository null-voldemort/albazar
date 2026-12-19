import fs from 'fs';
import path from 'path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import {config} from '../config.ts';
import db from '../db/database.ts';
import {enqueueJob, hasPendingJob} from './jobs.ts';

function getBackupSetting(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as {value: string} | undefined;
  return row?.value ?? fallback;
}

function getBackupRetentionCount(): number {
  const configured = Number(getBackupSetting('backup_retention_count', '14'));
  return Number.isInteger(configured) ? Math.max(1, Math.min(90, configured)) : 14;
}

export interface BackupEntry {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

function evidenceSnapshotDirectory(filename: string): string {
  const evidenceName = filename.replace(/\.db$/, '.evidence');
  const resolved = path.resolve(config.backupsDir, evidenceName);
  if (!resolved.startsWith(path.resolve(config.backupsDir) + path.sep)) throw new Error('Invalid evidence snapshot destination.');
  return resolved;
}

function evidenceBlobDirectory(): string {
  const root = path.resolve(config.backupsDir, 'evidence-objects');
  if (!root.startsWith(path.resolve(config.backupsDir) + path.sep)) throw new Error('Invalid evidence backup blob directory.');
  fs.mkdirSync(root, {recursive: true, mode: 0o700});
  const stat = fs.lstatSync(root);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Evidence backup blob directory must be a private real directory.');
  try { fs.chmodSync(root, 0o700); } catch { /* Managed hosts may not support POSIX modes. */ }
  return fs.realpathSync(root);
}

function ensureEvidenceBackupBlob(hash: string, body: Buffer): void {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('Evidence backup encountered an invalid SHA-256 digest.');
  const root = evidenceBlobDirectory();
  const destination = path.resolve(root, hash);
  if (!destination.startsWith(root + path.sep)) throw new Error('Evidence backup blob path escaped its private root.');

  const verifyExisting = () => {
    const stat = fs.lstatSync(destination);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== body.byteLength) {
      throw new Error(`Evidence backup blob ${hash} is not a valid regular file.`);
    }
    const existingHash = crypto.createHash('sha256').update(fs.readFileSync(destination)).digest('hex');
    if (existingHash !== hash) throw new Error(`Evidence backup blob checksum mismatch for ${hash}.`);
  };
  if (fs.existsSync(destination)) { verifyExisting(); return; }

  // Use an exclusive temporary file followed by an atomic hard-link creation.
  // The blob is a separate inode from live evidence; future retention/deletion
  // cannot mutate or remove the backup copy. The link only makes publication
  // atomic inside the private backup filesystem.
  const temporary = path.join(root, `${hash}.tmp-${process.pid}-${Date.now()}-${crypto.randomUUID()}`);
  fs.writeFileSync(temporary, body, {flag: 'wx', mode: 0o600});
  try {
    try { fs.linkSync(temporary, destination); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      verifyExisting();
    }
  } finally {
    fs.unlinkSync(temporary);
  }
  verifyExisting();
}

function createEvidenceSnapshot(databaseSnapshot: Database.Database, filename: string): void {
  const destination = evidenceSnapshotDirectory(filename);
  const temporary = `${destination}.tmp-${process.pid}-${Date.now()}`;
  fs.mkdirSync(temporary, {recursive: false, mode: 0o700});
  try {
    const rows = databaseSnapshot.prepare(
      `SELECT object_key, sha256, size_bytes FROM trust_evidence_files
       WHERE status = 'available' ORDER BY id ASC`
    ).all() as Array<{object_key: string; sha256: string; size_bytes: number}>;
    const root = path.resolve(config.evidenceDir);
    fs.mkdirSync(root, {recursive: true, mode: 0o700});
    const rootReal = fs.realpathSync(root);
    const files: Array<{objectKey: string; sha256: string; sizeBytes: number}> = [];
    for (const row of rows) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.object_key)) {
        throw new Error('Evidence backup encountered an invalid private object key.');
      }
      const source = path.resolve(rootReal, row.object_key);
      if (!source.startsWith(rootReal + path.sep)) throw new Error('Evidence backup path escaped its private storage root.');
      const stat = fs.lstatSync(source);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== Number(row.size_bytes)) {
        throw new Error(`Evidence backup could not verify private object ${row.object_key}.`);
      }
      const body = fs.readFileSync(source);
      const digest = crypto.createHash('sha256').update(body).digest('hex');
      if (digest !== row.sha256) throw new Error(`Evidence backup checksum mismatch for ${row.object_key}.`);
      ensureEvidenceBackupBlob(digest, body);
      files.push({objectKey: row.object_key, sha256: digest, sizeBytes: body.byteLength});
    }
    const manifest = {
      format: 'al-bazar-private-evidence-snapshot-v1',
      databaseBackup: filename,
      createdAt: new Date().toISOString(),
      fileCount: files.length,
      files,
    };
    const manifestPath = path.join(temporary, 'manifest.json');
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {flag: 'wx', mode: 0o600});
    if (fs.existsSync(destination)) throw new Error('Evidence snapshot destination already exists.');
    fs.renameSync(temporary, destination);
    try { fs.chmodSync(destination, 0o700); } catch { /* Managed hosts may not support POSIX modes. */ }
  } catch (error) {
    fs.rmSync(temporary, {recursive: true, force: true});
    throw error;
  }
}

function pruneEvidenceBackupBlobs(): void {
  const root = evidenceBlobDirectory();
  const referenced = new Set<string>();
  for (const name of fs.readdirSync(config.backupsDir)) {
    if (!/^albazar-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-\d+)*\.evidence$/.test(name)) continue;
    const manifestDir = path.resolve(config.backupsDir, name);
    try {
      const stat = fs.lstatSync(manifestDir);
      if (!stat.isDirectory() || stat.isSymbolicLink()) continue;
      const manifest = JSON.parse(fs.readFileSync(path.join(manifestDir, 'manifest.json'), 'utf8')) as {format?: string; files?: Array<{sha256?: string}>};
      if (manifest.format !== 'al-bazar-private-evidence-snapshot-v1' || !Array.isArray(manifest.files)) return;
      for (const file of manifest.files) {
        if (typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256)) return;
        referenced.add(file.sha256);
      }
    } catch {
      // An unreadable manifest makes reachability uncertain; retain all blobs.
      return;
    }
  }
  for (const name of fs.readdirSync(root)) {
    if (!/^[a-f0-9]{64}$/.test(name) || referenced.has(name)) continue;
    const target = path.resolve(root, name);
    try {
      const stat = fs.lstatSync(target);
      const olderThanSafeWindow = stat.mtimeMs < Date.now() - 24 * 60 * 60 * 1000;
      if (stat.isFile() && !stat.isSymbolicLink() && olderThanSafeWindow) fs.unlinkSync(target);
    } catch { /* A concurrent cleanup may already have removed the blob. */ }
  }
}

function removeEvidenceSnapshot(filename: string): void {
  const target = evidenceSnapshotDirectory(filename);
  try {
    const stat = fs.lstatSync(target);
    if (stat.isDirectory() && !stat.isSymbolicLink()) fs.rmSync(target, {recursive: true, force: true});
  } catch { /* No sidecar exists for pre-evidence backups. */ }
}

function ensureBackupsDir() {
  if (!fs.existsSync(config.backupsDir)) {
    fs.mkdirSync(config.backupsDir, {recursive: true, mode: 0o700});
  }
  try {
    fs.chmodSync(config.backupsDir, 0o700);
  } catch {
    // The hosting platform may not support POSIX permission modes.
  }
}

export function pruneOldBackups(): void {
  ensureBackupsDir();
  const files = fs
    .readdirSync(config.backupsDir)
    .filter((f) => /^albazar-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-\d+)*\.db$/.test(f))
    .filter((f) => {
      try {
        const stat = fs.lstatSync(path.join(config.backupsDir, f));
        return stat.isFile() && !stat.isSymbolicLink();
      } catch {
        return false;
      }
    })
    .sort()
    .reverse();

  for (const old of files.slice(getBackupRetentionCount())) {
    const target = path.resolve(config.backupsDir, old);
    if (target.startsWith(config.backupsDir + path.sep)) {
      fs.unlinkSync(target);
      removeEvidenceSnapshot(old);
    }
  }
  pruneEvidenceBackupBlobs();
}

export async function createDatabaseBackup(): Promise<BackupEntry> {
  ensureBackupsDir();
  const now = new Date();
  const stamp = [
    now.getUTCFullYear(),
    String(now.getUTCMonth() + 1).padStart(2, '0'),
    String(now.getUTCDate()).padStart(2, '0'),
  ].join('-') +
    '_' +
    [
      String(now.getUTCHours()).padStart(2, '0'),
      String(now.getUTCMinutes()).padStart(2, '0'),
      String(now.getUTCSeconds()).padStart(2, '0'),
    ].join('-');

  const filename = `albazar-${stamp}-${process.pid}-${Date.now()}.db`;
  const destPath = path.resolve(config.backupsDir, filename);
  if (!destPath.startsWith(config.backupsDir + path.sep)) {
    throw new Error('Invalid backup destination path.');
  }

  try {
    await db.backup(destPath);

    // Verify the completed snapshot before making it available for download.
    const verificationDb = new Database(destPath, {readonly: true, fileMustExist: true});
    try {
      const check = verificationDb.pragma('integrity_check') as Array<{integrity_check: string}>;
      const foreignKeyProblems = verificationDb.pragma('foreign_key_check') as unknown[];
      if (!check.length || check.some((row) => row.integrity_check !== 'ok') || foreignKeyProblems.length > 0) {
        throw new Error('Database backup failed integrity or foreign-key verification.');
      }
      // Evidence metadata and files form one recovery set. Snapshot exactly the
      // live objects referenced by the consistent SQLite snapshot and verify
      // each SHA-256 digest before publishing its sidecar directory.
      createEvidenceSnapshot(verificationDb, filename);
    } finally {
      verificationDb.close();
    }

    try {
      fs.chmodSync(destPath, 0o600);
    } catch {
      // The hosting platform may not support POSIX permission modes.
    }
  } catch (error) {
    removeEvidenceSnapshot(filename);
    if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
    try { pruneEvidenceBackupBlobs(); } catch { /* Preserve the original snapshot failure. */ }
    throw error;
  }
  pruneOldBackups();

  const stat = fs.statSync(destPath);
  if (stat.size <= 0) throw new Error('Database backup is empty.');
  return {
    filename,
    sizeBytes: stat.size,
    createdAt: stat.mtime.toISOString(),
  };
}

export function getBackupOperationalStatus() {
  const automaticEnabled = getBackupSetting('automatic_backups_enabled', 'true') === 'true';
  const configuredInterval = Number(getBackupSetting('backup_interval_hours', '24'));
  const intervalHours = Number.isInteger(configuredInterval) ? Math.max(1, Math.min(168, configuredInterval)) : 24;
  const retentionCount = getBackupRetentionCount();
  let latest: BackupEntry | null = null;
  let inventoryAvailable = true;
  let inventoryError: string | null = null;
  try { latest = listBackups()[0] ?? null; }
  catch {
    inventoryAvailable = false;
    inventoryError = 'The configured backup directory is unavailable or cannot be read.';
  }
  const latestMs = latest ? Date.parse(latest.createdAt) : NaN;
  const ageSeconds = Number.isFinite(latestMs) ? Math.max(0, Math.floor((Date.now() - latestMs) / 1000)) : null;
  const overdue = automaticEnabled && inventoryAvailable && (ageSeconds === null || ageSeconds >= intervalHours * 60 * 60);
  const state: 'disabled' | 'missing' | 'current' | 'overdue' | 'unavailable' = !automaticEnabled ? 'disabled' : !inventoryAvailable ? 'unavailable' : !latest ? 'missing' : overdue ? 'overdue' : 'current';
  return {
    automaticEnabled, intervalHours, retentionCount, state, overdue, inventoryAvailable, inventoryError,
    latest: latest ? {...latest, ageSeconds} : null,
    storageScope: 'Local backup directory only. This does not confirm off-site replication or disaster-domain separation.',
    recoverySet: 'SQLite database plus matching .evidence manifest directory and evidence-objects blob directory.',
    capturedAt: new Date().toISOString(),
  };
}

export function listBackups(): BackupEntry[] {
  ensureBackupsDir();
  return fs
    .readdirSync(config.backupsDir)
    .filter((filename) => /^albazar-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-\d+)*\.db$/.test(filename))
    .flatMap((filename) => {
      try {
        const full = path.resolve(config.backupsDir, filename);
        const stat = fs.lstatSync(full);
        if (!stat.isFile() || stat.isSymbolicLink() || !full.startsWith(config.backupsDir + path.sep)) return [];
        return [{filename, sizeBytes: stat.size, createdAt: stat.mtime.toISOString()}];
      } catch {
        return [];
      }
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function resolveBackupFilePath(filename: string): string | null {
  if (!/^albazar-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-\d+)*\.db$/.test(filename)) {
    return null;
  }
  const resolved = path.resolve(config.backupsDir, filename);
  if (!resolved.startsWith(config.backupsDir + path.sep)) return null;
  try {
    const stat = fs.lstatSync(resolved);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    const realPath = fs.realpathSync(resolved);
    if (!realPath.startsWith(fs.realpathSync(config.backupsDir) + path.sep)) return null;
    return realPath;
  } catch {
    return null;
  }
}

export interface DatabaseHealth {
  status: 'healthy' | 'warning';
  integrity: string[];
  foreignKeyViolations: number;
  pageCount: number;
  freePages: number;
  pageSizeBytes: number;
  journalMode: string;
  databaseBytes: number;
  checkedAt: string;
}

export function inspectLiveDatabase(): DatabaseHealth {
  const integrityRows = db.pragma('integrity_check') as Array<{integrity_check: string}>;
  const integrity = integrityRows.map((row) => row.integrity_check);
  const foreignKeyProblems = db.pragma('foreign_key_check') as unknown[];
  const pageCount = Number((db.pragma('page_count') as Array<{page_count: number}>)[0]?.page_count || 0);
  const freePages = Number((db.pragma('freelist_count') as Array<{freelist_count: number}>)[0]?.freelist_count || 0);
  const pageSizeBytes = Number((db.pragma('page_size') as Array<{page_size: number}>)[0]?.page_size || 0);
  const journalMode = String((db.pragma('journal_mode') as Array<{journal_mode: string}>)[0]?.journal_mode || 'unknown');
  let databaseBytes = 0;
  try {
    databaseBytes = fs.statSync(config.dbPath).size;
  } catch {
    databaseBytes = 0;
  }
  const healthy = integrity.length > 0 && integrity.every((value) => value === 'ok') && foreignKeyProblems.length === 0;
  return {
    status: healthy ? 'healthy' : 'warning',
    integrity,
    foreignKeyViolations: foreignKeyProblems.length,
    pageCount,
    freePages,
    pageSizeBytes,
    journalMode,
    databaseBytes,
    checkedAt: new Date().toISOString(),
  };
}

function verifyEvidenceBackupSnapshot(databaseSnapshot: Database.Database, filename: string): {
  valid: boolean;
  fileCount: number;
  problems: string[];
} {
  const tableExists = Boolean(databaseSnapshot.prepare(
    "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'trust_evidence_files'"
  ).get());
  if (!tableExists) return {valid: true, fileCount: 0, problems: []}; // Legacy backup predates evidence migration.

  const rows = databaseSnapshot.prepare(
    `SELECT object_key, sha256, size_bytes FROM trust_evidence_files
     WHERE status = 'available' ORDER BY object_key ASC`
  ).all() as Array<{object_key: string; sha256: string; size_bytes: number}>;
  const problems: string[] = [];
  const snapshotDir = evidenceSnapshotDirectory(filename);
  if (!fs.existsSync(snapshotDir)) {
    if (rows.length === 0) return {valid: true, fileCount: 0, problems: []};
    return {valid: false, fileCount: rows.length, problems: ['Evidence snapshot manifest is missing.']};
  }

  try {
    const dirStat = fs.lstatSync(snapshotDir);
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) throw new Error('Evidence snapshot directory is not a private regular directory.');
    const manifestPath = path.join(snapshotDir, 'manifest.json');
    const manifestStat = fs.lstatSync(manifestPath);
    if (!manifestStat.isFile() || manifestStat.isSymbolicLink()) throw new Error('Evidence snapshot manifest is not a regular file.');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      format?: string; databaseBackup?: string; fileCount?: number;
      files?: Array<{objectKey?: string; sha256?: string; sizeBytes?: number}>;
    };
    if (manifest.format !== 'al-bazar-private-evidence-snapshot-v1' || manifest.databaseBackup !== filename || !Array.isArray(manifest.files)) {
      throw new Error('Evidence snapshot manifest format or database reference is invalid.');
    }
    if (manifest.files.length !== rows.length || manifest.fileCount !== rows.length) {
      throw new Error('Evidence snapshot file count does not match the database snapshot.');
    }
    const byKey = new Map(manifest.files.map((file) => [String(file.objectKey || ''), file]));
    let blobRootReal = '';
    if (rows.length > 0) {
      const blobRoot = path.resolve(config.backupsDir, 'evidence-objects');
      const blobRootStat = fs.lstatSync(blobRoot);
      if (!blobRootStat.isDirectory() || blobRootStat.isSymbolicLink()) throw new Error('Evidence backup blob directory is invalid.');
      blobRootReal = fs.realpathSync(blobRoot);
    }
    for (const row of rows) {
      const file = byKey.get(row.object_key);
      if (!file || file.sha256 !== row.sha256 || Number(file.sizeBytes) !== Number(row.size_bytes)) {
        problems.push(`Evidence manifest entry does not match database row ${row.object_key}.`);
        continue;
      }
      if (!/^[a-f0-9]{64}$/.test(row.sha256)) {
        problems.push(`Evidence digest is invalid for ${row.object_key}.`);
        continue;
      }
      const blob = path.resolve(blobRootReal, row.sha256);
      if (!blob.startsWith(blobRootReal + path.sep)) {
        problems.push(`Evidence blob path is invalid for ${row.object_key}.`);
        continue;
      }
      try {
        const stat = fs.lstatSync(blob);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== Number(row.size_bytes)) {
          problems.push(`Evidence blob is missing or has an invalid size for ${row.object_key}.`);
          continue;
        }
        const digest = crypto.createHash('sha256').update(fs.readFileSync(blob)).digest('hex');
        if (digest !== row.sha256) problems.push(`Evidence blob checksum mismatch for ${row.object_key}.`);
      } catch {
        problems.push(`Evidence blob is missing for ${row.object_key}.`);
      }
    }
    if (byKey.size !== rows.length) problems.push('Evidence snapshot contains duplicate or unexpected manifest keys.');
  } catch (error) {
    problems.push(error instanceof Error ? error.message : 'Evidence snapshot could not be verified.');
  }
  return {valid: problems.length === 0, fileCount: rows.length, problems};
}

export function verifyDatabaseBackup(filename: string): {
  valid: boolean;
  evidenceSnapshotValid: boolean;
  evidenceFiles: number;
  evidenceProblems: string[];
  integrity: string[];
  foreignKeyViolations: number;
  sizeBytes: number;
  verifiedAt: string;
} | null {
  const filePath = resolveBackupFilePath(filename);
  if (!filePath) return null;
  const verificationDb = new Database(filePath, {readonly: true, fileMustExist: true});
  try {
    const integrityRows = verificationDb.pragma('integrity_check') as Array<{integrity_check: string}>;
    const integrity = integrityRows.map((row) => row.integrity_check);
    const foreignKeyProblems = verificationDb.pragma('foreign_key_check') as unknown[];
    const sizeBytes = fs.statSync(filePath).size;
    const evidence = verifyEvidenceBackupSnapshot(verificationDb, filename);
    return {
      valid: integrity.length > 0 && integrity.every((value) => value === 'ok') && foreignKeyProblems.length === 0 && sizeBytes > 0 && evidence.valid,
      integrity,
      foreignKeyViolations: foreignKeyProblems.length,
      sizeBytes,
      evidenceSnapshotValid: evidence.valid,
      evidenceFiles: evidence.fileCount,
      evidenceProblems: evidence.problems,
      verifiedAt: new Date().toISOString(),
    };
  } finally {
    verificationDb.close();
  }
}

export function startBackupSchedule(): NodeJS.Timeout {
  const maybeEnqueueScheduledBackup = () => {
    try {
      if (getBackupSetting('automatic_backups_enabled', 'true') !== 'true') return;
      const intervalHours = Number(getBackupSetting('backup_interval_hours', '24'));
      const safeIntervalHours = Number.isInteger(intervalHours)
        ? Math.max(1, Math.min(168, intervalHours))
        : 24;
      const intervalMs = safeIntervalHours * 60 * 60 * 1000;
      const latest = listBackups()[0];
      const latestTime = latest ? new Date(latest.createdAt).getTime() : 0;
      const due = !latest || !Number.isFinite(latestTime) || Date.now() - latestTime >= intervalMs;
      if (!due || hasPendingJob('maintenance.database_backup')) return;

      // A deterministic interval bucket prevents multiple PM2 workers from
      // enqueueing duplicate snapshots for the same configured backup window.
      const bucket = Math.floor(Date.now() / intervalMs);
      enqueueJob(
        'maintenance.database_backup',
        {source: 'schedule', intervalHours: safeIntervalHours},
        {queueName: 'maintenance', priority: 5, maxAttempts: 5, idempotencyKey: `database-backup:${bucket}`}
      );
    } catch (err) {
      console.error(JSON.stringify({type: 'scheduled_backup_enqueue_failed', error: String(err instanceof Error ? err.message : err).slice(0, 300)}));
    }
  };

  void maybeEnqueueScheduledBackup();
  const timer = setInterval(maybeEnqueueScheduledBackup, 5 * 60 * 1000);
  timer.unref?.();
  return timer;
}
