/**
 * Database-neutral contract for global platform settings.
 *
 * All methods are Promise-based so a future PostgreSQL adapter can use its
 * asynchronous driver without leaking driver details into controllers.
 */
export interface PlatformSetting {
  key: string;
  value: string;
}

export interface PlatformSettingsAuditActor {
  id: number | null;
  name: string;
}

export interface PlatformSettingsRepository {
  listAll(): Promise<PlatformSetting[]>;
  /**
   * Persist the supplied settings and their audit record atomically.
   * Returns only keys whose stored values actually changed.
   */
  updateMany(
    updates: Readonly<Record<string, string>>,
    actor: PlatformSettingsAuditActor
  ): Promise<string[]>;
}
