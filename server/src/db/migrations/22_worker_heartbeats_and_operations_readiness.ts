import type {Migration} from './types.ts';

/** Durable worker presence and operational diagnostics for the primary-owner console. */
export const migration: Migration = {
  id: 22,
  name: 'worker_heartbeats_and_operations_readiness',
  sql: `
    CREATE TABLE IF NOT EXISTS background_worker_instances (
      worker_id TEXT PRIMARY KEY CHECK (length(worker_id) BETWEEN 8 AND 160),
      hostname TEXT NOT NULL CHECK (length(hostname) BETWEEN 1 AND 80),
      process_id INTEGER NOT NULL CHECK (process_id > 0),
      state TEXT NOT NULL CHECK (state IN ('running','draining','stopped')),
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      heartbeat_at TEXT NOT NULL DEFAULT (datetime('now')),
      active_jobs INTEGER NOT NULL DEFAULT 0 CHECK (active_jobs BETWEEN 0 AND 32),
      last_job_id INTEGER,
      last_job_at TEXT,
      last_error TEXT NOT NULL DEFAULT '' CHECK (length(last_error) <= 500),
      stopped_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_worker_instances_heartbeat
      ON background_worker_instances(heartbeat_at DESC);
    CREATE INDEX IF NOT EXISTS idx_worker_instances_state_heartbeat
      ON background_worker_instances(state, heartbeat_at DESC);

    CREATE TRIGGER IF NOT EXISTS trg_worker_identity_immutable
    BEFORE UPDATE ON background_worker_instances
    WHEN NEW.worker_id IS NOT OLD.worker_id
      OR NEW.hostname IS NOT OLD.hostname
      OR NEW.process_id IS NOT OLD.process_id
      OR NEW.started_at IS NOT OLD.started_at
    BEGIN
      SELECT RAISE(ABORT, 'Background worker identity is immutable');
    END;
  `,
};
