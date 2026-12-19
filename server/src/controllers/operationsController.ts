import type {Request, Response} from 'express';
import fs from 'fs';
import path from 'node:path';
import {config} from '../config.ts';
import db from '../db/database.ts';
import {getJobQueueSummary, getWorkerFleetSummary} from '../services/jobs.ts';
import {getBackupOperationalStatus} from '../services/backup.ts';
import {getProcessMetrics} from '../services/observability.ts';

export function getOperationsOverview(_req: Request, res: Response): void {
  const pageCount = Number((db.pragma('page_count') as Array<{page_count: number}>)[0]?.page_count || 0);
  const freePages = Number((db.pragma('freelist_count') as Array<{freelist_count: number}>)[0]?.freelist_count || 0);
  const pageSizeBytes = Number((db.pragma('page_size') as Array<{page_size: number}>)[0]?.page_size || 0);
  const journalMode = String((db.pragma('journal_mode') as Array<{journal_mode: string}>)[0]?.journal_mode || 'unknown');
  const fileBytes = (target: string) => {
    try { return fs.statSync(target).size; } catch { return 0; }
  };
  const diskSpace = (target: string) => {
    try {
      const stats = fs.statfsSync(target);
      const blockSize = Number(stats.bsize);
      return {totalBytes: Number(stats.blocks) * blockSize, availableBytes: Number(stats.bavail) * blockSize};
    } catch { return null; }
  };
  const recentJobs = db.prepare(`
    SELECT id, queue_name, job_type, status, attempts, max_attempts, run_after,
      started_at, completed_at, created_at, updated_at
    FROM background_jobs ORDER BY id DESC LIMIT 20
  `).all();

  res.json({
    process: getProcessMetrics(),
    queue: getJobQueueSummary(),
    workers: getWorkerFleetSummary(),
    backups: getBackupOperationalStatus(),
    database: {
      journalMode,
      pageCount,
      freePages,
      pageSizeBytes,
      estimatedAllocatedBytes: Math.max(0, pageCount - freePages) * pageSizeBytes,
      databaseBytes: fileBytes(config.dbPath),
      walBytes: fileBytes(`${config.dbPath}-wal`),
      storage: {database: diskSpace(path.dirname(config.dbPath)), backups: diskSpace(config.backupsDir)},
      scope: 'Local SQLite file diagnostics; not a multi-host storage metric.',
    },
    recentJobs,
    capturedAt: new Date().toISOString(),
  });
}
