import {Activity, AlertTriangle, CheckCircle2, Clock3, Database, HardDrive, RefreshCw, Server} from 'lucide-react';
import React, {useCallback, useEffect, useState} from 'react';
import {apiFetch} from '../../lib/api';
import {formatDateTime} from '../../lib/format';

type Overview = {
  process: {
    uptimeSeconds: number; processId: number; nodeVersion: string; requestCount: number;
    failed5xxCount: number; inFlightRequests: number; statusCounts: Record<string, number>;
    latencyMs: {sampleCount: number; p50: number; p95: number; p99: number; max: number};
    memoryBytes: {rss: number; heapUsed: number; heapTotal: number; external: number};
    eventLoop: {delayMs: {mean: number; p95: number; p99: number; max: number}; utilization: number; scope: string};
    capturedAt: string; scope: string;
  };
  queue: {counts: Record<string, number>; activeInProcess: number; concurrency: number; oldestDueAt: string | null; oldestQueuedAgeSeconds: number; expiredLeases: number; failedLast24Hours: number};
  workers: {online: number; draining: number; stale: number; stopped: number; staleAfterSeconds: number; local: {state: string; online: boolean; heartbeatAgeSeconds: number | null; activeJobs: number; concurrency: number; lastError: string | null}; workers: Array<{worker_id: string; hostname: string; process_id: number; state: string; started_at: string; heartbeat_at: string; active_jobs: number; last_job_id: number | null; last_job_at: string | null; last_error: string; stopped_at: string | null; online: boolean; stale: boolean; heartbeatAgeSeconds: number | null}>};
  backups: {automaticEnabled: boolean; intervalHours: number; retentionCount: number; state: 'disabled' | 'missing' | 'current' | 'overdue' | 'unavailable'; overdue: boolean; inventoryAvailable: boolean; inventoryError: string | null; latest: {filename: string; sizeBytes: number; createdAt: string; ageSeconds: number | null} | null; storageScope: string; recoverySet: string; capturedAt: string};
  database: {journalMode: string; pageCount: number; freePages: number; pageSizeBytes: number; estimatedAllocatedBytes: number; databaseBytes: number; walBytes: number; storage: {database: {totalBytes: number; availableBytes: number} | null; backups: {totalBytes: number; availableBytes: number} | null}; scope: string};
  recentJobs: Array<{id: number; queue_name: string; job_type: string; status: string; attempts: number; max_attempts: number; run_after: string; started_at: string | null; completed_at: string | null; created_at: string; updated_at: string}>;
  capturedAt: string;
};

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  return `${(value / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${days}d ${hours}h ${minutes}m`;
}

function MetricCard({label, value, detail, icon: Icon}: {label: string; value: string; detail: string; icon: React.ComponentType<{className?: string}>}) {
  return (
    <div className="theme-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
        <Icon className="w-5 h-5 text-primary" />
      </div>
      <p className="font-display text-2xl font-bold text-heading tabular-nums">{value}</p>
      <p className="text-xs text-muted">{detail}</p>
    </div>
  );
}

export function AdminOperationsPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await apiFetch<Overview>('/api/admin/operations/overview');
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load operational information.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const queueTotal = data ? Object.values(data.queue.counts).reduce((sum, count) => sum + count, 0) : 0;
  const statusColor = (status: string) => status === 'succeeded' ? 'text-emerald-700 bg-emerald-50' : status === 'failed' ? 'text-rose-700 bg-rose-50' : status === 'running' ? 'text-blue-700 bg-blue-50' : 'text-amber-700 bg-amber-50';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-heading">System Operations</h1>
          <p className="text-sm text-muted mt-1">Process health, local database usage and durable background work.</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading} className="theme-btn-secondary inline-flex items-center gap-2 px-3 py-2 text-sm">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}
      {!data && loading && <div className="theme-card p-8 text-sm text-muted">Loading operational metrics…</div>}
      {data && <>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <MetricCard label="Server uptime" value={formatUptime(data.process.uptimeSeconds)} detail={`Process ${data.process.processId} · ${data.process.nodeVersion}`} icon={Server} />
          <MetricCard label="Requests served" value={data.process.requestCount.toLocaleString()} detail={`${data.process.inFlightRequests} currently in flight`} icon={Activity} />
          <MetricCard label="P95 response" value={`${data.process.latencyMs.p95} ms`} detail={`${data.process.latencyMs.sampleCount} recent samples · P99 ${data.process.latencyMs.p99} ms`} icon={Clock3} />
          <MetricCard label="5xx responses" value={data.process.failed5xxCount.toLocaleString()} detail={`${data.process.statusCounts['4xx'] || 0} client errors`} icon={AlertTriangle} />
          <MetricCard label="Event-loop P95" value={`${data.process.eventLoop.delayMs.p95} ms`} detail={`P99 ${data.process.eventLoop.delayMs.p99} ms · utilization ${(data.process.eventLoop.utilization * 100).toFixed(1)}%`} icon={Activity} />
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <section className="theme-card p-5 space-y-4">
            <div className="flex items-center gap-2"><Database className="w-5 h-5 text-primary" /><h2 className="font-semibold text-heading">Database footprint</h2></div>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div><p className="text-muted text-xs">Journal mode</p><p className="font-semibold text-heading mt-1">{data.database.journalMode.toUpperCase()}</p></div>
              <div><p className="text-muted text-xs">Page count</p><p className="font-semibold text-heading mt-1">{data.database.pageCount.toLocaleString()}</p></div>
              <div><p className="text-muted text-xs">Database file</p><p className="font-semibold text-heading mt-1">{formatBytes(data.database.databaseBytes)}</p></div>
              <div><p className="text-muted text-xs">WAL file</p><p className="font-semibold text-heading mt-1">{formatBytes(data.database.walBytes)}</p></div>
              <div><p className="text-muted text-xs">Allocated pages</p><p className="font-semibold text-heading mt-1">{formatBytes(data.database.estimatedAllocatedBytes)}</p></div>
              <div><p className="text-muted text-xs">Free pages</p><p className="font-semibold text-heading mt-1">{data.database.freePages.toLocaleString()}</p></div>
              <div><p className="text-muted text-xs">Database volume free</p><p className="font-semibold text-heading mt-1">{data.database.storage.database ? formatBytes(data.database.storage.database.availableBytes) : 'Unavailable'}</p></div>
              <div><p className="text-muted text-xs">Backup volume free</p><p className="font-semibold text-heading mt-1">{data.database.storage.backups ? formatBytes(data.database.storage.backups.availableBytes) : 'Unavailable'}</p></div>
            </div>
            <p className="text-xs text-muted">{data.database.scope}</p>
          </section>

          <section className="theme-card p-5 space-y-4">
            <div className="flex items-center gap-2"><HardDrive className="w-5 h-5 text-primary" /><h2 className="font-semibold text-heading">Background job queue</h2></div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {Object.entries(data.queue.counts).map(([status, count]) => (
                <div key={status} className="rounded-xl bg-surface p-3">
                  <p className="text-xs text-muted capitalize">{status}</p>
                  <p className="text-xl font-bold text-heading tabular-nums mt-1">{count.toLocaleString()}</p>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <span>In-process jobs: {data.queue.activeInProcess}/{data.queue.concurrency}</span>
              <span>·</span><span>Total jobs: {queueTotal.toLocaleString()}</span>
              <span>·</span><span>Oldest due: {data.queue.oldestDueAt ? data.queue.oldestQueuedAgeSeconds < 60 ? '<1 min' : `${Math.floor(data.queue.oldestQueuedAgeSeconds / 60)} min` : 'none'}</span>
              <span>·</span><span>Expired leases: {data.queue.expiredLeases}</span>
              <span>·</span><span>Failed in 24h: {data.queue.failedLast24Hours}</span>
            </div>
          </section>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <section className="theme-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="font-semibold text-heading">Worker health</h2><p className="text-xs text-muted mt-1">Heartbeat-based process visibility; stale workers may have crashed or lost database access.</p></div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${data.workers.local.online ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{data.workers.local.online ? 'Worker online' : 'Worker unavailable'}</span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-surface p-3"><p className="text-xs text-muted">Online</p><p className="text-xl font-bold text-heading tabular-nums">{data.workers.online}</p></div>
              <div className="rounded-xl bg-surface p-3"><p className="text-xs text-muted">Stale</p><p className="text-xl font-bold text-heading tabular-nums">{data.workers.stale}</p></div>
              <div className="rounded-xl bg-surface p-3"><p className="text-xs text-muted">Draining</p><p className="text-xl font-bold text-heading tabular-nums">{data.workers.draining}</p></div>
            </div>
            <div className="text-sm space-y-2">
              <div className="flex justify-between gap-3"><span className="text-muted">Local heartbeat</span><strong className="text-heading">{data.workers.local.heartbeatAgeSeconds === null ? 'Not received' : `${data.workers.local.heartbeatAgeSeconds}s ago`}</strong></div>
              <div className="flex justify-between gap-3"><span className="text-muted">Active jobs</span><strong className="text-heading">{data.workers.local.activeJobs}/{data.workers.local.concurrency}</strong></div>
              {data.workers.local.lastError && <p role="alert" className="rounded-lg bg-rose-50 text-rose-800 p-3 text-xs break-words">Latest worker error: {data.workers.local.lastError}</p>}
            </div>
          </section>

          <section className="theme-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="font-semibold text-heading">Backup freshness</h2><p className="text-xs text-muted mt-1">Local backup inventory and file age. Integrity is checked by backup verification or the restore drill; off-site replication is not configured here.</p></div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${data.backups.state === 'current' ? 'bg-emerald-50 text-emerald-700' : data.backups.state === 'disabled' ? 'bg-slate-100 text-slate-700' : data.backups.state === 'unavailable' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800'}`}>{data.backups.state}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><p className="text-xs text-muted">Automatic backups</p><p className="font-semibold text-heading mt-1">{data.backups.automaticEnabled ? 'Enabled' : 'Disabled'}</p></div>
              <div><p className="text-xs text-muted">Target interval</p><p className="font-semibold text-heading mt-1">Every {data.backups.intervalHours}h</p></div>
              <div><p className="text-xs text-muted">Retention</p><p className="font-semibold text-heading mt-1">{data.backups.retentionCount} backups</p></div>
              <div><p className="text-xs text-muted">Latest backup age</p><p className="font-semibold text-heading mt-1">{data.backups.latest ? data.backups.latest.ageSeconds === null ? 'Unknown age' : `${Math.floor(data.backups.latest.ageSeconds / 3600)}h ${Math.floor((data.backups.latest.ageSeconds % 3600) / 60)}m` : 'No backup found'}</p></div>
            </div>
            {data.backups.latest && <p className="text-xs text-muted break-all">{data.backups.latest.filename} · {formatBytes(data.backups.latest.sizeBytes)}</p>}
            {data.backups.inventoryError && <p role="alert" className="rounded-lg bg-rose-50 text-rose-800 p-3 text-xs">{data.backups.inventoryError}</p>}
            <p className="text-xs text-muted">{data.backups.storageScope}</p>
          </section>
        </div>

        <section className="theme-card overflow-hidden">
          <div className="p-4 border-b border-border"><h2 className="font-semibold text-heading">Worker instances</h2><p className="text-xs text-muted mt-1">Heartbeats are recorded locally. A stale entry is not proof of a remote host being down.</p></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm">
            <thead className="bg-surface text-xs text-muted"><tr><th className="px-4 py-3 text-left">Host / process</th><th className="px-4 py-3 text-left">State</th><th className="px-4 py-3 text-left">Heartbeat</th><th className="px-4 py-3 text-left">Active jobs</th><th className="px-4 py-3 text-left">Last job</th></tr></thead>
            <tbody className="divide-y divide-border">{data.workers.workers.length === 0 ? <tr><td colSpan={5} className="p-8 text-center text-muted">No worker heartbeat records yet.</td></tr> : data.workers.workers.map((worker) => <tr key={worker.worker_id}><td className="px-4 py-3"><p className="font-medium text-heading">{worker.hostname}</p><p className="text-xs text-muted">PID {worker.process_id}</p></td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${worker.online ? 'bg-emerald-50 text-emerald-700' : worker.stale ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-700'}`}>{worker.stale ? 'stale' : worker.state}</span></td><td className="px-4 py-3 text-xs text-muted">{worker.heartbeatAgeSeconds === null ? 'Unknown' : `${worker.heartbeatAgeSeconds}s ago`}</td><td className="px-4 py-3 tabular-nums">{worker.active_jobs}</td><td className="px-4 py-3 font-mono text-xs text-muted">{worker.last_job_id ? `#${worker.last_job_id}` : '—'}</td></tr>)}</tbody>
          </table></div>
        </section>

        <section className="theme-card overflow-hidden">
          <div className="p-4 border-b border-border flex items-center justify-between gap-2">
            <div><h2 className="font-semibold text-heading">Recent background jobs</h2><p className="text-xs text-muted mt-1">Payloads are never displayed in this view.</p></div>
            <CheckCircle2 className="w-5 h-5 text-primary" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead className="bg-surface text-xs text-muted"><tr>
                <th className="px-4 py-3 text-left">Job</th><th className="px-4 py-3 text-left">Type</th><th className="px-4 py-3 text-left">Status</th><th className="px-4 py-3 text-left">Attempts</th><th className="px-4 py-3 text-left">Updated</th>
              </tr></thead>
              <tbody className="divide-y divide-border">
                {data.recentJobs.length === 0 ? <tr><td colSpan={5} className="p-8 text-center text-muted">No background jobs recorded.</td></tr> : data.recentJobs.map((job) => (
                  <tr key={job.id}>
                    <td className="px-4 py-3 font-mono text-xs text-muted">#{job.id}</td>
                    <td className="px-4 py-3 text-heading">{job.job_type}</td>
                    <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${statusColor(job.status)}`}>{job.status}</span></td>
                    <td className="px-4 py-3 tabular-nums">{job.attempts}/{job.max_attempts}</td>
                    <td className="px-4 py-3 text-xs text-muted whitespace-nowrap">{formatDateTime(job.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <p className="text-xs text-muted">Metrics are process-local and sample the latest 512 completed requests. {data.process.scope} Snapshot captured {formatDateTime(data.capturedAt)}.</p>
      </>}
    </div>
  );
}
