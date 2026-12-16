import type {Migration} from './types.ts';

/** Runtime controls are stored in the existing allow-listed settings table. */
export const migration: Migration = {
  id: 18,
  name: 'platform_runtime_controls',
  sql: `
    INSERT OR IGNORE INTO settings (key, value) VALUES
      ('platform_maintenance_enabled', 'false'),
      ('platform_maintenance_message', 'The marketplace is temporarily in read-only maintenance mode. Please try again shortly.'),
      ('customer_registration_enabled', 'true');
  `,
};
