import crypto from 'crypto';
import os from 'os';
import db from '../db/database.ts';

type JobRecord = {
  id: number;
  job_type: string;
  payload_json: string;
  attempts: number;
  max_attempts: number;
  lease_owner: string;
};

type JobHandler = (payload: Record<string, unknown>, context: {jobId: number; attempt: number}) => Promise<unknown> | unknown;
const handlers = new Map<string, JobHandler>();
const workerId = `${os.hostname().slice(0, 48)}:${process.pid}:${crypto.randomUUID()}`;
let workerTimer: NodeJS.Timeout | null = null;
let workerHeartbeatTimer: NodeJS.Timeout | null = null;
let workerState: 'running' | 'draining' | 'stopped' | 'unavailable' = 'unavailable';
let lastWorkerHeartbeatMs = 0;
let lastWorkerError = '';
let lastJobId: number | null = null;
let activeJobs = 0;
const MAX_CONCURRENCY = 1;
const LEASE_SECONDS = 180;

let enqueueStatement: ReturnType<typeof db.prepare> | undefined;
const WORKER_STALE_AFTER_SECONDS = 45;

function persistWorkerHeartbeat(state = workerState): void {
  db.prepare(`
    INSERT INTO background_worker_instances (
      worker_id, hostname, process_id, state, started_at, heartbeat_at,
      active_jobs, last_job_id, last_job_at, last_error, stopped_at
    ) VALUES (?, ?, ?, ?, datetime('now'), datetime('now'), ?, ?,
      CASE WHEN ? IS NOT NULL THEN datetime('now') ELSE NULL END, ?,
      CASE WHEN ? = 'stopped' THEN datetime('now') ELSE NULL END)
    ON CONFLICT(worker_id) DO UPDATE SET
      state=excluded.state, heartbeat_at=datetime('now'), active_jobs=excluded.active_jobs,
      last_job_id=COALESCE(excluded.last_job_id, background_worker_instances.last_job_id),
      last_job_at=CASE WHEN excluded.last_job_id IS NOT NULL AND excluded.last_job_id IS NOT background_worker_instances.last_job_id
        THEN datetime('now') ELSE background_worker_instances.last_job_at END,
      last_error=excluded.last_error, stopped_at=excluded.stopped_at
  `).run(workerId, os.hostname().slice(0, 80) || 'unknown', process.pid, state,
    Math.min(activeJobs, 32), lastJobId, lastJobId, lastWorkerError.slice(0, 500), state);
  lastWorkerHeartbeatMs = Date.now();
}

function recordWorkerError(error: unknown): void {
  lastWorkerError = String(error instanceof Error ? error.message : error)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\bBearer\s+[A-Za-z0-9._~-]+/gi, 'Bearer [redacted]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/https?:\/\/\S+/gi, '[url]')
    .slice(0, 500);
  try { persistWorkerHeartbeat(); }
  catch (heartbeatError) {
    console.error(JSON.stringify({type: 'background_worker_heartbeat_failed', error: String(heartbeatError instanceof Error ? heartbeatError.message : heartbeatError).slice(0, 200)}));
  }
}

export function getLocalWorkerHealth() {
  const ageSeconds = lastWorkerHeartbeatMs ? Math.max(0, Math.floor((Date.now() - lastWorkerHeartbeatMs) / 1000)) : null;
  const online = workerState === 'running' && ageSeconds !== null && ageSeconds <= WORKER_STALE_AFTER_SECONDS;
  return {workerId, state: workerState, online, heartbeatAgeSeconds: ageSeconds, staleAfterSeconds: WORKER_STALE_AFTER_SECONDS, activeJobs, concurrency: MAX_CONCURRENCY, lastJobId, lastError: lastWorkerError || null};
}

export function getWorkerFleetSummary() {
  const rows = db.prepare(`
    SELECT worker_id, hostname, process_id, state, started_at, heartbeat_at,
      active_jobs, last_job_id, last_job_at, last_error, stopped_at
    FROM background_worker_instances
    WHERE heartbeat_at >= datetime('now', '-2 days')
    ORDER BY heartbeat_at DESC LIMIT 20
  `).all() as Array<{worker_id: string; hostname: string; process_id: number; state: string; started_at: string; heartbeat_at: string; active_jobs: number; last_job_id: number | null; last_job_at: string | null; last_error: string; stopped_at: string | null}>;
  const now = Date.now();
  const workers = rows.map((row) => {
    const timestamp = Date.parse(`${row.heartbeat_at.replace(' ', 'T')}Z`);
    const heartbeatAgeSeconds = Number.isFinite(timestamp) ? Math.max(0, Math.floor((now - timestamp) / 1000)) : null;
    const heartbeatFresh = heartbeatAgeSeconds !== null && heartbeatAgeSeconds <= WORKER_STALE_AFTER_SECONDS;
    const online = row.state === 'running' && heartbeatFresh;
    const stale = row.state !== 'stopped' && !heartbeatFresh;
    return {...row, online, stale, heartbeatAgeSeconds};
  });
  return {workers, online: workers.filter((row) => row.online).length, draining: workers.filter((row) => row.state === 'draining').length, stale: workers.filter((row) => row.stale).length, stopped: workers.filter((row) => row.state === 'stopped').length, local: getLocalWorkerHealth(), staleAfterSeconds: WORKER_STALE_AFTER_SECONDS};
}


function getEnqueueStatement() {
  // The database module is imported before startup migrations are applied.
  return enqueueStatement ??= db.prepare(`
  INSERT INTO background_jobs (queue_name, job_type, payload_json, status, priority, run_after,
    attempts, max_attempts, idempotency_key)
  VALUES (@queueName, @jobType, @payloadJson, 'queued', @priority, @runAfter, 0, @maxAttempts, @idempotencyKey)
  ON CONFLICT(idempotency_key) DO NOTHING
`);
}

export function registerJobHandler(jobType: string, handler: JobHandler): void {
  if (!/^[a-z][a-z0-9_.-]{2,100}$/.test(jobType)) throw new Error('Invalid background job type.');
  handlers.set(jobType, handler);
}

export function enqueueJob(
  jobType: string,
  payload: Record<string, unknown>,
  options: {queueName?: string; priority?: number; runAfter?: Date; maxAttempts?: number; idempotencyKey?: string} = {}
): number {
  if (!handlers.has(jobType)) throw new Error(`No background job handler is registered for ${jobType}.`);
  const payloadJson = JSON.stringify(payload);
  if (Buffer.byteLength(payloadJson, 'utf8') > 64 * 1024) throw new Error('Background job payload exceeds 64 KB.');
  const queueName = options.queueName || 'default';
  const priority = Math.max(-10, Math.min(10, Math.trunc(options.priority ?? 0)));
  const maxAttempts = Math.max(1, Math.min(12, Math.trunc(options.maxAttempts ?? 5)));
  const runAfter = options.runAfter ? options.runAfter.toISOString().slice(0, 19).replace('T', ' ') : new Date().toISOString().slice(0, 19).replace('T', ' ');
  const idempotencyKey = options.idempotencyKey?.trim() || null;
  if (idempotencyKey && idempotencyKey.length > 180) throw new Error('Job idempotency key is too long.');

  const tx = db.transaction(() => {
    const result = getEnqueueStatement().run({queueName, jobType, payloadJson, priority, runAfter, maxAttempts, idempotencyKey});
    if (result.changes) return Number(result.lastInsertRowid);
    if (!idempotencyKey) throw new Error('Could not enqueue background job.');
    const existing = db.prepare('SELECT id FROM background_jobs WHERE idempotency_key = ?').get(idempotencyKey) as {id: number} | undefined;
    if (!existing) throw new Error('Background job idempotency conflict could not be resolved.');
    return existing.id;
  });
  return tx.immediate();
}

function claimNextJob(): JobRecord | null {
  const tx = db.transaction(() => {
    db.prepare(`UPDATE background_jobs SET status='failed', lease_owner=NULL, lease_expires_at=NULL,
      completed_at=datetime('now'), updated_at=datetime('now'), last_error='Worker lease expired after final attempt.'
      WHERE status='running' AND lease_expires_at < datetime('now') AND attempts >= max_attempts`).run();
    db.prepare(`UPDATE background_job_attempts SET outcome='failed', error_message='Worker lease expired after final attempt.', finished_at=datetime('now')
      WHERE outcome='running' AND job_id IN (SELECT id FROM background_jobs WHERE status='failed' AND last_error='Worker lease expired after final attempt.')`).run();
    const job = db.prepare(`
      SELECT id, job_type, payload_json, attempts, max_attempts
      FROM background_jobs
      WHERE (status IN ('queued','retry') AND run_after <= datetime('now'))
         OR (status = 'running' AND lease_expires_at < datetime('now') AND attempts < max_attempts)
      ORDER BY priority DESC, run_after ASC, id ASC
      LIMIT 1
    `).get() as Omit<JobRecord, 'lease_owner'> | undefined;
    if (!job) return null;

    const attempt = job.attempts + 1;
    if (job.attempts > 0) {
      db.prepare(`UPDATE background_job_attempts SET outcome='failed',
        error_message='Worker lease expired; job reclaimed by another worker.', finished_at=datetime('now')
        WHERE job_id=? AND attempt_no=? AND outcome='running'`).run(job.id, job.attempts);
    }
    const update = db.prepare(`
      UPDATE background_jobs SET status = 'running', attempts = ?, lease_owner = ?,
        lease_expires_at = datetime('now', ?), started_at = COALESCE(started_at, datetime('now')),
        updated_at = datetime('now')
      WHERE id = ? AND (
        (status IN ('queued','retry') AND run_after <= datetime('now')) OR
        (status = 'running' AND lease_expires_at < datetime('now'))
      )
    `).run(attempt, workerId, `+${LEASE_SECONDS} seconds`, job.id);
    if (update.changes !== 1) return null;

    db.prepare(`INSERT INTO background_job_attempts (job_id, attempt_no, worker_id, outcome, started_at)
      VALUES (?, ?, ?, 'running', datetime('now'))`).run(job.id, attempt, workerId);
    return {...job, attempts: attempt, lease_owner: workerId};
  });
  return tx.immediate();
}

function markJobSucceeded(job: JobRecord, result: unknown): void {
  const encodedResult = JSON.stringify(result === undefined ? null : result) ?? 'null';
  const resultJson = encodedResult.slice(0, 16_000);
  const tx = db.transaction(() => {
    const update = db.prepare(`UPDATE background_jobs SET status='succeeded', result_json=?, lease_owner=NULL,
      lease_expires_at=NULL, completed_at=datetime('now'), updated_at=datetime('now')
      WHERE id=? AND status='running' AND lease_owner=?`).run(resultJson, job.id, workerId);
    if (update.changes !== 1) return;
    db.prepare(`UPDATE background_job_attempts SET outcome='succeeded', finished_at=datetime('now')
      WHERE job_id=? AND attempt_no=? AND worker_id=?`).run(job.id, job.attempts, workerId);
  });
  tx.immediate();
}

function markJobFailed(job: JobRecord, error: unknown): void {
  const message = String(error instanceof Error ? error.message : error).replace(/[\r\n\t]+/g, ' ').slice(0, 1000);
  const terminal = job.attempts >= job.max_attempts;
  const delay = Math.min(3600, 15 * Math.pow(2, Math.max(0, job.attempts - 1)));
  const tx = db.transaction(() => {
    const update = db.prepare(`UPDATE background_jobs SET status=?, last_error=?, lease_owner=NULL,
      lease_expires_at=NULL, run_after=CASE WHEN ? THEN run_after ELSE datetime('now', ?) END,
      completed_at=CASE WHEN ? THEN datetime('now') ELSE NULL END, updated_at=datetime('now')
      WHERE id=? AND status='running' AND lease_owner=?`)
      .run(terminal ? 'failed' : 'retry', message, terminal ? 1 : 0, `+${delay} seconds`, terminal ? 1 : 0, job.id, workerId);
    if (update.changes !== 1) return;
    db.prepare(`UPDATE background_job_attempts SET outcome='failed', error_message=?, finished_at=datetime('now')
      WHERE job_id=? AND attempt_no=? AND worker_id=?`).run(message, job.id, job.attempts, workerId);
  });
  tx.immediate();
}

async function processOne(): Promise<boolean> {
  const job = claimNextJob();
  if (!job) return false;
  lastJobId = job.id;
  const handler = handlers.get(job.job_type);
  if (!handler) {
    markJobFailed(job, new Error(`No handler registered for ${job.job_type}.`));
    return true;
  }
  const heartbeat = setInterval(() => {
    try {
      db.prepare("UPDATE background_jobs SET lease_expires_at=datetime('now', ?), updated_at=datetime('now') WHERE id=? AND status='running' AND lease_owner=?").run(`+${LEASE_SECONDS} seconds`, job.id, workerId);
    } catch (error) {
      console.error(JSON.stringify({type: 'background_job_lease_renewal_failed', jobId: job.id, error: String(error instanceof Error ? error.message : error).slice(0, 200)}));
    }
  }, 60_000);
  heartbeat.unref?.();
  try {
    const payload = JSON.parse(job.payload_json) as Record<string, unknown>;
    const result = await handler(payload, {jobId: job.id, attempt: job.attempts});
    markJobSucceeded(job, result);
  } catch (error) {
    console.error(JSON.stringify({type: 'background_job_failed', jobId: job.id, jobType: job.job_type, attempt: job.attempts, error: String(error instanceof Error ? error.message : error).slice(0, 300)}));
    markJobFailed(job, error);
  } finally {
    clearInterval(heartbeat);
  }
  return true;
}

export function startJobWorker(): NodeJS.Timeout {
  if (workerTimer) return workerTimer;
  workerState = 'running';
  lastWorkerError = '';
  persistWorkerHeartbeat('running');
  workerHeartbeatTimer = setInterval(() => {
    try { persistWorkerHeartbeat(workerState); }
    catch (error) { recordWorkerError(error); }
  }, 10_000);
  workerHeartbeatTimer.unref?.();

  let lastPruneAt = 0;
  workerTimer = setInterval(() => {
    if (activeJobs < MAX_CONCURRENCY && workerState === 'running') {
      activeJobs += 1;
      try { persistWorkerHeartbeat('running'); } catch (error) { recordWorkerError(error); }
      void processOne()
        .catch((error) => {
          recordWorkerError(error);
          console.error(JSON.stringify({type: 'background_worker_error', error: String(error instanceof Error ? error.message : error).slice(0, 300)}));
        })
        .finally(() => {
          activeJobs = Math.max(0, activeJobs - 1);
          try { persistWorkerHeartbeat(workerState); } catch (error) { recordWorkerError(error); }
        });
    }
    if (Date.now() - lastPruneAt > 6 * 60 * 60 * 1000) {
      lastPruneAt = Date.now();
      try {
        db.prepare("DELETE FROM background_jobs WHERE status IN ('succeeded','failed') AND completed_at < datetime('now', '-90 days')").run();
        db.prepare("DELETE FROM background_worker_instances WHERE (state='stopped' AND stopped_at < datetime('now', '-30 days')) OR (state!='stopped' AND heartbeat_at < datetime('now', '-30 days'))").run();
      } catch (error) {
        console.error(JSON.stringify({type: 'background_job_retention_error', error: String(error instanceof Error ? error.message : error).slice(0, 200)}));
      }
    }
  }, 1500);
  workerTimer.unref?.();
  return workerTimer;
}

export function hasPendingJob(jobType: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM background_jobs WHERE job_type=? AND status IN ('queued','retry','running') LIMIT 1").get(jobType));
}

export function getJobQueueSummary() {
  const rows = db.prepare(`SELECT status, COUNT(*) AS count FROM background_jobs GROUP BY status`).all() as Array<{status: string; count: number}>;
  const counts: Record<string, number> = {queued: 0, running: 0, retry: 0, succeeded: 0, failed: 0};
  for (const row of rows) counts[row.status] = Number(row.count);
  const backlog = db.prepare(`SELECT MIN(run_after) AS oldest_due_at FROM background_jobs WHERE status IN ('queued','retry') AND run_after <= datetime('now')`).get() as {oldest_due_at: string | null};
  const leases = db.prepare(`SELECT COUNT(*) AS count FROM background_jobs WHERE status='running' AND lease_expires_at < datetime('now')`).get() as {count: number};
  const failedRecent = db.prepare(`SELECT COUNT(*) AS count FROM background_jobs WHERE status='failed' AND completed_at >= datetime('now','-24 hours')`).get() as {count: number};
  const oldestMs = backlog.oldest_due_at ? Date.parse(`${backlog.oldest_due_at.replace(' ', 'T')}Z`) : NaN;
  const oldestQueuedAgeSeconds = Number.isFinite(oldestMs) ? Math.max(0, Math.floor((Date.now() - oldestMs) / 1000)) : 0;
  return {counts, activeInProcess: activeJobs, concurrency: MAX_CONCURRENCY, oldestDueAt: backlog.oldest_due_at, oldestQueuedAgeSeconds, expiredLeases: Number(leases.count || 0), failedLast24Hours: Number(failedRecent.count || 0)};
}

export async function stopJobWorker(): Promise<void> {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = null;
  workerState = 'draining';
  try { persistWorkerHeartbeat('draining'); } catch (error) { recordWorkerError(error); }
  // Wait for a claimed job before closing SQLite; the process manager bounds stuck handlers.
  while (activeJobs > 0) await new Promise((resolve) => setTimeout(resolve, 100));
  if (workerHeartbeatTimer) clearInterval(workerHeartbeatTimer);
  workerHeartbeatTimer = null;
  workerState = 'stopped';
  try { persistWorkerHeartbeat('stopped'); } catch (error) { recordWorkerError(error); }
}
