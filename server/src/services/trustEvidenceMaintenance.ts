import db from '../db/database.ts';
import {privateEvidenceStorage} from './privateEvidenceStorage.ts';
import {enqueueJob} from './jobs.ts';

export async function expireTrustEvidence(): Promise<{expired: number; orphaned: number}> {
  let expired = 0;
  // Drain multiple bounded batches. A single 100-row batch per day would leave
  // older objects indefinitely when a busy marketplace accumulates evidence.
  for (let batch = 0; batch < 50; batch += 1) {
    const rows = db.prepare(
      `SELECT id, object_key FROM trust_evidence_files
       WHERE status = 'available' AND expires_at <= datetime('now')
       ORDER BY expires_at ASC, id ASC LIMIT 100`
    ).all() as Array<{id: number; object_key: string}>;
    if (rows.length === 0) break;
    for (const row of rows) {
      // Deletion is idempotent. If SQLite update fails after deletion, the next
      // worker attempt treats ENOENT as success and records the expiry.
      await privateEvidenceStorage.deleteObject(row.object_key);
      const result = db.prepare(
        `UPDATE trust_evidence_files SET status = 'expired', expired_at = datetime('now')
         WHERE id = ? AND status = 'available' AND expires_at <= datetime('now')`
      ).run(row.id);
      expired += result.changes;
    }
    if (rows.length < 100) break;
  }

  // Recover from a process crash after writing a private object but before
  // committing its metadata row. Only old, unreferenced UUID objects qualify.
  const referenced = new Set((db.prepare(
    `SELECT object_key FROM trust_evidence_files WHERE status = 'available'`
  ).all() as Array<{object_key: string}>).map((row) => row.object_key));
  const orphanCutoff = Date.now() - 24 * 60 * 60 * 1000;
  let orphaned = 0;
  for (const object of await privateEvidenceStorage.listObjects()) {
    if (orphaned >= 1000) break;
    if (object.modifiedAtMs < orphanCutoff && !referenced.has(object.key)) {
      await privateEvidenceStorage.deleteObject(object.key);
      orphaned += 1;
    }
  }
  return {expired, orphaned};
}

export function enqueueEvidenceRetentionSweep(): void {
  const day = new Date().toISOString().slice(0, 10);
  enqueueJob('trust.evidence_retention', {}, {
    queueName: 'maintenance', priority: -2, maxAttempts: 8,
    idempotencyKey: `trust-evidence-retention:${day}`,
  });
}

export function startEvidenceRetentionSchedule(): NodeJS.Timeout {
  const timer = setInterval(() => {
    try { enqueueEvidenceRetentionSweep(); }
    catch (error) {
      console.error(JSON.stringify({type: 'trust_evidence_retention_enqueue_failed', error: String(error instanceof Error ? error.message : error).slice(0, 250)}));
    }
  }, 6 * 60 * 60 * 1000);
  timer.unref?.();
  return timer;
}
