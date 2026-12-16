import fs from 'node:fs';
import path from 'node:path';

/** Full text of the schema runner plus every migration file, for static contract assertions. */
export function readSchemaSources(root = process.cwd()): string {
  const dbDir = path.join(root, 'server/src/db');
  const migrationsDir = path.join(dbDir, 'migrations');
  const files = fs.readdirSync(migrationsDir).filter((f) => /^\d+_.+\.ts$/.test(f)).sort();
  return [fs.readFileSync(path.join(dbDir, 'schema.ts'), 'utf8'), ...files.map((f) => fs.readFileSync(path.join(migrationsDir, f), 'utf8'))].join('\n');
}
