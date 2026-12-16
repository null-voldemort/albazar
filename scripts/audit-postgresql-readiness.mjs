import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('server/src');
const sourceFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(?:ts|js|mjs|cjs)$/.test(entry.name)) sourceFiles.push(full);
  }
}
walk(root);

const patterns = [
  ['better-sqlite3 imports', /better-sqlite3/g],
  ['synchronous prepare calls', /(?:\bdb|\bthis\.database)\.prepare\s*\(/g],
  ['synchronous transaction wrappers', /(?:\bdb|\bthis\.database)\.transaction\s*\(/g],
  ['SQLite lastInsertRowid usage', /lastInsertRowid/g],
  ['SQLite datetime function usage', /datetime\s*\(/gi],
  ['SQLite strftime usage', /strftime\s*\(/gi],
  ['SQLite INSERT OR IGNORE usage', /INSERT\s+OR\s+IGNORE/gi],
  ['SQLite AUTOINCREMENT declarations', /AUTOINCREMENT/gi],
  ['SQLite trigger abort clauses', /RAISE\s*\(\s*ABORT/gi],
  ['SQLite PRAGMA usage', /\.pragma\s*\(/g],
  ['SQLite sqlite_master references', /sqlite_master/g],
];

const totals = Object.fromEntries(patterns.map(([label]) => [label, 0]));
const byFile = [];
const nonAdapterTotals = Object.fromEntries(patterns.map(([label]) => [label, 0]));
const adapterTotals = Object.fromEntries(patterns.map(([label]) => [label, 0]));
const tables = new Set();
for (const file of sourceFiles) {
  const text = fs.readFileSync(file, 'utf8');
  const relative = path.relative(process.cwd(), file).replaceAll(path.sep, '/');
  const found = {};
  for (const [label, regex] of patterns) {
    const count = [...text.matchAll(regex)].length;
    if (count) {
      totals[label] += count;
      found[label] = count;
    }
  }
  if (Object.keys(found).length) {
    byFile.push({file: relative, counts: found});
    const bucket = relative.startsWith('server/src/db/sqlite/') ? adapterTotals : nonAdapterTotals;
    for (const [label, count] of Object.entries(found)) bucket[label] += count;
  }
  if (relative.includes('/db/migrations/')) {
    for (const match of text.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([A-Za-z_][A-Za-z0-9_]*)/gi)) tables.add(match[1]);
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  sourceFilesScanned: sourceFiles.length,
  sqliteTablesDeclared: tables.size,
  sqliteTables: [...tables].sort(),
  indicators: totals,
  filesWithSqliteCoupling: byFile.length,
  approvedSqliteAdapterFiles: byFile.filter((entry) => entry.file.startsWith('server/src/db/sqlite/')).length,
  nonAdapterFilesWithSqliteCoupling: byFile.filter((entry) => !entry.file.startsWith('server/src/db/sqlite/')).length,
  adapterIndicators: adapterTotals,
  nonAdapterIndicators: nonAdapterTotals,
  migrationBlockers: [
    'The platform-settings admin path now uses an asynchronous repository contract backed by SQLite.',
    'Most controllers and services still call better-sqlite3 synchronously; expand repository ports domain by domain.',
    'PostgreSQL uses asynchronous I/O; request handlers and transaction boundaries must be converted deliberately.',
    'SQLite RAISE(ABORT) triggers must be re-authored as PostgreSQL trigger functions or application constraints.',
    'SQLite datetime()/strftime() expressions, positional ? parameters and lastInsertRowid require explicit rewrites.',
    'SQLite REAL catalogue/order amounts must be reconciled into fixed-precision NUMERIC or integer minor units.',
    'SQLite JSON-in-TEXT fields require validation and an explicit TEXT/JSONB decision.',
  ],
};

if (process.argv.includes('--json')) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  console.log('AlBazar PostgreSQL readiness audit');
  console.log(`Source files scanned: ${report.sourceFilesScanned}`);
  console.log(`Tables declared in SQLite migrations: ${report.sqliteTablesDeclared}`);
  console.log(`Files with SQLite coupling: ${report.filesWithSqliteCoupling}`);
  console.log(`Approved SQLite adapter files: ${report.approvedSqliteAdapterFiles}`);
  console.log(`Non-adapter source files still coupled to SQLite: ${report.nonAdapterFilesWithSqliteCoupling}`);
  console.log('');
  for (const [label, count] of Object.entries(totals)) console.log(`${String(count).padStart(5)}  ${label}`);
  console.log('\nSQLite usage outside approved adapter directory:');
  for (const [label, count] of Object.entries(nonAdapterTotals)) {
    if (count) console.log(`${String(count).padStart(5)}  ${label}`);
  }
  console.log('');
  console.log('Assessment: PostgreSQL is a future migration target, not a supported runtime dialect yet.');
  console.log('See docs/POSTGRESQL-MIGRATION-ROADMAP.md before attempting any database cutover.');
}
