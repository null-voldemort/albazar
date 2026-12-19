import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import {config} from '../config.ts';

const dbDir = path.dirname(config.dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, {recursive: true, mode: 0o700});
}
try {
  fs.chmodSync(dbDir, 0o700);
} catch {
  // The hosting platform may not support POSIX permission modes.
}

if (!fs.existsSync(config.uploadsDir)) {
  fs.mkdirSync(config.uploadsDir, {recursive: true, mode: 0o700});
}

export const db = new Database(config.dbPath);
try {
  fs.chmodSync(config.dbPath, 0o600);
} catch {
  // The hosting platform may not support POSIX permission modes.
}

// Reliability & performance pragmas
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
// Prioritize committed-write durability over maximum write throughput.
db.pragma('synchronous = FULL');
// Keep SQLite's internal schema from invoking application-defined functions.
db.pragma('trusted_schema = OFF');
// Bound WAL growth while retaining crash-safe WAL operation.
db.pragma('journal_size_limit = 67108864');
db.pragma('wal_autocheckpoint = 1000');
db.pragma('cache_size = -32768');
db.pragma('temp_store = MEMORY');
db.pragma('busy_timeout = 10000');

// Fail closed if the database is already corrupt; do not serve writes on an
// unverified database file. Full backup verification runs before backup download.
const integrity = db.pragma('quick_check') as Array<{quick_check: string}>;
if (!integrity.length || integrity.some((row) => row.quick_check !== 'ok')) {
  throw new Error('SQLite quick_check failed. Stop the application and restore a verified backup.');
}

export default db;
