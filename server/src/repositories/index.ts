import db from '../db/database.ts';
import {SqliteIdentityRepository} from '../db/sqlite/identityRepository.ts';
import {SqlitePlatformSettingsRepository} from '../db/sqlite/platformSettingsRepository.ts';
import {SqliteCheckoutRepository} from '../db/sqlite/checkoutRepository.ts';

/**
 * Composition root for repository implementations.
 * SQLite remains the only supported database adapter in this release.
 */
export const platformSettingsRepository = new SqlitePlatformSettingsRepository(db);
export const identityRepository = new SqliteIdentityRepository(db);
export const checkoutRepository = new SqliteCheckoutRepository(db);
