import {Activity, AlertCircle, CheckCircle2, Clock3, ShieldCheck, ShoppingBag, UserRound, X} from 'lucide-react';
import {useEffect, useState} from 'react';
import {apiFetch} from '../../lib/api';
import {formatDateTime} from '../../lib/format';

type IdentityType = 'customer' | 'seller' | 'staff';

interface TimelineEvent {
  id: string;
  source: 'account' | 'security' | 'admin' | 'order';
  eventType: string;
  title: string;
  description: string;
  actorName: string;
  createdAt: string;
  reference?: string;
}

interface TimelineResponse {
  account: {
    id: number;
    type: IdentityType;
    name: string;
    email: string | null;
    phone: string | null;
    status: string;
    createdAt: string;
  };
  items: TimelineEvent[];
}

const sourceIcon = (source: TimelineEvent['source']) => {
  if (source === 'security') return ShieldCheck;
  if (source === 'order') return ShoppingBag;
  if (source === 'account') return UserRound;
  return Activity;
};

export function AdminIdentityTimeline({
  accountType,
  accountId,
  onClose,
}: {
  accountType: IdentityType;
  accountId: number;
  onClose: () => void;
}) {
  const [data, setData] = useState<TimelineResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    apiFetch<TimelineResponse>(
      `/api/admin/identity/${accountType}/${accountId}/timeline?limit=60`,
      {signal: controller.signal}
    ).then((result) => {
      if (!controller.signal.aborted) setData(result);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : 'Could not load account activity.');
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [accountType, accountId]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const statusClass = (status: string) => {
    const normalized = status.toLowerCase();
    if (['active', 'approved', 'admin'].includes(normalized)) return 'bg-emerald-50 text-emerald-700';
    if (['disabled', 'suspended', 'rejected'].includes(normalized)) return 'bg-rose-50 text-rose-700';
    return 'bg-amber-50 text-amber-700';
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-3 sm:p-6" onMouseDown={(event) => {if (event.target === event.currentTarget) onClose();}}>
      <section role="dialog" aria-modal="true" aria-labelledby="identity-timeline-title" className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-bg shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              <Activity className="h-3.5 w-3.5" /> Identity record
            </div>
            <h2 id="identity-timeline-title" className="truncate font-display text-lg font-bold text-heading">{data?.account.name || 'Account activity'}</h2>
            <p className="mt-0.5 truncate text-xs text-muted">{data?.account.email || `Account #${accountId}`} · {accountType}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close account activity" className="rounded-lg p-2 text-muted transition hover:bg-surface hover:text-heading"><X className="h-4 w-4" /></button>
        </header>

        {data?.account && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface/50 px-5 py-3 sm:px-6">
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold capitalize ${statusClass(data.account.status)}`}>{data.account.status}</span>
            <span className="text-xs text-muted">Joined {formatDateTime(data.account.createdAt)}</span>
            {data.account.phone && <span className="text-xs text-muted">· {data.account.phone}</span>}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {loading ? (
            <div className="space-y-3 py-4" aria-live="polite">
              {[0, 1, 2, 3].map((item) => <div key={item} className="h-16 animate-pulse rounded-xl bg-surface" />)}
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><AlertCircle className="mb-2 h-5 w-5" />{error}</div>
          ) : data?.items.length ? (
            <ol className="space-y-0">
              {data.items.map((item, index) => {
                const Icon = sourceIcon(item.source);
                return (
                  <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
                    {index < data.items.length - 1 && <span aria-hidden="true" className="absolute left-[15px] top-8 h-[calc(100%-1.2rem)] w-px bg-border" />}
                    <span className={`relative z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-border ${item.source === 'security' ? 'bg-blue-50 text-blue-700' : item.source === 'order' ? 'bg-emerald-50 text-emerald-700' : 'bg-surface text-muted'}`}><Icon className="h-4 w-4" /></span>
                    <div className="min-w-0 flex-1 rounded-xl border border-border bg-bg px-3.5 py-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-heading">{item.title}</p>
                        <time className="inline-flex items-center gap-1 text-[10px] text-muted"><Clock3 className="h-3 w-3" />{formatDateTime(item.createdAt)}</time>
                      </div>
                      <p className="mt-1 break-words text-xs leading-relaxed text-muted">{item.description}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-muted">
                        <span>{item.actorName || 'System'}</span>
                        {item.reference && <span className="rounded bg-surface px-1.5 py-0.5 font-mono">{item.reference}</span>}
                        <span className="ml-auto capitalize">{item.source}</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="py-12 text-center text-sm text-muted"><CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald-600" />No activity has been recorded for this account.</div>
          )}
        </div>
        <footer className="flex items-center justify-between border-t border-border bg-surface/40 px-5 py-3 sm:px-6">
          <p className="text-[10px] text-muted">Visible to the primary administrator only.</p>
          <button type="button" onClick={onClose} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-heading transition hover:bg-surface">Close</button>
        </footer>
      </section>
    </div>
  );
}
