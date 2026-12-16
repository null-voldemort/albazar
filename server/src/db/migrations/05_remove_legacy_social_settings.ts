import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 5,
    name: 'remove_legacy_social_settings',
    sql: `
      DELETE FROM settings WHERE key GLOB 'social_*';
    `,
  };
