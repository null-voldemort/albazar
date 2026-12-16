import {useEffect, useState} from 'react';
import {Pagination} from '../../components/common/Pagination';
import {apiFetch} from '../../lib/api';
import {formatDateTime} from '../../lib/format';
import type {Pagination as PaginationType} from '../../types';

interface LogRow {
  id: number;
  admin_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  created_at: string;
}

export function AdminLogsPage() {
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [pagination, setPagination] = useState<PaginationType>({
    page: 1,
    limit: 30,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);

  useEffect(() => {
    apiFetch<{items: LogRow[]; pagination: PaginationType}>(
      `/api/admin/logs?page=${page}&limit=30`
    )
      .then((res) => {
        setLogs(res.items);
        setPagination(res.pagination);
      })
      .catch(() => {});
  }, [page]);

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-heading">
        Admin Activity Log
      </h1>

      <div className="theme-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface border-b border-border text-xs text-muted">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Time</th>
                <th className="px-4 py-3 text-left font-medium">Staff</th>
                <th className="px-4 py-3 text-left font-medium">Action</th>
                <th className="px-4 py-3 text-left font-medium">Target</th>
                <th className="px-4 py-3 text-left font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-muted">
                    No activity recorded yet.
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 text-xs text-muted whitespace-nowrap tabular-nums">
                      {formatDateTime(l.created_at)}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-medium text-heading">
                      {l.admin_name}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-mono text-text">
                      {l.action}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-muted">
                      {l.entity_type} #{l.entity_id}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-text">{l.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-4">
          <Pagination pagination={pagination} onPageChange={setPage} />
        </div>
      </div>
    </div>
  );
}
