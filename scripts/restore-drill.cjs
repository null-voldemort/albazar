#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
require('dotenv').config({path: path.resolve(process.cwd(), '.env')});
const Database = require('better-sqlite3');

const filename = process.argv[2];
const backupNamePattern = /^albazar-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-\d+)*\.db$/;
if (!filename || path.basename(filename) !== filename || !backupNamePattern.test(filename)) {
  console.error('Usage: npm run ops:restore-drill -- albazar-YYYY-MM-DD_HH-mm-ss-<pid>-<timestamp>.db');
  process.exit(2);
}

const backupRoot = path.resolve(process.env.BACKUPS_DIR || path.join('storage', 'backups'));
const backupPath = path.resolve(backupRoot, filename);
if (!backupPath.startsWith(`${backupRoot}${path.sep}`)) throw new Error('Backup path escaped BACKUPS_DIR.');
const stat = fs.lstatSync(backupPath);
if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0) throw new Error('Backup must be a non-empty regular file.');

function verifyEvidenceSet(database) {
  const exists = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='trust_evidence_files'").get();
  if (!exists) return {fileCount: 0, status: 'legacy-no-evidence-table'};
  const rows = database.prepare("SELECT object_key, sha256, size_bytes FROM trust_evidence_files WHERE status='available' ORDER BY object_key").all();
  const sidecar = path.resolve(backupRoot, filename.replace(/\.db$/, '.evidence'));
  if (!fs.existsSync(sidecar)) {
    if (rows.length === 0) return {fileCount: 0, status: 'no-evidence-files'};
    throw new Error('Evidence manifest is missing for a backup containing private evidence.');
  }
  const sidecarStat = fs.lstatSync(sidecar);
  if (!sidecarStat.isDirectory() || sidecarStat.isSymbolicLink()) throw new Error('Evidence manifest directory is not a private regular directory.');
  const manifestPath = path.join(sidecar, 'manifest.json');
  const manifestStat = fs.lstatSync(manifestPath);
  if (!manifestStat.isFile() || manifestStat.isSymbolicLink()) throw new Error('Evidence manifest is not a regular file.');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.format !== 'al-bazar-private-evidence-snapshot-v1' || manifest.databaseBackup !== filename || !Array.isArray(manifest.files) || manifest.files.length !== rows.length || manifest.fileCount !== rows.length) {
    throw new Error('Evidence manifest does not match the database snapshot.');
  }
  const entries = new Map(manifest.files.map((item) => [item.objectKey, item]));
  const blobRoot = path.resolve(backupRoot, 'evidence-objects');
  const blobRootStat = fs.lstatSync(blobRoot);
  if (rows.length && (!blobRootStat.isDirectory() || blobRootStat.isSymbolicLink())) throw new Error('Evidence object store is missing or invalid.');
  for (const row of rows) {
    const entry = entries.get(row.object_key);
    if (!entry || entry.sha256 !== row.sha256 || Number(entry.sizeBytes) !== Number(row.size_bytes) || !/^[a-f0-9]{64}$/.test(row.sha256)) {
      throw new Error(`Evidence manifest entry mismatch for ${row.object_key}.`);
    }
    const blobPath = path.resolve(blobRoot, row.sha256);
    if (!blobPath.startsWith(`${blobRoot}${path.sep}`)) throw new Error('Evidence object path escaped its store.');
    const blobStat = fs.lstatSync(blobPath);
    if (!blobStat.isFile() || blobStat.isSymbolicLink() || blobStat.size !== Number(row.size_bytes)) throw new Error(`Evidence blob missing or has an invalid size: ${row.sha256}.`);
    const digest = crypto.createHash('sha256').update(fs.readFileSync(blobPath)).digest('hex');
    if (digest !== row.sha256) throw new Error(`Evidence blob checksum mismatch: ${row.sha256}.`);
  }
  if (entries.size !== rows.length) throw new Error('Evidence manifest contains duplicate or unexpected objects.');
  return {fileCount: rows.length, status: 'verified'};
}

let sourceDb;
let restoredDb;
let temporaryRoot;
try {
  sourceDb = new Database(backupPath, {readonly: true, fileMustExist: true});
  const integrity = sourceDb.pragma('integrity_check');
  if (!integrity.length || integrity.some((row) => row.integrity_check !== 'ok')) throw new Error('Source backup failed SQLite integrity_check.');
  const foreignKeys = sourceDb.pragma('foreign_key_check');
  if (foreignKeys.length) throw new Error(`Source backup has ${foreignKeys.length} foreign-key violation(s).`);
  const migration = sourceDb.prepare('SELECT id, name FROM schema_migrations ORDER BY id DESC LIMIT 1').get();
  if (!migration || Number(migration.id) < 22) throw new Error('Backup schema is older than the Phase 23 operational baseline (migration 22).');
  const evidence = verifyEvidenceSet(sourceDb);
  sourceDb.close();
  sourceDb = null;

  // Rehearse opening a restored copy in an isolated temporary location. Never open
  // or mutate the live application database during this drill.
  temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'albazar-restore-drill-'));
  const restoredPath = path.join(temporaryRoot, 'restored.db');
  fs.copyFileSync(backupPath, restoredPath, fs.constants.COPYFILE_EXCL);
  try { fs.chmodSync(restoredPath, 0o600); } catch { /* Best effort on managed hosts. */ }
  restoredDb = new Database(restoredPath, {fileMustExist: true});
  restoredDb.pragma('foreign_keys = ON');
  const restoredIntegrity = restoredDb.pragma('integrity_check');
  if (!restoredIntegrity.length || restoredIntegrity.some((row) => row.integrity_check !== 'ok')) throw new Error('Restored copy failed SQLite integrity_check.');
  const restoredForeignKeys = restoredDb.pragma('foreign_key_check');
  if (restoredForeignKeys.length) throw new Error(`Restored copy has ${restoredForeignKeys.length} foreign-key violation(s).`);
  const restoredMigration = restoredDb.prepare('SELECT id, name FROM schema_migrations ORDER BY id DESC LIMIT 1').get();
  if (restoredMigration.id !== migration.id || restoredMigration.name !== migration.name) throw new Error('Restored copy migration history differs from the backup.');
  const tableCount = restoredDb.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().count;
  restoredDb.close();
  restoredDb = null;

  console.log(JSON.stringify({
    status: 'restore_drill_passed',
    source: filename,
    sizeBytes: stat.size,
    latestMigration: migration,
    applicationTableCount: tableCount,
    evidence,
    drill: 'Verified backup integrity, foreign keys, evidence content hashes, copied the database into an isolated temporary directory, opened the copy read-write, and re-verified schema/integrity. The live database was not touched.',
    completedAt: new Date().toISOString(),
  }, null, 2));
} catch (error) {
  console.error(JSON.stringify({status: 'restore_drill_failed', source: filename, error: error instanceof Error ? error.message : String(error)}));
  process.exitCode = 1;
} finally {
  try { sourceDb?.close(); } catch { /* already closed */ }
  try { restoredDb?.close(); } catch { /* already closed */ }
  if (temporaryRoot) fs.rmSync(temporaryRoot, {recursive: true, force: true});
}
