import type {Migration} from './types.ts';

/** Query indexes for owner-only identity timelines and account history views. */
export const migration: Migration = {
  id: 21,
  name: 'identity_timeline_indexes',
  sql: `
    CREATE INDEX IF NOT EXISTS idx_admin_logs_entity_timeline
      ON admin_logs(entity_type, entity_id, created_at DESC, id DESC);

    CREATE INDEX IF NOT EXISTS idx_orders_user_timeline
      ON orders(user_id, created_at DESC, id DESC);

    CREATE INDEX IF NOT EXISTS idx_order_history_timeline
      ON order_status_history(order_id, created_at DESC, id DESC);
  `,
};
