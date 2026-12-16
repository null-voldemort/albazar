import db from './database.ts';
import {MIGRATIONS} from './migrations/index.ts';

export function runMigrations(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  for (const migration of MIGRATIONS) {
    // Re-check under an IMMEDIATE transaction so simultaneous app starts cannot
    // both attempt the same ALTER TABLE migration.
    const tx = db.transaction(() => {
      const existing = db
        .prepare('SELECT name FROM schema_migrations WHERE id = ?')
        .get(migration.id) as {name: string} | undefined;
      if (existing) {
        if (existing.name !== migration.name) {
          throw new Error(
            `Migration ${migration.id} name mismatch: expected ${migration.name}, found ${existing.name}.`
          );
        }
        return;
      }

      // Preflight runs under the same IMMEDIATE write lock as the schema change,
      // so no concurrent write can introduce an unsafe legacy amount in between.
      migration.preflight?.();
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (id, name) VALUES (?, ?)').run(
        migration.id,
        migration.name
      );
    });
    tx.immediate();
  }
}
