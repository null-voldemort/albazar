import type {
  PlatformSetting,
  PlatformSettingsAuditActor,
  PlatformSettingsRepository,
} from '../../repositories/platformSettingsRepository.ts';

type SqliteStatement = {
  all(...parameters: any[]): unknown[];
  get(...parameters: any[]): unknown;
  run(...parameters: any[]): unknown;
};

type SqliteTransaction<T> = (() => T) & {immediate: () => T};

/** Minimal driver surface used by this adapter; not exported to application code. */
interface SqliteDatabase {
  prepare(sql: string): SqliteStatement;
  transaction<T>(callback: () => T): SqliteTransaction<T>;
}

/** SQLite implementation of the asynchronous platform-settings repository. */
export class SqlitePlatformSettingsRepository implements PlatformSettingsRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  async listAll(): Promise<PlatformSetting[]> {
    return this.database
      .prepare('SELECT key, value FROM settings ORDER BY key ASC')
      .all() as PlatformSetting[];
  }

  async updateMany(
    updates: Readonly<Record<string, string>>,
    actor: PlatformSettingsAuditActor
  ): Promise<string[]> {
    const entries = Object.entries(updates);
    if (entries.length === 0) return [];

    const readPrevious = this.database.prepare(
      'SELECT value FROM settings WHERE key = ?'
    );
    const upsert = this.database.prepare(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = datetime('now')`
    );
    const insertAudit = this.database.prepare(
      `INSERT INTO admin_logs
         (admin_user_id, admin_name, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    // Use one IMMEDIATE transaction: previous values, updates and audit event
    // are serialized together and cannot become inconsistent under concurrent
    // administrator updates.
    const transaction = this.database.transaction(() => {
      const changes = entries
        .map(([key, value]) => ({
          key,
          before: (readPrevious.get(key) as {value: string} | undefined)?.value ?? null,
          after: value,
        }))
        .filter((entry) => entry.before !== entry.after);

      for (const [key, value] of entries) upsert.run(key, value);

      insertAudit.run(
        actor.id,
        actor.name,
        'UPDATE_SETTINGS',
        'settings',
        'global',
        changes.length
          ? `Changed settings: ${changes.map((entry) => entry.key).join(', ')}`
          : 'Settings saved with no value changes.'
      );

      return changes.map((entry) => entry.key);
    });

    return transaction.immediate();
  }
}
