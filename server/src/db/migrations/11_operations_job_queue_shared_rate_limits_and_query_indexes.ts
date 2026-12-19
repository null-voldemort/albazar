import type {Migration} from './types.ts';

export const migration: Migration = {
    id: 11,
    name: 'operations_job_queue_shared_rate_limits_and_query_indexes',
    sql: `
      CREATE TABLE IF NOT EXISTS api_rate_limits (
        bucket_key TEXT PRIMARY KEY,
        window_started_at INTEGER NOT NULL,
        hit_count INTEGER NOT NULL CHECK (hit_count >= 0),
        expires_at INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS idx_api_rate_limits_expiry ON api_rate_limits(expires_at);

      CREATE TABLE IF NOT EXISTS background_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        queue_name TEXT NOT NULL DEFAULT 'default' CHECK (length(queue_name) BETWEEN 1 AND 80),
        job_type TEXT NOT NULL CHECK (length(job_type) BETWEEN 3 AND 100),
        payload_json TEXT NOT NULL CHECK (length(payload_json) <= 65536),
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','retry','succeeded','failed')),
        priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN -10 AND 10),
        run_after TEXT NOT NULL DEFAULT (datetime('now')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 12),
        idempotency_key TEXT UNIQUE,
        lease_owner TEXT,
        lease_expires_at TEXT,
        started_at TEXT,
        completed_at TEXT,
        result_json TEXT CHECK (result_json IS NULL OR length(result_json) <= 16000),
        last_error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK ((status = 'running' AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)
          OR (status != 'running' AND lease_owner IS NULL AND lease_expires_at IS NULL))
      );
      CREATE INDEX IF NOT EXISTS idx_background_jobs_claim
        ON background_jobs(status, run_after, priority DESC, id);
      CREATE INDEX IF NOT EXISTS idx_background_jobs_lease
        ON background_jobs(status, lease_expires_at) WHERE status = 'running';
      CREATE INDEX IF NOT EXISTS idx_background_jobs_created
        ON background_jobs(created_at DESC, id DESC);

      CREATE TABLE IF NOT EXISTS background_job_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL REFERENCES background_jobs(id) ON DELETE CASCADE,
        attempt_no INTEGER NOT NULL CHECK (attempt_no BETWEEN 1 AND 12),
        worker_id TEXT NOT NULL,
        outcome TEXT NOT NULL CHECK (outcome IN ('running','succeeded','failed')),
        error_message TEXT NOT NULL DEFAULT '',
        started_at TEXT NOT NULL DEFAULT (datetime('now')),
        finished_at TEXT,
        UNIQUE(job_id, attempt_no)
      );
      CREATE INDEX IF NOT EXISTS idx_background_job_attempts_job
        ON background_job_attempts(job_id, attempt_no DESC);

      CREATE TRIGGER IF NOT EXISTS trg_background_job_identity_immutable
      BEFORE UPDATE ON background_jobs
      WHEN NEW.queue_name IS NOT OLD.queue_name OR NEW.job_type IS NOT OLD.job_type
        OR NEW.payload_json IS NOT OLD.payload_json OR NEW.priority IS NOT OLD.priority
        OR NEW.max_attempts IS NOT OLD.max_attempts OR NEW.idempotency_key IS NOT OLD.idempotency_key
        OR NEW.created_at IS NOT OLD.created_at BEGIN
        SELECT RAISE(ABORT, 'Background job identity and payload are immutable');
      END;
      -- Composite indexes for the storefront's most common active catalogue and
      -- customer-order timelines. Existing indexes are retained for compatibility.
      CREATE INDEX IF NOT EXISTS idx_products_active_newest
        ON products(is_active, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_products_active_popular
        ON products(is_active, sales_count DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_products_shop_active_newest
        ON products(shop_id, is_active, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_products_active_featured_popular
        ON products(is_active, is_featured DESC, sales_count DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_orders_user_timeline
        ON orders(user_id, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_orders_status_timeline
        ON orders(status, created_at DESC, id DESC);
    `,
  };
