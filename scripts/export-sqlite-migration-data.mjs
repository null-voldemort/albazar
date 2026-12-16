import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const databasePath = path.resolve(projectRoot, process.env.DB_PATH || 'data/albazar.db');
const exportRoot = path.resolve(projectRoot, process.env.MIGRATION_EXPORT_DIR || 'private-data/migration-exports');
const publicRoots = ['client/public', 'client/dist', 'dist', 'uploads', 'src/assets'].map((p) => path.resolve(projectRoot, p));
const isInside = (candidate, parent) => candidate === parent || candidate.startsWith(`${parent}${path.sep}`);

if (!fs.existsSync(databasePath) || !fs.statSync(databasePath).isFile()) {
  console.error(`SQLite database not found: ${databasePath}`);
  process.exit(1);
}
if (publicRoots.some((publicRoot) => isInside(exportRoot, publicRoot))) {
  console.error('Refusing to write a migration export inside a public/static/upload directory.');
  process.exit(1);
}
try {
  const parsed = path.parse(exportRoot);
  let current = parsed.root;
  for (const segment of exportRoot.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) throw new Error(`Refusing to write through symbolic-link path component: ${current}`);
    } catch (error) {
      if (error?.code === 'ENOENT') break;
      throw error;
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const destination = path.join(exportRoot, `sqlite-export-${stamp}`);
fs.mkdirSync(destination, {recursive: true, mode: 0o700});
fs.chmodSync(exportRoot, 0o700);
fs.chmodSync(destination, 0o700);

const db = new Database(databasePath, {readonly: true, fileMustExist: true, timeout: 10000});
db.pragma('query_only = ON');
const quoteIdentifier = (name) => `"${String(name).replaceAll('"', '""')}"`;
const writeAll = (fd, buffer) => {
  let offset = 0;
  while (offset < buffer.length) offset += fs.writeSync(fd, buffer, offset, buffer.length - offset);
};
const encodeValue = (value) => Buffer.isBuffer(value)
  ? {$sqliteBlobBase64: value.toString('base64')}
  : value;
const tables = [];
let committed = false;

try {
  db.exec('BEGIN DEFERRED');
  const integrity = db.pragma('integrity_check');
  if (!integrity.length || integrity.some((row) => Object.values(row)[0] !== 'ok')) {
    throw new Error('SQLite integrity_check failed; refusing to export inconsistent source data.');
  }
  const foreignKeyProblems = db.pragma('foreign_key_check');
  if (foreignKeyProblems.length) {
    throw new Error(`SQLite foreign_key_check found ${foreignKeyProblems.length} violation(s); repair or explicitly reconcile these before export.`);
  }

  const schemaObjects = db.prepare(`
    SELECT type, name, tbl_name, sql FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%'
    ORDER BY type, name
  `).all();
  const schemaDocument = `${JSON.stringify({format: 'albazar-sqlite-schema-v1', objects: schemaObjects}, null, 2)}\n`;
  const schemaPath = path.join(destination, 'schema.json');
  fs.writeFileSync(schemaPath, schemaDocument, {flag: 'wx', mode: 0o600});
  fs.chmodSync(schemaPath, 0o600);
  const schemaSha256 = crypto.createHash('sha256').update(schemaDocument).digest('hex');

  const rows = db.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    ORDER BY name
  `).all();

  const hasSequence = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sqlite_sequence'").get();
  const sequenceRows = hasSequence ? db.prepare('SELECT name, seq FROM sqlite_sequence ORDER BY name').all() : [];
  const sequenceMap = new Map(sequenceRows.map((row) => [row.name, row.seq]));

  for (const row of rows) {
    const tableName = row.name;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tableName)) throw new Error(`Unexpected table identifier: ${tableName}`);
    const fileName = `${tableName}.jsonl`;
    const filePath = path.join(destination, fileName);
    const fd = fs.openSync(filePath, 'wx', 0o600);
    const hash = crypto.createHash('sha256');
    let count = 0;
    let bytes = 0;
    try {
      const query = db.prepare(`SELECT * FROM ${quoteIdentifier(tableName)}`);
      for (const item of query.iterate()) {
        const line = `${JSON.stringify(Object.fromEntries(Object.entries(item).map(([key, value]) => [key, encodeValue(value)])))}\n`;
        const buffer = Buffer.from(line, 'utf8');
        writeAll(fd, buffer);
        hash.update(buffer);
        count += 1;
        bytes += buffer.length;
      }
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.chmodSync(filePath, 0o600);
    tables.push({name: tableName, file: fileName, rows: count, bytes, sha256: hash.digest('hex'), sqliteSequence: sequenceMap.get(tableName) ?? null});
  }

  const migrationRows = db.prepare('SELECT id, name, applied_at FROM schema_migrations ORDER BY id').all();
  const manifest = {
    format: 'albazar-sqlite-jsonl-export-v1',
    exportedAt: new Date().toISOString(),
    sourceEngine: 'SQLite',
    sourceIntegrity: 'ok',
    foreignKeyViolations: 0,
    sourceSchemaVersion: Number(db.pragma('schema_version')[0]?.schema_version || 0),
    schemaFile: 'schema.json',
    schemaSha256,
    schemaObjectCount: schemaObjects.length,
    appliedMigrations: migrationRows,
    tables,
    sensitiveDataWarning: 'This export contains customer/seller PII, password hashes, payment references, support content and security records. Encrypt it at rest and transfer it only over a trusted private channel.',
  };
  const manifestPath = path.join(destination, 'manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {flag: 'wx', mode: 0o600});
  fs.chmodSync(manifestPath, 0o600);
  db.exec('COMMIT');
  committed = true;
  console.log(`Migration export created: ${destination}`);
  console.log(`Tables: ${tables.length}; rows: ${tables.reduce((sum, item) => sum + item.rows, 0)}; source integrity: ok; foreign-key violations: 0`);
  console.log('Protect this directory as production data. It is not encrypted by this script.');
} catch (error) {
  try { db.exec('ROLLBACK'); } catch {}
  fs.rmSync(destination, {recursive: true, force: true});
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  if (!committed) {
    // The export folder is removed on failure to avoid partial snapshots being mistaken for complete exports.
  }
  db.close();
}
